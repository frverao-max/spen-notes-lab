/**
 * Mecánica 08 — Cinta de Estudio (Active Recall Tape) + Puntero Láser Efímero
 * Ing. Inversa de Goodnotes 6 + Notewise:
 *
 * 1. Cinta de Estudio (StudyTapeManager):
 *    - Arrastra con el S-Pen sobre cualquier fórmula, dosis clínica o concepto para colocar una cinta opaca.
 *    - 1 toque sobre la cinta la vuelve translúcida para REVELAR la respuesta; otro toque la vuelve a OCULTAR.
 *    - Botones globales "Ocultar todas" / "Revelar todas" para autoevaluación tipo flashcard en la hoja infinita.
 *
 * 2. Puntero Láser Efímero (LaserPointerManager):
 *    - Trazo luminoso rojo/cian que señala esquemas y se desvanece suavemente en 1.4 s sin ensuciar tus apuntes.
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export class StudyTapeManager {
  constructor() {
    this.tapes = []; // { id, x1, y1, x2, y2, thickness, color, revealed }
    this.draftTape = null;
    this.defaultColor = "#d97706";
  }

  beginTape(wx, wy, thickness = 26, color = this.defaultColor) {
    this.draftTape = {
      id: `tape_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      x1: wx,
      y1: wy,
      x2: wx,
      y2: wy,
      thickness: clamp(thickness, 16, 56),
      color,
      revealed: false,
    };
  }

  updateTape(wx, wy) {
    if (!this.draftTape) return;
    // Auto-level horizontal/vertical tape gently within 8 degrees so study masks look neat!
    const dx = wx - this.draftTape.x1;
    const dy = wy - this.draftTape.y1;
    if (Math.abs(dx) > 20 && Math.abs(dy) < Math.abs(dx) * 0.14) {
      this.draftTape.x2 = wx;
      this.draftTape.y2 = this.draftTape.y1;
    } else {
      this.draftTape.x2 = wx;
      this.draftTape.y2 = wy;
    }
  }

  finishTape() {
    if (!this.draftTape) return null;
    const t = this.draftTape;
    this.draftTape = null;
    if (Math.hypot(t.x2 - t.x1, t.y2 - t.y1) < 14) return null;
    this.tapes.push(t);
    return t;
  }

  hitTest(wx, wy) {
    for (let i = this.tapes.length - 1; i >= 0; i--) {
      const t = this.tapes[i];
      const d = tapeDistToSegment(wx, wy, t.x1, t.y1, t.x2, t.y2);
      if (d <= t.thickness * 0.62) return t;
    }
    return null;
  }

  toggleAt(wx, wy) {
    const hit = this.hitTest(wx, wy);
    if (!hit) return null;
    hit.revealed = !hit.revealed;
    return hit;
  }

  setAllRevealed(revealed) {
    for (const t of this.tapes) t.revealed = Boolean(revealed);
  }

  clearAll() {
    this.tapes = [];
    this.draftTape = null;
  }

  render(ctx, zoom = 1) {
    const all = this.draftTape ? [...this.tapes, this.draftTape] : this.tapes;
    if (all.length === 0) return;

    for (const t of all) {
      const dx = t.x2 - t.x1;
      const dy = t.y2 - t.y1;
      const len = Math.max(12, Math.hypot(dx, dy));
      const ang = Math.atan2(dy, dx);
      const h = t.thickness;

      ctx.save();
      ctx.translate(t.x1, t.y1);
      ctx.rotate(ang);

      if (t.revealed) {
        // Revealed state: faint translucent tint + dashed border so underlying handwritten ink is 100% readable!
        ctx.fillStyle = "rgba(15, 118, 110, 0.08)";
        ctx.strokeStyle = "rgba(15, 118, 110, 0.65)";
        ctx.lineWidth = 1.4 / zoom;
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-4, -h * 0.5, len + 8, h, 5);
        else ctx.rect(-4, -h * 0.5, len + 8, h);
        ctx.fill();
        ctx.stroke();
      } else {
        // Masked state: opaque tactile study tape with subtle diagonal hatching!
        ctx.fillStyle = "#f5d08a";
        ctx.strokeStyle = "#b45309";
        ctx.lineWidth = 1.5 / zoom;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(-4, -h * 0.5, len + 8, h, 5);
        else ctx.rect(-4, -h * 0.5, len + 8, h);
        ctx.fill();

        // Diagonal stripe pattern clipped inside tape
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = "rgba(180, 83, 9, 0.22)";
        ctx.lineWidth = 3;
        for (let sx = -h; sx < len + h + 16; sx += 11) {
          ctx.beginPath();
          ctx.moveTo(sx, -h * 0.6);
          ctx.lineTo(sx - h * 0.8, h * 0.6);
          ctx.stroke();
        }
        ctx.restore();
        ctx.stroke();

        // Compact "?" study cue in center when wide enough
        if (len > 42) {
          ctx.fillStyle = "#78350f";
          ctx.font = `700 ${Math.max(10, Math.min(13, h * 0.45))}px ui-monospace, monospace`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("?", len * 0.5, 0.5);
        }
      }
      ctx.restore();
    }
  }
}

export class LaserPointerManager {
  constructor({ lifetimeMs = 1400, color = "#ef4444" } = {}) {
    this.lifetimeMs = lifetimeMs;
    this.color = color;
    this.trails = []; // Array of { points: [{x, y, t}], color }
    this.activeTrail = null;
  }

  begin(wx, wy, color = this.color) {
    this.activeTrail = { points: [{ x: wx, y: wy, t: performance.now() }], color };
    this.trails.push(this.activeTrail);
  }

  move(wx, wy) {
    if (!this.activeTrail) return;
    this.activeTrail.points.push({ x: wx, y: wy, t: performance.now() });
  }

  end() {
    this.activeTrail = null;
  }

  hasActiveTrails(now = performance.now()) {
    this.prune(now);
    return this.trails.length > 0;
  }

  prune(now = performance.now()) {
    for (const tr of this.trails) {
      tr.points = tr.points.filter((p) => now - p.t <= this.lifetimeMs);
    }
    this.trails = this.trails.filter((tr) => tr.points.length > 0);
  }

  render(ctx, zoom = 1, now = performance.now()) {
    this.prune(now);
    if (this.trails.length === 0) return false;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (const tr of this.trails) {
      const pts = tr.points;
      if (pts.length === 1) {
        const age = (now - pts[0].t) / this.lifetimeMs;
        const a = clamp(1 - age, 0, 1);
        ctx.fillStyle = tr.color;
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, 5 / zoom, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1];
        const p1 = pts[i];
        const age = (now - p1.t) / this.lifetimeMs;
        const a = clamp(1 - age, 0, 1);
        if (a <= 0.02) continue;

        // Outer neon halo
        ctx.strokeStyle = tr.color;
        ctx.globalAlpha = a * 0.28;
        ctx.lineWidth = (11 * a + 3) / zoom;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();

        // Crisp glowing core
        ctx.strokeStyle = "#ffffff";
        ctx.globalAlpha = a * 0.92;
        ctx.lineWidth = (3.4 * a + 1.2) / zoom;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }

      // Bright laser head dot at newest point
      const tip = pts[pts.length - 1];
      const tipA = clamp(1 - (now - tip.t) / this.lifetimeMs, 0, 1);
      if (tipA > 0.05) {
        ctx.fillStyle = tr.color;
        ctx.globalAlpha = tipA * 0.95;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 4.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
    return true;
  }
}

function tapeDistToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
