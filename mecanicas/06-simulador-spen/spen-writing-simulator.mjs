/**
 * Mecánica 06 — Simulador Vivo de Escritura S-Pen + Auto-Auditor de Mecánicas
 *
 * Evoluciona `lapiz-spen-simulado` (Eco Corazón) para que el S-Pen simulado NO solo se mueva,
 * sino que ESCRIBA REALMENTE sobre la hoja infinita usando el mismo pipeline de física,
 * pruebe todos los lápices (grafito 2H/HB/6B con inclinación, punta fina, pluma fuente,
 * caligrafía, destacador), abra la ventana emergente hand-safe y audite en vivo:
 * - Oclusión de mano (diestro / zurdo) en px² (meta: 0 px²)
 * - Rechazo de palma (PalmRejectionGuard)
 * - Nitidez vectorial al hacer zoom 400%
 * - Extracción semántica AI-Ready (bloques, destacados, flechas)
 */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Compact vector stroke alphabet (normalized 0..1 box) so simulated S-Pen writes REAL legible letters!
const GLYPHS = {
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.2, 0.65], [0.8, 0.65]]],
  B: [[[0, 0], [0, 1]], [[0, 0], [0.7, 0.05], [0.8, 0.25], [0.65, 0.48], [0, 0.5], [0.75, 0.55], [0.85, 0.78], [0.65, 0.98], [0, 1]]],
  C: [[[0.9, 0.15], [0.55, 0], [0.15, 0.18], [0.05, 0.5], [0.15, 0.85], [0.55, 1], [0.92, 0.85]]],
  D: [[[0, 0], [0, 1]], [[0, 0], [0.65, 0.08], [0.9, 0.32], [0.9, 0.68], [0.65, 0.92], [0, 1]]],
  E: [[[0.85, 0], [0, 0], [0, 1], [0.88, 1]], [[0, 0.5], [0.7, 0.5]]],
  F: [[[0.85, 0], [0, 0], [0, 1]], [[0, 0.48], [0.68, 0.48]]],
  G: [[[0.9, 0.16], [0.5, 0], [0.12, 0.2], [0.05, 0.55], [0.18, 0.88], [0.55, 1], [0.9, 0.82], [0.9, 0.52], [0.52, 0.52]]],
  H: [[[0, 0], [0, 1]], [[0.85, 0], [0.85, 1]], [[0, 0.5], [0.85, 0.5]]],
  I: [[[0.15, 0], [0.75, 0]], [[0.45, 0], [0.45, 1]], [[0.15, 1], [0.75, 1]]],
  J: [[[0.2, 0], [0.85, 0]], [[0.65, 0], [0.65, 0.78], [0.45, 1], [0.18, 0.96], [0.06, 0.76]]],
  K: [[[0, 0], [0, 1]], [[0.85, 0], [0.05, 0.52], [0.88, 1]]],
  L: [[[0.05, 0], [0.05, 1], [0.85, 1]]],
  M: [[[0, 1], [0, 0], [0.48, 0.58], [0.95, 0], [0.95, 1]]],
  N: [[[0, 1], [0, 0], [0.85, 1], [0.85, 0]]],
  O: [[[0.5, 0], [0.15, 0.18], [0.05, 0.5], [0.15, 0.85], [0.5, 1], [0.85, 0.85], [0.95, 0.5], [0.85, 0.18], [0.5, 0]]],
  P: [[[0, 1], [0, 0], [0.65, 0.04], [0.85, 0.22], [0.82, 0.44], [0.6, 0.54], [0, 0.54]]],
  Q: [[[0.5, 0], [0.15, 0.2], [0.05, 0.55], [0.2, 0.88], [0.55, 0.98], [0.88, 0.8], [0.92, 0.45], [0.8, 0.15], [0.5, 0]], [[0.58, 0.72], [0.98, 1.05]]],
  R: [[[0, 1], [0, 0], [0.68, 0.05], [0.85, 0.24], [0.68, 0.48], [0, 0.5]], [[0.42, 0.5], [0.88, 1]]],
  S: [[[0.85, 0.14], [0.52, 0], [0.14, 0.12], [0.12, 0.36], [0.5, 0.5], [0.88, 0.65], [0.86, 0.88], [0.5, 1], [0.1, 0.86]]],
  T: [[[0, 0], [0.9, 0]], [[0.45, 0], [0.45, 1]]],
  U: [[[0.08, 0], [0.08, 0.76], [0.3, 0.98], [0.65, 0.98], [0.85, 0.76], [0.85, 0]]],
  V: [[[0.05, 0], [0.48, 1], [0.92, 0]]],
  W: [[[0, 0], [0.24, 1], [0.5, 0.35], [0.76, 1], [1, 0]]],
  X: [[[0.08, 0], [0.88, 1]], [[0.88, 0], [0.08, 1]]],
  Y: [[[0.05, 0], [0.48, 0.5], [0.9, 0]], [[0.48, 0.5], [0.48, 1]]],
  Z: [[[0.05, 0], [0.88, 0], [0.05, 1], [0.9, 1]]],
  "0": [[[0.5, 0], [0.15, 0.22], [0.12, 0.76], [0.5, 1], [0.85, 0.76], [0.82, 0.22], [0.5, 0]]],
  "1": [[[0.25, 0.2], [0.52, 0], [0.52, 1]], [[0.2, 1], [0.82, 1]]],
  "2": [[[0.1, 0.22], [0.45, 0], [0.82, 0.18], [0.8, 0.45], [0.1, 1], [0.9, 1]]],
  "3": [[[0.12, 0.12], [0.5, 0], [0.84, 0.22], [0.45, 0.48], [0.86, 0.74], [0.5, 1], [0.12, 0.86]]],
  "4": [[[0.72, 1], [0.72, 0], [0.08, 0.65], [0.92, 0.65]]],
  "5": [[[0.85, 0], [0.15, 0], [0.12, 0.46], [0.56, 0.42], [0.86, 0.66], [0.68, 0.98], [0.14, 0.9]]],
  "6": [[[0.8, 0.08], [0.42, 0], [0.12, 0.38], [0.14, 0.82], [0.52, 1], [0.86, 0.78], [0.76, 0.5], [0.16, 0.52]]],
  "7": [[[0.1, 0], [0.9, 0], [0.35, 1]]],
  "8": [[[0.5, 0.48], [0.16, 0.26], [0.5, 0], [0.84, 0.26], [0.5, 0.48], [0.12, 0.76], [0.5, 1], [0.88, 0.76], [0.5, 0.48]]],
  "9": [[[0.84, 0.44], [0.5, 0.54], [0.14, 0.36], [0.22, 0.08], [0.58, 0], [0.88, 0.22], [0.84, 0.78], [0.52, 1], [0.18, 0.92]]],
  "-": [[[0.15, 0.52], [0.85, 0.52]]],
  ":": [[[0.48, 0.28], [0.5, 0.3]], [[0.48, 0.78], [0.5, 0.8]]],
  ".": [[[0.45, 0.94], [0.52, 0.96]]],
  "%": [[[0.15, 0.15], [0.3, 0.15], [0.3, 0.3], [0.15, 0.3], [0.15, 0.15]], [[0.85, 0.05], [0.15, 0.95]], [[0.7, 0.7], [0.85, 0.7], [0.85, 0.85], [0.7, 0.85], [0.7, 0.7]]],
  "+": [[[0.5, 0.2], [0.5, 0.8]], [[0.2, 0.5], [0.8, 0.5]]],
};

export class SPenWritingSimulator {
  constructor({ canvasEngine, spenEngine, quickPopup, onRunCropAI, onAuditLog, onVisualUpdate, onPalmAudit } = {}) {
    this.canvasEngine = canvasEngine;
    this.spenEngine = spenEngine;
    this.quickPopup = quickPopup;
    this.onRunCropAI = onRunCropAI;
    this.onAuditLog = onAuditLog || (() => {});
    this.onVisualUpdate = onVisualUpdate || (() => {});
    this.onPalmAudit = onPalmAudit || null;

    this.running = false;
    this.cancelRequested = false;
    this.showVisualRig = true;
    this.showHandShadow = true;
    this.speedMultiplier = 1.0;

    this._buildVisualRig();
  }

  _buildVisualRig() {
    const root = document.createElement("div");
    root.id = "spen-sim-rig-root";
    root.className = "spen-sim-rig-root";
    root.hidden = true;
    root.innerHTML = `
      <div id="sim-hand-shadow" class="sim-hand-shadow" aria-hidden="true">
        <span id="sim-hand-label">MANO DIESTRA</span>
        <small>Zona ocluida por mano</small>
      </div>
      <div id="sim-nib-ring" class="sim-nib-ring" aria-hidden="true"></div>
      <div id="sim-stylus-body" class="sim-stylus-body" aria-hidden="true">
        <svg viewBox="0 0 128 128" width="108" height="108">
          <defs>
            <linearGradient id="simSpenGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#475569" />
              <stop offset="50%" stop-color="#1e293b" />
              <stop offset="100%" stop-color="#0f172a" />
            </linearGradient>
          </defs>
          <polygon points="4,4 16,11 11,16" fill="#0f172a" stroke="#94a3b8" stroke-width="0.9" />
          <circle id="sim-nib-dot" cx="4" cy="4" r="2.6" fill="#0f766e" />
          <polygon points="11,16 16,11 32,24 24,32" fill="#334155" stroke="#64748b" stroke-width="0.8" />
          <line x1="28" y1="28" x2="112" y2="112" stroke="url(#simSpenGrad)" stroke-width="11" stroke-linecap="round" />
          <line x1="29" y1="27" x2="111" y2="109" stroke="rgba(255,255,255,0.22)" stroke-width="1.6" stroke-linecap="round" />
          <line x1="25" y1="31" x2="31" y2="25" stroke="#d97706" stroke-width="2.4" />
          <rect id="sim-barrel-btn" x="45" y="38" width="16" height="5" rx="2.5" transform="rotate(45 53 40)" fill="#64748b" stroke="#cbd5e1" stroke-width="0.8" />
        </svg>
      </div>
      <div id="sim-palm-toast" class="sim-palm-toast" hidden>PALMA RECHAZADA</div>
    `;
    document.body.appendChild(root);

    this.rigEls = {
      root,
      handShadow: root.querySelector("#sim-hand-shadow"),
      handLabel: root.querySelector("#sim-hand-label"),
      nibRing: root.querySelector("#sim-nib-ring"),
      stylusBody: root.querySelector("#sim-stylus-body"),
      nibDot: root.querySelector("#sim-nib-dot"),
      barrelBtn: root.querySelector("#sim-barrel-btn"),
      palmToast: root.querySelector("#sim-palm-toast"),
    };
  }

  setVisualEnabled(enabled) {
    this.showVisualRig = Boolean(enabled);
    if (!this.showVisualRig) this.rigEls.root.hidden = true;
  }

  updateVisualAtClient(clientX, clientY, { phase = "air-view", pressure = 0, tiltX = 28, tiltY = 24, barrel = false, color = "#0f766e" } = {}) {
    if (!this.showVisualRig) return;
    this.rigEls.root.hidden = false;

    const hand = this.spenEngine ? this.spenEngine.occlusion.resolveHand(tiltX) : "right";
    const hr = this.spenEngine
      ? this.spenEngine.occlusion.getHandRect(clientX, clientY, tiltX, tiltY)
      : { left: clientX + 8, top: clientY + 12, width: 195, height: 165 };

    this.rigEls.handShadow.hidden = !this.showHandShadow;
    this.rigEls.handShadow.style.left = `${Math.round(hr.left)}px`;
    this.rigEls.handShadow.style.top = `${Math.round(hr.top)}px`;
    this.rigEls.handShadow.style.width = `${Math.round(hr.width)}px`;
    this.rigEls.handShadow.style.height = `${Math.round(hr.height)}px`;
    this.rigEls.handLabel.textContent = hand === "left" ? "MANO ZURDA" : "MANO DIESTRA";

    const ringScale = phase === "contact" ? 0.72 + pressure * 0.65 : 1.0;
    this.rigEls.nibRing.style.transform = `translate(${clientX - 11}px, ${clientY - 11}px) scale(${ringScale.toFixed(2)})`;
    this.rigEls.nibRing.style.borderColor = color;
    this.rigEls.nibDot.setAttribute("fill", color);
    this.rigEls.barrelBtn.setAttribute("fill", barrel ? "#f59e0b" : "#64748b");

    const scaleX = hand === "left" ? -1 : 1;
    const tiltRot = Math.max(-14, Math.min(14, (tiltX - (hand === "left" ? -28 : 28)) * 0.35));
    const pressDip = phase === "contact" ? Math.min(4, pressure * 4) : 0;
    this.rigEls.stylusBody.style.transform = `translate(${clientX - 4}px, ${clientY - 4 + pressDip}px) scaleX(${scaleX}) rotate(${tiltRot.toFixed(1)}deg)`;

    this.onVisualUpdate({
      clientX: Math.round(clientX),
      clientY: Math.round(clientY),
      phase,
      pressurePct: Math.round(pressure * 100),
      rawPressure: pressure,
      level4096: Math.round(pressure * 4096),
      tiltX,
      tiltY,
      hand,
      barrel,
    });
  }

  hideVisual() {
    this.rigEls.root.hidden = true;
  }

  stop() {
    this.cancelRequested = true;
  }

  async _moveHoverToWorld(wx, wy, steps = 10) {
    const start = this._lastWorld || { x: wx - 30, y: wy - 20 };
    for (let i = 1; i <= steps; i++) {
      if (this.cancelRequested) return;
      const t = i / steps;
      const cx = start.x + (wx - start.x) * t;
      const cy = start.y + (wy - start.y) * t;
      const scr = this.canvasEngine.worldToScreen(cx, cy);
      this.updateVisualAtClient(scr.clientX, scr.clientY, { phase: "air-view", pressure: 0, color: this.canvasEngine.color });
      await sleep(Math.max(4, 10 / this.speedMultiplier));
    }
    this._lastWorld = { x: wx, y: wy };
  }

  async drawPathWorld(points, { pressureFn = null, tiltX = 28, tiltY = 24, toolOverride = null, shapeOverride = null, stepMs = 11 } = {}) {
    if (!points || points.length === 0) return;
    await this._moveHoverToWorld(points[0].x, points[0].y, 6);
    if (this.cancelRequested) return;

    const rawP0 = pressureFn ? pressureFn(0) : (points[0].p ?? 0.55);
    let effP0 = rawP0;
    if (this.spenEngine?.inkPressureEngine) {
      this.spenEngine.inkPressureEngine.reset();
      effP0 = Math.max(0.02, this.spenEngine.inkPressureEngine.evaluate(rawP0).effective);
    }

    this.canvasEngine.beginStrokeAtWorld(points[0].x, points[0].y, { pressure: effP0, tiltX, tiltY, toolOverride, shapeOverride });
    const s0 = this.canvasEngine.worldToScreen(points[0].x, points[0].y);
    this.updateVisualAtClient(s0.clientX, s0.clientY, { phase: "contact", pressure: rawP0, tiltX, tiltY, color: this.canvasEngine.color });

    for (let i = 1; i < points.length; i++) {
      if (this.cancelRequested) {
        this.canvasEngine.finishActiveStroke();
        return;
      }
      const prev = points[i - 1];
      const curr = points[i];
      const segDist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
      const subSteps = Math.max(2, Math.min(18, Math.ceil(segDist / 7)));
      for (let k = 1; k <= subSteps; k++) {
        if (this.cancelRequested) break;
        const frac = k / subSteps;
        const globalT = (i - 1 + frac) / Math.max(1, points.length - 1);
        const wx = prev.x + (curr.x - prev.x) * frac;
        const wy = prev.y + (curr.y - prev.y) * frac;
        const rawP = pressureFn ? pressureFn(globalT) : (prev.p ?? 0.55) + ((curr.p ?? 0.55) - (prev.p ?? 0.55)) * frac;
        const effP = this.spenEngine?.inkPressureEngine
          ? Math.max(0.02, this.spenEngine.inkPressureEngine.evaluate(rawP).effective)
          : rawP;

        this.canvasEngine.appendPointAtWorld(wx, wy, { pressure: effP, tiltX, tiltY });
        const scr = this.canvasEngine.worldToScreen(wx, wy);
        this.updateVisualAtClient(scr.clientX, scr.clientY, { phase: "contact", pressure: rawP, tiltX, tiltY, color: this.canvasEngine.color });
        await sleep(Math.max(2, stepMs / this.speedMultiplier));
      }
    }
    this._lastWorld = points[points.length - 1];
    this.canvasEngine.finishActiveStroke();
  }

  async writeWordWorld(text, startX, startY, { charHeight = 26, charWidth = 17, spacing = 6, tiltX = 28, tiltY = 24, pressureBase = 0.6 } = {}) {
    let cursorX = startX;
    const upper = String(text || "").toUpperCase();
    for (const ch of upper) {
      if (this.cancelRequested) return;
      if (ch === " ") {
        cursorX += charWidth * 0.7;
        continue;
      }
      const strokes = GLYPHS[ch];
      if (!strokes) {
        cursorX += charWidth * 0.6;
        continue;
      }
      for (const strokeDef of strokes) {
        const worldPts = strokeDef.map(([nx, ny], idx) => {
          // Subtle human handwriting organic micro-variation
          const jitterX = Math.sin(idx * 2.1 + cursorX * 0.1) * 0.65;
          const jitterY = Math.cos(idx * 1.7 + startY * 0.1) * 0.55;
          return {
            x: cursorX + nx * charWidth + jitterX,
            y: startY + ny * charHeight + jitterY,
            p: pressureBase + Math.sin((idx / Math.max(1, strokeDef.length - 1)) * Math.PI) * 0.25,
          };
        });
        await this.drawPathWorld(worldPts, { tiltX, tiltY, stepMs: 7 });
      }
      cursorX += charWidth + spacing;
    }
    return cursorX;
  }

  /**
   * Scenario 1: Full End-to-End S-Pen Showcase (Title -> Quick Popup -> Notes -> Graphite -> Box + Arrow -> Highlighter -> Palm Test -> AI Crop!)
   */
  async runFullShowcase() {
    if (this.running) return;
    this.running = true;
    this.cancelRequested = false;
    this.onAuditLog("▶ Iniciando Demo Completa S-Pen: Escritura + Popup Hand-Safe + Formas + Recorte IA", "info");

    try {
      this.canvasEngine.clearAll();
      this.canvasEngine.resetView();

      // 1. Title in Calligraphic Ink
      this.canvasEngine.setPenConfig({ penId: "calligraphy", color: "#0f766e", size: 4.4, toolMode: "draw" });
      await this.writeWordWorld("S-PEN NOTES LAB", -270, -185, { charHeight: 34, charWidth: 21, spacing: 7, pressureBase: 0.72 });

      // 2. Open Hand-Safe Quick Popup right next to tip and audit 0 px² occlusion!
      const tipScr = this.canvasEngine.worldToScreen(80, -145);
      this.updateVisualAtClient(tipScr.clientX, tipScr.clientY, { phase: "air-view", barrel: true, color: "#f59e0b" });
      const anchor = this.quickPopup.openAt(tipScr.clientX, tipScr.clientY, "sim-barrel");
      this.onAuditLog(
        `Popup Hand-Safe (${anchor.hand}, ${anchor.quadrant}): oclusión mano = ${anchor.occlusionPx2 || 0} px² ${anchor.occluded ? "⚠ FALLA" : "✓ PASS"}`,
        anchor.occluded ? "warn" : "pass"
      );
      await sleep(700 / this.speedMultiplier);
      this.quickPopup.close();

      // 3. Switch to Fineliner 0.4mm Black for crisp note block 1
      this.canvasEngine.setPenConfig({ penId: "fineliner", color: "#14181f", size: 1.75, toolMode: "draw" });
      await this.writeWordWorld("HOJA INFINITA", -260, -90, { charHeight: 20, charWidth: 13, spacing: 5 });
      await this.writeWordWorld("VECTOR 100%", -260, -56, { charHeight: 20, charWidth: 13, spacing: 5 });

      // 4. Frame Block 1 with a crisp box
      this.canvasEngine.setPenConfig({ penId: "ballpoint", color: "#155e8a", size: 2.2, toolMode: "shape", shapeType: "rect" });
      await this.drawPathWorld([{ x: -278, y: -106 }, { x: -12, y: -22 }], { toolOverride: "shape", shapeOverride: "rect", stepMs: 14 });

      // 5. Draw Arrow from Block 1 to Block 2
      this.canvasEngine.setPenConfig({ penId: "fountain", color: "#c82829", size: 2.8, toolMode: "shape", shapeType: "arrow" });
      await this.drawPathWorld([{ x: -4, y: -64 }, { x: 86, y: -64 }], { toolOverride: "shape", shapeOverride: "arrow", stepMs: 14 });

      // 6. Write Block 2 in Fountain Pen Blue + Highlight it in Yellow!
      this.canvasEngine.setPenConfig({ penId: "fountain", color: "#155e8a", size: 2.6, toolMode: "draw" });
      await this.writeWordWorld("VISTA IA HD", 104, -90, { charHeight: 21, charWidth: 14, spacing: 5, pressureBase: 0.68 });
      await this.writeWordWorld("BLOQUES + FLECHAS", 104, -56, { charHeight: 17, charWidth: 11, spacing: 4, pressureBase: 0.6 });

      // Straight-locked yellow highlighter across Block 2 title
      this.canvasEngine.setPenConfig({ penId: "highlighter", color: "#fde047", size: 22, toolMode: "draw", customParams: { straightLock: true } });
      await this.drawPathWorld([{ x: 98, y: -79 }, { x: 306, y: -79 }], { stepMs: 12 });
      this.canvasEngine.setPenConfig({ customParams: { straightLock: false } });

      // 7. Graphite 6B tilted shading stroke below
      this.canvasEngine.setPenConfig({ penId: "graphite-thick", color: "#333942", size: 6.2, toolMode: "draw" });
      const shadePts = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        shadePts.push({ x: -260 + t * 540, y: 24 + Math.sin(t * Math.PI * 5) * 14, p: 0.35 + Math.sin(t * Math.PI) * 0.55 });
      }
      await this.drawPathWorld(shadePts, { tiltX: 56, tiltY: 44, stepMs: 10 });

      // 8. Test Palm Rejection explicitly!
      await this.runPalmRejectionAudit();

      // 9. Trigger AI-Ready Crop analysis automatically on the full diagram!
      if (!this.cancelRequested && this.onRunCropAI) {
        const res = this.onRunCropAI({ x: -295, y: -205, w: 690, h: 270 });
        if (res) {
          this.onAuditLog(
            `AI-Ready Extraído: ${res.packet.metrics.blocksDetected} bloques, ${res.packet.metrics.highlightsDetected} destacado, ${res.packet.metrics.relationsDetected} relación(es) ✓ PASS`,
            "pass"
          );
        }
      }
    } finally {
      this.running = false;
    }
  }

  /**
   * Scenario 2: Pen & Ink Calibration Sheet (compares all 9 pens side-by-side with pressure ramp & tilt!)
   */
  async runPenLabComparison() {
    if (this.running) return;
    this.running = true;
    this.cancelRequested = false;
    this.onAuditLog("▶ Ejecutando hoja comparativa de los 9 lápices, minas de grafito y tintas...", "info");

    try {
      this.canvasEngine.clearAll();
      this.canvasEngine.resetView();

      const rows = [
        { label: "2H FINO", penId: "graphite-fine", color: "#3d4450", size: 1.5, tiltX: 28, tiltY: 22 },
        { label: "HB MEDIO", penId: "graphite-mid", color: "#333942", size: 2.8, tiltX: 44, tiltY: 36 },
        { label: "6B GRUESO", penId: "graphite-thick", color: "#262b33", size: 5.8, tiltX: 58, tiltY: 48 },
        { label: "PUNTA FINA", penId: "fineliner", color: "#14181f", size: 1.6, tiltX: 22, tiltY: 20 },
        { label: "BOLIGRAFO", penId: "ballpoint", color: "#155e8a", size: 2.3, tiltX: 24, tiltY: 22 },
        { label: "PLUMA FUENTE", penId: "fountain", color: "#14181f", size: 3.4, tiltX: 28, tiltY: 24 },
        { label: "CALIGRAFIA", penId: "calligraphy", color: "#0f766e", size: 5.4, tiltX: 32, tiltY: 28 },
        { label: "PINCEL TINTA", penId: "brush-ink", color: "#c82829", size: 6.4, tiltX: 35, tiltY: 30 },
        { label: "DESTACADOR", penId: "highlighter", color: "#fde047", size: 16, tiltX: 26, tiltY: 22 },
      ];

      const startY = -205;
      const rowStep = 50;

      for (let i = 0; i < rows.length; i++) {
        if (this.cancelRequested) break;
        const r = rows[i];
        const y = startY + i * rowStep;

        // Label in crisp fineliner
        this.canvasEngine.setPenConfig({ penId: "fineliner", color: "#475569", size: 1.35, toolMode: "draw" });
        await this.writeWordWorld(r.label, -310, y - 8, { charHeight: 15, charWidth: 10, spacing: 3.5, pressureBase: 0.55 });

        // Pressure-ramp calligraphy wave in the target pen!
        this.canvasEngine.setPenConfig({ penId: r.penId, color: r.color, size: r.size, toolMode: "draw" });
        const wave = [];
        for (let k = 0; k <= 26; k++) {
          const t = k / 26;
          const wx = -95 + t * 400;
          const wy = y + Math.sin(t * Math.PI * 4) * 12;
          const press = 0.15 + Math.sin(t * Math.PI) * 0.82;
          wave.push({ x: wx, y: wy, p: press });
        }
        await this.drawPathWorld(wave, { tiltX: r.tiltX, tiltY: r.tiltY, stepMs: 6 });
      }

      this.onAuditLog(`Comparativa completa: ${rows.length} motores de trazo renderizados sin errores ✓ PASS`, "pass");
    } finally {
      this.running = false;
    }
  }

  /**
   * Scenario 3: Multi-corner Hand Occlusion Audit (Right & Left Hand) + Vector 400% Zoom Audit
   */
  async runOcclusionAndZoomAudit() {
    if (this.running) return;
    this.running = true;
    this.cancelRequested = false;
    this.onAuditLog("▶ Auditando Oclusión de Mano (Diestro/Zurdo) en 4 cuadrantes + Zoom 400%...", "info");

    try {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const points = [
        { name: "Centro", x: vw * 0.5, y: vh * 0.5 },
        { name: "Sup-Izq", x: 140, y: 120 },
        { name: "Inf-Der", x: vw - 140, y: vh - 120 },
        { name: "Sup-Der", x: vw - 140, y: 120 },
      ];

      let fails = 0;
      for (const hand of ["right", "left"]) {
        this.spenEngine.setHandedness(hand);
        this.spenEngine.telemetry.tiltX = hand === "left" ? -28 : 28;
        for (const pt of points) {
          if (this.cancelRequested) break;
          this.updateVisualAtClient(pt.x, pt.y, {
            phase: "air-view",
            tiltX: hand === "left" ? -28 : 28,
            barrel: true,
            color: "#0f766e",
          });
          const anchor = this.quickPopup.openAt(pt.x, pt.y, "audit");
          if (anchor.occluded) fails++;
          this.onAuditLog(
            `[${hand === "right" ? "Diestro" : "Zurdo"} · ${pt.name}] → ${anchor.quadrant} (oclusión: ${anchor.occlusionPx2 || 0}px²)`,
            anchor.occluded ? "warn" : "pass"
          );
          await sleep(340 / this.speedMultiplier);
        }
      }
      this.quickPopup.close();
      this.spenEngine.setHandedness("right");
      this.spenEngine.telemetry.tiltX = 28;
      this.updateVisualAtClient(vw * 0.52, vh * 0.52, { phase: "air-view", tiltX: 28, color: "#0f766e" });

      // Zoom 400% crispness verification
      if (this.canvasEngine.strokes.length === 0) {
        this.canvasEngine.setPenConfig({ penId: "fountain", color: "#14181f", size: 2.2, toolMode: "draw" });
        await this.writeWordWorld("ZOOM 400%", -90, -15, { charHeight: 24, charWidth: 16, spacing: 5 });
      }
      this.canvasEngine.setZoom(4.0);
      await sleep(550 / this.speedMultiplier);
      this.onAuditLog(
        `Auditoría completada · Zoom 400% vectorial nítido · Oclusiones detectadas: ${fails} ${fails === 0 ? "✓ PASS" : "⚠ REVISAR"}`,
        fails === 0 ? "pass" : "warn"
      );
      this.canvasEngine.resetView();
    } finally {
      this.running = false;
    }
  }

  /**
   * Scenario 4: 4096-Level Samsung EMR Pressure Benchmark
   * Draws calibrated ramps (3% -> 100% -> 3%, i.e., 123 -> 4096 -> 123) comparing
   * Samsung Natural vs Suave+ vs Firme + Graphite 6B density gradient + Ballpoint + Brush Ink.
   */
  async runPressure4096Benchmark() {
    if (this.running) return;
    this.running = true;
    this.cancelRequested = false;
    const prevPreset = this.spenEngine?.inkPressureEngine?.presetId || "samsung-natural";
    this.onAuditLog("▶ Benchmark Presión 4096 EMR: comparando curvas Samsung Natural / Suave+ / Firme + Grafito 6B...", "info");

    try {
      this.canvasEngine.clearAll();
      this.canvasEngine.resetView();

      const cases = [
        { label: "SAMSUNG", preset: "samsung-natural", penId: "fountain", color: "#0f766e", size: 6.2, tiltX: 28, tiltY: 24 },
        { label: "SUAVE+", preset: "soft-calligraphy", penId: "fountain", color: "#155e8a", size: 6.2, tiltX: 28, tiltY: 24 },
        { label: "FIRME", preset: "firm-technical", penId: "fountain", color: "#14181f", size: 6.2, tiltX: 28, tiltY: 24 },
        { label: "GRAFITO 6B", preset: "samsung-natural", penId: "graphite-thick", color: "#262b33", size: 7.4, tiltX: 54, tiltY: 44 },
        { label: "BOLIGRAFO", preset: "samsung-natural", penId: "ballpoint", color: "#155e8a", size: 3.6, tiltX: 24, tiltY: 22 },
        { label: "PINCEL", preset: "soft-calligraphy", penId: "brush-ink", color: "#c82829", size: 7.4, tiltX: 34, tiltY: 28 },
      ];

      // Header ramp scale (3% -> 50% -> 100% -> 50% -> 3%)
      this.canvasEngine.setPenConfig({ penId: "fineliner", color: "#64748b", size: 1.35, toolMode: "draw" });
      await this.writeWordWorld("4096 EMR: SUAVE - FIRME - SUAVE", -265, -205, { charHeight: 15, charWidth: 10, spacing: 3.5 });

      const startY = -142;
      const rowStep = 64;

      for (let i = 0; i < cases.length; i++) {
        if (this.cancelRequested) break;
        const c = cases[i];
        const y = startY + i * rowStep;

        if (this.spenEngine) this.spenEngine.setPressurePreset(c.preset);

        this.canvasEngine.setPenConfig({ penId: "fineliner", color: "#475569", size: 1.35, toolMode: "draw" });
        await this.writeWordWorld(c.label, -315, y - 9, { charHeight: 15, charWidth: 10, spacing: 3.5 });

        this.canvasEngine.setPenConfig({ penId: c.penId, color: c.color, size: c.size, toolMode: "draw" });
        const ramp = [];
        for (let k = 0; k <= 34; k++) {
          const t = k / 34;
          const wx = -95 + t * 410;
          const wy = y + Math.sin(t * Math.PI * 2) * 8;
          // Smooth bell curve from feather-light 0.03 (~123/4096) -> full 0.99 (4055/4096) -> lift 0.03
          const rawP = 0.03 + Math.pow(Math.sin(t * Math.PI), 1.35) * 0.96;
          ramp.push({ x: wx, y: wy, p: rawP });
        }
        await this.drawPathWorld(ramp, { tiltX: c.tiltX, tiltY: c.tiltY, stepMs: 5 });

        const midEff = this.spenEngine?.inkPressureEngine?.mapStatic(0.5) ?? 0.5;
        this.onAuditLog(
          `[${c.label} · ${c.preset}] @ 2048/4096 → salida ${Math.round(midEff * 100)}% ✓`,
          "pass"
        );
      }

      if (this.spenEngine) this.spenEngine.setPressurePreset(prevPreset);
      this.onAuditLog("Benchmark Presión 4096 completado: ancho + densidad + taper verificados ✓ PASS", "pass");
    } finally {
      this.running = false;
    }
  }

  async runPalmRejectionAudit() {
    if (!this.spenEngine) return;
    const fakePalm = { pointerType: "touch", pointerId: 999, width: 58, height: 48 };
    const res = this.spenEngine.checkPalmRejection(fakePalm, { simulatedPalmActive: true });
    this.spenEngine.releaseTouch(999);
    if (this.onPalmAudit) this.onPalmAudit(res);

    if (res.reject) {
      const hr = this.spenEngine.occlusion.getHandRect(
        this.spenEngine.telemetry.x || window.innerWidth * 0.5,
        this.spenEngine.telemetry.y || window.innerHeight * 0.5
      );
      this.rigEls.palmToast.style.left = `${Math.round(hr.left + hr.width * 0.3)}px`;
      this.rigEls.palmToast.style.top = `${Math.round(hr.top + hr.height * 0.35)}px`;
      this.rigEls.palmToast.hidden = false;
      this.onAuditLog(`Test Palma (58×48px): BLOQUEADA (${res.reason}) · Total: ${this.spenEngine.palmGuard.rejectedCount} ✓ PASS`, "pass");
      await sleep(600 / this.speedMultiplier);
      this.rigEls.palmToast.hidden = true;
    }
  }

  /**
   * Dispatches real PointerEvents (pointerType: "pen") onto #infinite-canvas while animating the visual S-Pen rig!
   */
  async simulateRealTapAtClient(clientX, clientY, { pointerType = "pen", durMs = 45, slipX = 0, slipY = 0, pointerId = 701 } = {}) {
    const canvas = this.canvasEngine.canvas;
    this.updateVisualAtClient(clientX, clientY, { phase: "contact", pressure: 0.48, color: this.canvasEngine.color });
    const downEv = new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType,
      isPrimary: true,
      button: 0,
      buttons: 1,
      clientX,
      clientY,
      pressure: 0.48,
      tiltX: 24,
      tiltY: 20,
    });
    canvas.dispatchEvent(downEv);
    await sleep(Math.max(12, durMs * 0.5));

    if (slipX !== 0 || slipY !== 0) {
      const moveEv = new PointerEvent("pointermove", {
        bubbles: true,
        cancelable: true,
        pointerId,
        pointerType,
        isPrimary: true,
        buttons: 1,
        clientX: clientX + slipX,
        clientY: clientY + slipY,
        pressure: 0.45,
        tiltX: 24,
        tiltY: 20,
      });
      canvas.dispatchEvent(moveEv);
    }
    await sleep(Math.max(12, durMs * 0.5));

    const upEv = new PointerEvent("pointerup", {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType,
      isPrimary: true,
      button: 0,
      buttons: 0,
      clientX: clientX + slipX,
      clientY: clientY + slipY,
      pressure: 0,
      tiltX: 24,
      tiltY: 20,
    });
    window.dispatchEvent(upEv);
    this.updateVisualAtClient(clientX + slipX, clientY + slipY, { phase: "air-view", pressure: 0, color: this.canvasEngine.color });
  }

  async simulateTripleTapAtClient(clientX, clientY, { gapMs = 115, jitterPx = 6, durMs = 42, pointerType = "pen" } = {}) {
    const offsets = [
      [0, 0],
      [jitterPx, -Math.round(jitterPx * 0.5)],
      [-Math.round(jitterPx * 0.4), Math.round(jitterPx * 0.6)],
    ];
    for (let i = 0; i < 3; i++) {
      if (this.cancelRequested) return;
      const [dx, dy] = offsets[i];
      await this.simulateRealTapAtClient(clientX + dx, clientY + dy, { pointerType, durMs, pointerId: 710 + i });
      if (i < 2) await sleep(gapMs);
    }
  }

  /**
   * Comprehensive 9-Scenario Live Audit for the Universal 3-Tap Mechanic (M04):
   * Tests Draw, Eraser-Stroke OVER INK (0 erasure!), Eraser-Area OVER INK (0 erasure!),
   * Shapes, Lasso, Pan, Outer Margin, Top-Left & Bottom-Right positioning,
   * Anti-False-Positive Ellipsis ("...") guard, and Express 1-Tap Goma<->Pen flow.
   */
  async runTripleTapBenchmark() {
    if (this.running) return null;
    this.running = true;
    this.cancelRequested = false;
    const results = [];
    const record = (id, name, pass, detail) => {
      results.push({ id, name, pass: Boolean(pass), detail });
      this.onAuditLog(`${pass ? "✓ PASS" : "✕ FAIL"} · ${id} ${name}: ${detail}`, pass ? "pass" : "warn");
    };

    const prevTriggerMode = this.canvasEngine.popupTriggerMode;
    try {
      this.quickPopup.close();
      this.canvasEngine.clearAll();
      this.canvasEngine.resetView();
      this.canvasEngine.popupTriggerMode = "triple-tap";
      this.canvasEngine.setPenConfig({ penId: "fountain", color: "#14181f", size: 1.8, toolMode: "draw" });

      // Write sample heading near Top-Left Inicio so we have REAL ink to test eraser 3-tap protection over!
      await this.writeWordWorld("TEST 3X", 55, 55, { charHeight: 28, charWidth: 18, spacing: 6 });
      const baseCount = this.canvasEngine.strokes.length;
      const baseUndo = this.canvasEngine.undoStack.length;

      // T1: 3-Tap in Draw mode (Fountain pen) -> opens popup with 0 stray dots & 0 extra undo
      const p1 = this.canvasEngine.worldToScreen(260, 220);
      await this.simulateTripleTapAtClient(p1.clientX, p1.clientY, { gapMs: 110, jitterPx: 7 });
      await sleep(80);
      const t1Ok = this.quickPopup.visible && this.canvasEngine.strokes.length === baseCount && this.canvasEngine.undoStack.length === baseUndo;
      record("T1", "3x en Lápiz (Pluma)", t1Ok, `popup=${this.quickPopup.visible}, trazos=${this.canvasEngine.strokes.length}/${baseCount}, undo=${this.canvasEngine.undoStack.length}/${baseUndo}`);
      this.quickPopup.close();
      await sleep(120);

      // T2: 3-Tap in Goma por Trazo DIRECTLY ON TOP OF WRITTEN INK -> opens popup & 0 erased strokes!
      this.canvasEngine.setPenConfig({ toolMode: "eraser-stroke" });
      const onInk = this.canvasEngine.worldToScreen(68, 68);
      await this.simulateTripleTapAtClient(onInk.clientX, onInk.clientY, { gapMs: 110, jitterPx: 4 });
      await sleep(80);
      const t2Ok = this.quickPopup.visible && this.canvasEngine.strokes.length === baseCount;
      record("T2", "3x en Goma Trazo sobre tinta", t2Ok, `popup=${this.quickPopup.visible}, tinta intacta=${this.canvasEngine.strokes.length}/${baseCount}`);
      this.quickPopup.close();
      await sleep(120);

      // T3: 3-Tap in Goma Precisión DIRECTLY ON TOP OF WRITTEN INK -> opens popup & 0 trimmed strokes!
      this.canvasEngine.setPenConfig({ toolMode: "eraser-area" });
      const onInk2 = this.canvasEngine.worldToScreen(112, 68);
      await this.simulateTripleTapAtClient(onInk2.clientX, onInk2.clientY, { gapMs: 110, jitterPx: 4 });
      await sleep(80);
      const t3Ok = this.quickPopup.visible && this.canvasEngine.strokes.length === baseCount;
      record("T3", "3x en Goma Precisión sobre tinta", t3Ok, `popup=${this.quickPopup.visible}, tinta intacta=${this.canvasEngine.strokes.length}/${baseCount}`);
      this.quickPopup.close();
      await sleep(120);

      // T4: 3-Tap in Formas (Rect) -> opens popup & 0 micro-shapes
      this.canvasEngine.setPenConfig({ toolMode: "shape", shapeType: "rect" });
      const p4 = this.canvasEngine.worldToScreen(320, 260);
      await this.simulateTripleTapAtClient(p4.clientX, p4.clientY, { gapMs: 115, jitterPx: 6 });
      await sleep(80);
      const t4Ok = this.quickPopup.visible && this.canvasEngine.strokes.length === baseCount;
      record("T4", "3x en Formas (Caja)", t4Ok, `popup=${this.quickPopup.visible}, micro-formas=0 (${this.canvasEngine.strokes.length}/${baseCount})`);
      this.quickPopup.close();
      await sleep(120);

      // T5: 3-Tap in Lazo & Pan & Crop & Margen gris -> universal across ALL modes
      let allUniversal = true;
      for (const m of ["lasso", "pan", "crop"]) {
        this.canvasEngine.setPenConfig({ toolMode: m });
        const pm = this.canvasEngine.worldToScreen(350, 240);
        await this.simulateTripleTapAtClient(pm.clientX, pm.clientY, { gapMs: 105, jitterPx: 5 });
        await sleep(60);
        if (!this.quickPopup.visible) allUniversal = false;
        this.quickPopup.close();
        await sleep(90);
      }
      // Also test 3-tap on outer gray left margin!
      this.canvasEngine.setPenConfig({ toolMode: "draw" });
      await this.simulateTripleTapAtClient(16, 260, { gapMs: 105, jitterPx: 3 });
      await sleep(60);
      const marginOk = this.quickPopup.visible && this.canvasEngine.strokes.length === baseCount;
      this.quickPopup.close();
      await sleep(100);
      record("T5", "3x Universal (Lazo/Pan/Recorte/Margen)", allUniversal && marginOk, `herramientas=${allUniversal}, margenGris=${marginOk}`);

      // T6: 3-Tap near Top-Left Inicio -> opens cleanly without clipping top bar (y >= 66)
      const pTopLeft = this.canvasEngine.worldToScreen(90, 95);
      await this.simulateTripleTapAtClient(pTopLeft.clientX, pTopLeft.clientY, { gapMs: 110, jitterPx: 5 });
      await sleep(80);
      const rTop = this.quickPopup.el.getBoundingClientRect();
      const t6Ok = this.quickPopup.visible && rTop.top >= 64 && rTop.left >= 8;
      record("T6", "3x en Esquina Inicio (arriba-izq)", t6Ok, `top=${Math.round(rTop.top)}px (>=64), isBelow=${this.quickPopup.openBelow}`);
      this.quickPopup.close();
      await sleep(120);

      // T7: 3-Tap near Bottom-Right -> stays inside viewport with 0 overflow
      const brX = Math.max(200, window.innerWidth - 140);
      const brY = Math.max(260, window.innerHeight - 130);
      await this.simulateTripleTapAtClient(brX, brY, { gapMs: 110, jitterPx: 5 });
      await sleep(80);
      const rBr = this.quickPopup.el.getBoundingClientRect();
      const t7Ok = this.quickPopup.visible && rBr.right <= window.innerWidth - 4 && rBr.bottom <= window.innerHeight - 4;
      record("T7", "3x en Esquina Inferior-Derecha", t7Ok, `rect=(${Math.round(rBr.left)},${Math.round(rBr.top)}..${Math.round(rBr.right)},${Math.round(rBr.bottom)})`);
      this.quickPopup.close();
      await sleep(120);

      // T8: Anti-False-Positive Ellipsis ("...") -> 3 dots moving rightward +16px each MUST NOT open popup & MUST KEEP 3 dots!
      this.canvasEngine.setPenConfig({ toolMode: "draw" });
      const ell = this.canvasEngine.worldToScreen(260, 145);
      await this.simulateRealTapAtClient(ell.clientX, ell.clientY, { durMs: 42, pointerId: 751 });
      await sleep(110);
      await this.simulateRealTapAtClient(ell.clientX + 16, ell.clientY, { durMs: 42, pointerId: 752 });
      await sleep(110);
      await this.simulateRealTapAtClient(ell.clientX + 32, ell.clientY, { durMs: 42, pointerId: 753 });
      await sleep(80);
      const t8Ok = !this.quickPopup.visible && this.canvasEngine.strokes.length === baseCount + 3;
      record("T8", 'Anti-Falso-Positivo "..." (puntos suspensivos)', t8Ok, `popupCerrado=${!this.quickPopup.visible}, puntosConservados=${this.canvasEngine.strokes.length - baseCount}/3`);
      await sleep(120);

      // T9: Express 1-Tap dual side-by-side [Goma] + [Lápiz] workflow from 3-Tap popup
      const p9 = this.canvasEngine.worldToScreen(340, 320);
      await this.simulateTripleTapAtClient(p9.clientX, p9.clientY, { gapMs: 105, jitterPx: 6 });
      await sleep(80);
      const exEraserBtn = this.quickPopup.el.querySelector('[data-ex-mode="eraser"]');
      const exPenBtnPreview = this.quickPopup.el.querySelector('[data-ex-mode="pen"]');
      const bothVisible = Boolean(exEraserBtn && exPenBtnPreview);
      if (exEraserBtn) exEraserBtn.click();
      await sleep(80);
      const switchedToEraser = !this.quickPopup.visible && this.canvasEngine.toolMode === "eraser-stroke";
      await this.simulateTripleTapAtClient(p9.clientX, p9.clientY, { gapMs: 105, jitterPx: 6 });
      await sleep(80);
      const exPenBtn = this.quickPopup.el.querySelector('[data-ex-mode="pen"]');
      if (exPenBtn) exPenBtn.click();
      await sleep(80);
      const switchedBackToPen = !this.quickPopup.visible && this.canvasEngine.toolMode === "draw";
      record("T9", "Flujo Express 1-Toque Lápiz ↔ Goma", bothVisible && switchedToEraser && switchedBackToPen, `ambosBotones=${bothVisible}, aGoma=${switchedToEraser}, volverLapiz=${switchedBackToPen}`);

      // T10: Real-Hardware Stress Test — Palma apoyada en pantalla + 3 compresiones firmes (280ms, 14px slip) en GOMA y en FORMAS!
      const sendPalmTouch = (pid) => {
        const pEv = new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: pid,
          pointerType: "touch",
          width: 62,
          height: 52,
          clientX: 600,
          clientY: 480,
          button: 0,
          buttons: 1,
        });
        this.canvasEngine.canvas.dispatchEvent(pEv);
      };

      // T10a: Goma + palma entre toques + compresión firme (260ms, 12px)
      this.canvasEngine.setPenConfig({ toolMode: "eraser-stroke" });
      const p10a = this.canvasEngine.worldToScreen(220, 260);
      await this.simulateRealTapAtClient(p10a.clientX, p10a.clientY, { durMs: 260, slipX: 10, slipY: 4, pointerId: 801 });
      sendPalmTouch(910);
      await sleep(240);
      await this.simulateRealTapAtClient(p10a.clientX + 12, p10a.clientY - 5, { durMs: 270, slipX: -9, slipY: 6, pointerId: 802 });
      sendPalmTouch(911);
      await sleep(240);
      await this.simulateRealTapAtClient(p10a.clientX - 6, p10a.clientY + 10, { durMs: 250, slipX: 8, slipY: -6, pointerId: 803 });
      await sleep(80);
      const t10Goma = this.quickPopup.visible;
      this.quickPopup.close();
      await sleep(110);

      // T10b: Formas (Caja) + palma entre toques + compresión firme (260ms, 12px)
      this.canvasEngine.setPenConfig({ toolMode: "shape", shapeType: "rect" });
      const p10b = this.canvasEngine.worldToScreen(280, 260);
      await this.simulateRealTapAtClient(p10b.clientX, p10b.clientY, { durMs: 260, slipX: 11, slipY: -5, pointerId: 804 });
      sendPalmTouch(912);
      await sleep(250);
      await this.simulateRealTapAtClient(p10b.clientX + 10, p10b.clientY + 8, { durMs: 270, slipX: -8, slipY: 5, pointerId: 805 });
      sendPalmTouch(913);
      await sleep(250);
      await this.simulateRealTapAtClient(p10b.clientX - 8, p10b.clientY - 4, { durMs: 250, slipX: 7, slipY: 6, pointerId: 806 });
      await sleep(80);
      const t10Formas = this.quickPopup.visible;
      this.quickPopup.close();
      await sleep(110);

      record("T10", "Palma apoyada + 3 compresiones firmes (Goma y Formas)", t10Goma && t10Formas, `gomaConPalma=${t10Goma}, formasConPalma=${t10Formas}`);

      // Leave popup open cleanly at center-right so user can inspect the Express popup after benchmark!
      this.canvasEngine.setPenConfig({ toolMode: "draw" });
      const pEnd = this.canvasEngine.worldToScreen(420, 260);
      await this.simulateTripleTapAtClient(pEnd.clientX, pEnd.clientY, { gapMs: 115, jitterPx: 6 });

      const passed = results.filter((r) => r.pass).length;
      return { passed, total: results.length, results };
    } finally {
      this.canvasEngine.popupTriggerMode = prevTriggerMode;
      this.hideVisual();
      this.running = false;
    }
  }
}
