/**
 * Mecánica 09 — Regla de Precisión Rotable Imantada (Ing. Inversa: Concepts + Goodnotes)
 *
 * - Regla interactiva en coordenadas de mundo (arrastrable + rotable con imán a 0°/15°/30°/45°/90°)
 * - Escala calibrada con marcas cada 10/50 unidades y lectura angular en tiempo real
 * - Imantación magnética del S-Pen (`snapStrokePoint`): cuando comienzas a trazar cerca del borde
 *   superior o inferior de la regla, el lápiz se bloquea a ese borde recto con desviación perpendicular = 0.00 px!
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const SNAP_ANGLES = [0, 15, 30, 45, 60, 75, 90, -15, -30, -45, -60, -75, -90];

export class PrecisionRuler {
  constructor() {
    this.active = false;
    this.cx = 0;
    this.cy = 40;
    this.angleDeg = 0;
    this.length = 460;
    this.thickness = 46;

    // Interactive state
    this.dragMode = null; // "move" | "rotate" | null
    this._dragStart = null;
    this.lockedEdge = 0; // -1 (top edge), +1 (bottom edge), 0 (not locked)
  }

  toggle(cameraX = 0, cameraY = 0) {
    this.active = !this.active;
    if (this.active) {
      this.cx = cameraX;
      this.cy = cameraY + 24;
    }
    this.lockedEdge = 0;
    return this.active;
  }

  setPose({ cx, cy, angleDeg, active } = {}) {
    if (typeof active === "boolean") this.active = active;
    if (typeof cx === "number") this.cx = cx;
    if (typeof cy === "number") this.cy = cy;
    if (typeof angleDeg === "number") this.angleDeg = angleDeg;
    this.lockedEdge = 0;
  }

  _toLocal(wx, wy) {
    const rad = (this.angleDeg * Math.PI) / 180;
    const cos = Math.cos(-rad);
    const sin = Math.sin(-rad);
    const dx = wx - this.cx;
    const dy = wy - this.cy;
    return { lx: dx * cos - dy * sin, ly: dx * sin + dy * cos };
  }

  _toWorld(lx, ly) {
    const rad = (this.angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return { x: this.cx + lx * cos - ly * sin, y: this.cy + lx * sin + ly * cos };
  }

  /**
   * Check if pointer hit the ruler body (move) or right-end handle (rotate).
   */
  hitTestHandle(wx, wy) {
    if (!this.active) return null;
    const { lx, ly } = this._toLocal(wx, wy);
    const halfL = this.length * 0.5;
    const halfT = this.thickness * 0.5;

    // Right rotate knob
    if (Math.hypot(lx - (halfL - 22), ly) <= 18) return "rotate";
    // Body drag zone (strictly inside ruler away from writing edges by 6px so edge drawing snaps cleanly!)
    if (Math.abs(lx) <= halfL - 6 && Math.abs(ly) <= halfT - 6) return "move";
    return null;
  }

  beginInteraction(mode, wx, wy) {
    this.dragMode = mode;
    this._dragStart = { wx, wy, cx: this.cx, cy: this.cy };
  }

  updateInteraction(wx, wy) {
    if (!this.dragMode || !this._dragStart) return;
    if (this.dragMode === "move") {
      this.cx = this._dragStart.cx + (wx - this._dragStart.wx);
      this.cy = this._dragStart.cy + (wy - this._dragStart.wy);
    } else if (this.dragMode === "rotate") {
      let deg = (Math.atan2(wy - this.cy, wx - this.cx) * 180) / Math.PI;
      // Normalize to -90..90 so ruler text stays right-side-up
      if (deg > 90) deg -= 180;
      if (deg < -90) deg += 180;
      // Magnetic detents at standard engineering angles
      for (const target of SNAP_ANGLES) {
        if (Math.abs(deg - target) < 3.2) {
          deg = target;
          break;
        }
      }
      this.angleDeg = Math.round(deg * 10) / 10;
    }
  }

  endInteraction() {
    this.dragMode = null;
    this._dragStart = null;
  }

  /**
   * Called at stroke start: if tip is within magnetic threshold of top or bottom edge, locks onto that edge!
   */
  tryLockEdge(wx, wy, zoom = 1) {
    this.lockedEdge = 0;
    if (!this.active) return { snapped: false, x: wx, y: wy };
    const { lx, ly } = this._toLocal(wx, wy);
    const halfL = this.length * 0.5;
    const halfT = this.thickness * 0.5;
    const snapZone = Math.max(16, 26 / zoom);

    if (Math.abs(lx) <= halfL + 18) {
      if (Math.abs(ly - -halfT) <= snapZone) {
        this.lockedEdge = -1;
        const p = this._toWorld(clamp(lx, -halfL, halfL), -halfT - 1.5);
        return { snapped: true, edge: -1, x: p.x, y: p.y };
      }
      if (Math.abs(ly - halfT) <= snapZone) {
        this.lockedEdge = 1;
        const p = this._toWorld(clamp(lx, -halfL, halfL), halfT + 1.5);
        return { snapped: true, edge: 1, x: p.x, y: p.y };
      }
    }
    return { snapped: false, x: wx, y: wy };
  }

  /**
   * Projects subsequent points orthogonally onto the locked ruler edge (0.00px perpendicular drift!).
   */
  projectLockedPoint(wx, wy) {
    if (!this.active || this.lockedEdge === 0) return { snapped: false, x: wx, y: wy };
    const { lx } = this._toLocal(wx, wy);
    const halfL = this.length * 0.5;
    const edgeY = this.lockedEdge * (this.thickness * 0.5 + 1.5);
    const p = this._toWorld(clamp(lx, -halfL, halfL), edgeY);
    return { snapped: true, x: p.x, y: p.y };
  }

  releaseEdgeLock() {
    this.lockedEdge = 0;
  }

  /**
   * Audit helper: measures maximum perpendicular deviation (in world px) of a stroke from the ruler edge.
   */
  measureStrokeDeviation(stroke) {
    if (!stroke || !stroke.points || stroke.points.length < 2) return 0;
    let maxDev = 0;
    const targetY = Math.abs(this._toLocal(stroke.points[0].x, stroke.points[0].y).ly);
    for (const p of stroke.points) {
      const { ly } = this._toLocal(p.x, p.y);
      const dev = Math.abs(Math.abs(ly) - targetY);
      if (dev > maxDev) maxDev = dev;
    }
    return Number(maxDev.toFixed(3));
  }

  render(ctx, zoom = 1) {
    if (!this.active) return;
    const halfL = this.length * 0.5;
    const halfT = this.thickness * 0.5;

    ctx.save();
    ctx.translate(this.cx, this.cy);
    ctx.rotate((this.angleDeg * Math.PI) / 180);

    // Frosted precision ruler body
    ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
    ctx.strokeStyle = this.lockedEdge !== 0 ? "#0f766e" : "rgba(30, 41, 59, 0.42)";
    ctx.lineWidth = (this.lockedEdge !== 0 ? 2 : 1.3) / zoom;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-halfL, -halfT, this.length, this.thickness, 6);
    else ctx.rect(-halfL, -halfT, this.length, this.thickness);
    ctx.fill();
    ctx.stroke();

    // Highlight active magnetic edge
    if (this.lockedEdge !== 0) {
      const ey = this.lockedEdge * halfT;
      ctx.strokeStyle = "#0f766e";
      ctx.lineWidth = 3 / zoom;
      ctx.beginPath();
      ctx.moveTo(-halfL, ey);
      ctx.lineTo(halfL, ey);
      ctx.stroke();
    }

    // Millimeter & centimeter graduation ticks along top & bottom edges
    ctx.strokeStyle = "rgba(30, 41, 59, 0.48)";
    ctx.lineWidth = 1 / zoom;
    ctx.beginPath();
    for (let x = -halfL + 10; x <= halfL - 10; x += 10) {
      const isMajor = Math.round(x + halfL) % 50 === 0;
      const tickH = isMajor ? 10 : 5;
      ctx.moveTo(x, -halfT);
      ctx.lineTo(x, -halfT + tickH);
      ctx.moveTo(x, halfT);
      ctx.lineTo(x, halfT - tickH);
    }
    ctx.stroke();

    // Center live angle badge
    ctx.fillStyle = "#0f766e";
    ctx.font = "700 11px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`📐 ${this.angleDeg.toFixed(0)}° · Imán activo`, 0, 0);

    // Right-end rotation knob
    ctx.fillStyle = "#f0fdfa";
    ctx.strokeStyle = "#0f766e";
    ctx.lineWidth = 1.6 / zoom;
    ctx.beginPath();
    ctx.arc(halfL - 22, 0, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#0f766e";
    ctx.font = "700 11px sans-serif";
    ctx.fillText("↻", halfL - 22, 0.5);

    ctx.restore();
  }
}
