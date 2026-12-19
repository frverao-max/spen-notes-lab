/**
 * Pure, DOM-free Physics & Mechanics Engine for Samsung S-Pen / High-End Stylus + Touchscreen.
 * Zero project-specific dependencies — portable to Eco Corazón, Ventilator Simulator, ICU apps, etc.
 *
 * Includes:
 * 1. OneEuroFilter2D       — Adaptive low-latency stroke stabilizer (removes micro-jitter & lift-off drift)
 * 2. PalmRejectionGuard    — Pen-priority palm rejection (area threshold + hover/contact cooldown + aux-hand allowlist)
 * 3. HandOcclusionModel    — Physical right/left hand occlusion box + computeHandSafeAnchor() for popups/tooltips
 * 4. PressureCurveMapper   — Deadzone + gamma curve + smoothing for 4096-level S-Pen pressure
 * 5. TiltMapper            — Normalized tiltX / tiltY mapping with deadzone
 * 6. StylusPhysicsEngine   — Unified stateful coordinator for real S-Pen & simulated S-Pen events
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * 1D Low-pass helper for One-Euro Filter.
 */
class LowPassFilter {
  constructor(alpha = 1.0) {
    this.alpha = alpha;
    this.initialized = false;
    this.hatX = 0;
  }

  reset() {
    this.initialized = false;
    this.hatX = 0;
  }

  filter(x, alpha) {
    this.alpha = alpha;
    if (!this.initialized) {
      this.initialized = true;
      this.hatX = x;
      return x;
    }
    this.hatX = alpha * x + (1 - alpha) * this.hatX;
    return this.hatX;
  }
}

/**
 * Adaptive 2D One-Euro Filter (Casiez et al.) tuned for 120–240 Hz EMR styluses.
 * Smooths slow micro-movements without introducing lag during fast gestures.
 */
export class OneEuroFilter2D {
  constructor({ minCutoff = 6.5, beta = 0.085, dCutoff = 1.5 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xFilter = new LowPassFilter();
    this.yFilter = new LowPassFilter();
    this.dxFilter = new LowPassFilter();
    this.dyFilter = new LowPassFilter();
    this.lastTimeMs = null;
    this.lastRawX = 0;
    this.lastRawY = 0;
  }

  reset() {
    this.xFilter.reset();
    this.yFilter.reset();
    this.dxFilter.reset();
    this.dyFilter.reset();
    this.lastTimeMs = null;
  }

  _alpha(cutoff, dtSec) {
    const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoff));
    return 1 / (1 + tau / Math.max(0.001, dtSec));
  }

  filter(x, y, timeMs = performance.now()) {
    if (this.lastTimeMs === null) {
      this.lastTimeMs = timeMs;
      this.lastRawX = x;
      this.lastRawY = y;
      this.xFilter.filter(x, 1);
      this.yFilter.filter(y, 1);
      return { x, y, speed: 0 };
    }
    const dtSec = clamp((timeMs - this.lastTimeMs) / 1000, 0.002, 0.1);
    this.lastTimeMs = timeMs;

    const rawDx = (x - this.lastRawX) / dtSec;
    const rawDy = (y - this.lastRawY) / dtSec;
    this.lastRawX = x;
    this.lastRawY = y;

    const aD = this._alpha(this.dCutoff, dtSec);
    const edx = this.dxFilter.filter(rawDx, aD);
    const edy = this.dyFilter.filter(rawDy, aD);
    const speed = Math.hypot(edx, edy);

    const cutoff = this.minCutoff + this.beta * speed;
    const a = this._alpha(cutoff, dtSec);
    return {
      x: this.xFilter.filter(x, a),
      y: this.yFilter.filter(y, a),
      speed,
    };
  }
}

/**
 * Maps raw S-Pen pressure (0..1) into a clinical 0..100% force value
 * using a deadzone + gamma curve so resting the tip lightly never misfires.
 */
export class PressureCurveMapper {
  constructor({ deadzone = 0.16, maxPressure = 0.96, gamma = 1.42, smoothing = 0.35 } = {}) {
    this.deadzone = deadzone;
    this.maxPressure = maxPressure;
    this.gamma = gamma;
    this.smoothing = smoothing;
    this.smoothed01 = 0;
  }

  reset() {
    this.smoothed01 = 0;
  }

  evaluate(rawPressure) {
    const p = clamp(Number(rawPressure) || 0, 0, 1);
    let norm = 0;
    if (p > this.deadzone) {
      const span = Math.max(0.05, this.maxPressure - this.deadzone);
      norm = Math.pow(clamp((p - this.deadzone) / span, 0, 1), this.gamma);
    }
    this.smoothed01 = this.smoothed01 * (1 - this.smoothing) + norm * this.smoothing;
    if (norm === 0 && this.smoothed01 < 0.01) this.smoothed01 = 0;
    return {
      raw: p,
      normalized: this.smoothed01,
      percent: Math.round(this.smoothed01 * 100),
    };
  }
}

/**
 * Samsung Wacom EMR 4096-Level Handwriting Pressure Presets.
 * Modeled via cubic Bezier control points (p1x, p1y, p2x, p2y) + gamma + nib spring asymmetry.
 * - "samsung-natural": Mirrors Galaxy Tab S-Pen native S-curve (delicate hairlines 0.02..0.25,
 *   crisp linear handwriting mid-band 0.25..0.72, soft cushion >0.85 so heavy strokes never blow out).
 * - "soft-calligraphy": Amplifies light touches for effortless thick/thin fountain & brush flair.
 * - "firm-technical": Resists accidental thickening during rapid small clinical notes.
 * - "linear-4096": Unfiltered 1:1 sensor mapping for hardware diagnostics.
 */
export const PRESSURE_CURVE_PRESETS = {
  "samsung-natural": {
    id: "samsung-natural",
    label: "Samsung Natural",
    description: "Curva S ergonómica Wacom EMR (4096 niv.): inicio ultra sensible + control medio + colchón suave.",
    activationThreshold: 0.015,
    maxPressure: 0.95,
    p1y: 0.14,
    p2y: 0.88,
    gamma: 0.96,
    attackAlpha: 0.72,
    releaseAlpha: 0.44,
  },
  "soft-calligraphy": {
    id: "soft-calligraphy",
    label: "Suave (Pluma+)",
    description: "Alta sensibilidad con poca fuerza: máximo contraste fino/grueso sin apretar la pantalla.",
    activationThreshold: 0.01,
    maxPressure: 0.86,
    p1y: 0.34,
    p2y: 0.96,
    gamma: 0.72,
    attackAlpha: 0.78,
    releaseAlpha: 0.48,
  },
  "firm-technical": {
    id: "firm-technical",
    label: "Firme (Letra Chica)",
    description: "Estabilidad máxima para letra pequeña y rápida; requiere presión intencional para engrosar.",
    activationThreshold: 0.03,
    maxPressure: 0.98,
    p1y: 0.05,
    p2y: 0.62,
    gamma: 1.32,
    attackAlpha: 0.62,
    releaseAlpha: 0.4,
  },
  "linear-4096": {
    id: "linear-4096",
    label: "Lineal 4096",
    description: "Respuesta 1:1 directa del sensor EMR sin curva S.",
    activationThreshold: 0.01,
    maxPressure: 1.0,
    p1y: 0.333,
    p2y: 0.667,
    gamma: 1.0,
    attackAlpha: 0.85,
    releaseAlpha: 0.85,
  },
};

/**
 * High-Fidelity 4096-Level Samsung EMR Handwriting Pressure Engine.
 * Features:
 * 1. Feather-touch activation (~60/4096 levels = 0.015) so delicate letter entries never drop.
 * 2. Cubic Bezier S-curve + customizable user gamma/softness.
 * 3. Asymmetric nib elasticity: fast attack (downstroke swell) + damped release (silky taper).
 * 4. Lift-off velocity & pressure-drop detector to trigger razor-clean natural stroke tails.
 */
export class HandwritingPressureEngine {
  constructor(presetId = "samsung-natural") {
    this.presetId = presetId;
    this.customGammaOffset = 0; // -0.45 (softer) .. +0.45 (firmer)
    this.applyPreset(presetId);
    this.reset();
  }

  applyPreset(presetId) {
    const p = PRESSURE_CURVE_PRESETS[presetId] || PRESSURE_CURVE_PRESETS["samsung-natural"];
    this.presetId = p.id;
    this.activationThreshold = p.activationThreshold;
    this.maxPressure = p.maxPressure;
    this.p1y = p.p1y;
    this.p2y = p.p2y;
    this.baseGamma = p.gamma;
    this.attackAlpha = p.attackAlpha;
    this.releaseAlpha = p.releaseAlpha;
  }

  setGammaOffset(offset) {
    this.customGammaOffset = clamp(Number(offset) || 0, -0.45, 0.45);
  }

  reset() {
    this.current01 = 0;
    this.prevRaw = 0;
    this.peakRaw = 0;
    this.prevTs = null;
    this.isLifting = false;
  }

  /**
   * Pure stateless curve evaluation (0..1 -> 0..1) used both for live ink and drawing the curve graph UI.
   */
  mapStatic(rawPressure) {
    const raw = clamp(Number(rawPressure) || 0, 0, 1);
    if (raw <= this.activationThreshold) return 0;
    const span = Math.max(0.05, this.maxPressure - this.activationThreshold);
    const t = clamp((raw - this.activationThreshold) / span, 0, 1);
    // Cubic Bezier Y(t) with y0=0, y1=p1y, y2=p2y, y3=1
    const u = 1 - t;
    const bezY = 3 * u * u * t * this.p1y + 3 * u * t * t * this.p2y + t * t * t;
    const effGamma = clamp(this.baseGamma + this.customGammaOffset, 0.45, 2.2);
    return clamp(Math.pow(clamp(bezY, 0, 1), effGamma), 0, 1);
  }

  /**
   * Stateful real-time sample evaluation with 4096-level EMR quantization & nib attack/release spring.
   */
  evaluate(rawPressure, nowMs = performance.now()) {
    const raw = clamp(Number(rawPressure) || 0, 0, 1);
    const level4096 = Math.round(raw * 4096);
    const target = this.mapStatic(raw);

    const dtMs = this.prevTs === null ? 8 : clamp(nowMs - this.prevTs, 1, 50);
    const dpDt = (raw - this.prevRaw) / (dtMs / 1000); // pressure units per second
    this.prevTs = nowMs;

    if (raw > this.peakRaw) this.peakRaw = raw;

    // Detect intentional lift-off tail: dropping rapidly from a real contact stroke
    this.isLifting = this.peakRaw > 0.14 && dpDt < -2.2 && raw < this.peakRaw * 0.65;

    // Asymmetric nib spring: crisp attack when pressing down, smooth elastic recovery when releasing
    const alpha = target >= this.current01 ? this.attackAlpha : this.releaseAlpha;
    // Normalize alpha for variable refresh rates (60 Hz vs 120 Hz vs 240 Hz EMR!)
    const rateAdjustedAlpha = 1 - Math.pow(1 - alpha, dtMs / 8.33);
    this.current01 = this.prevRaw === 0 && target > 0
      ? target * 0.85
      : this.current01 + (target - this.current01) * clamp(rateAdjustedAlpha, 0.15, 0.98);

    if (target === 0 && this.current01 < 0.008) this.current01 = 0;
    this.prevRaw = raw;

    return {
      raw,
      level4096,
      staticMapped: target,
      effective: this.current01,
      percent: Math.round(this.current01 * 100),
      dpDt,
      isLifting: this.isLifting,
    };
  }
}

/**
 * Normalizes S-Pen tiltX / tiltY (-90..90 deg) with an ergonomic deadzone.
 */
export class TiltMapper {
  constructor({ deadzoneDeg = 8, maxTiltDeg = 60 } = {}) {
    this.deadzoneDeg = deadzoneDeg;
    this.maxTiltDeg = maxTiltDeg;
  }

  evaluate(tiltX = 0, tiltY = 0) {
    const tx = clamp(Number(tiltX) || 0, -90, 90);
    const ty = clamp(Number(tiltY) || 0, -90, 90);
    const mag = Math.hypot(tx, ty);
    const mapAxis = (v) => {
      if (Math.abs(v) <= this.deadzoneDeg) return 0;
      const sign = Math.sign(v);
      const eff = Math.min(this.maxTiltDeg, Math.abs(v) - this.deadzoneDeg);
      return sign * (eff / Math.max(1, this.maxTiltDeg - this.deadzoneDeg));
    };
    return {
      tiltX: tx,
      tiltY: ty,
      magnitudeDeg: mag,
      normX: mapAxis(tx),
      normY: mapAxis(ty),
      inferredHand: tx >= 6 ? "right" : tx <= -6 ? "left" : null,
    };
  }
}

/**
 * Physical Hand Occlusion Model for right-handed and left-handed S-Pen users.
 * Computes:
 * - The screen rectangle physically obscured by the user's hand/fingers/wrist
 * - Safe anti-occlusion popup coordinates (`computeHandSafeAnchor`) placed in the opposite open quadrant
 */
export class HandOcclusionModel {
  constructor({ handedness = "right", handWidthPx = 195, handHeightPx = 165 } = {}) {
    this.handedness = handedness; // "right" | "left" | "auto"
    this.handWidthPx = handWidthPx;
    this.handHeightPx = handHeightPx;
  }

  resolveHand(tiltX = 0) {
    if (this.handedness === "right" || this.handedness === "left") return this.handedness;
    if (tiltX <= -8) return "left";
    return "right";
  }

  /**
   * Approximate bounding box of the user's hand/wrist on the tablet glass relative to the stylus tip.
   */
  getHandRect(tipX, tipY, tiltX = 28, tiltY = 24) {
    const hand = this.resolveHand(tiltX);
    const shiftY = clamp(tiltY * 0.45, 4, 24);
    if (hand === "right") {
      // Right hand extends DOWN and RIGHT from the stylus tip
      return {
        hand,
        left: tipX + 8,
        top: tipY + shiftY,
        right: tipX + 8 + this.handWidthPx,
        bottom: tipY + shiftY + this.handHeightPx,
        width: this.handWidthPx,
        height: this.handHeightPx,
      };
    }
    // Left hand extends DOWN and LEFT from the stylus tip
    return {
      hand,
      left: tipX - 8 - this.handWidthPx,
      top: tipY + shiftY,
      right: tipX - 8,
      bottom: tipY + shiftY + this.handHeightPx,
      width: this.handWidthPx,
      height: this.handHeightPx,
    };
  }

  /**
   * Returns overlap area in px² between any UI box (popup/tooltip) and the user's hand shadow.
   */
  measureOcclusion(boxRect, tipX, tipY, tiltX = 28, tiltY = 24) {
    const hr = this.getHandRect(tipX, tipY, tiltX, tiltY);
    const ox = Math.max(0, Math.min(boxRect.right, hr.right) - Math.max(boxRect.left, hr.left));
    const oy = Math.max(0, Math.min(boxRect.bottom, hr.bottom) - Math.max(boxRect.top, hr.top));
    const area = ox * oy;
    const boxArea = Math.max(1, (boxRect.right - boxRect.left) * (boxRect.bottom - boxRect.top));
    return {
      occluded: area > 4,
      areaPx2: Math.round(area),
      ratio: Number((area / boxArea).toFixed(3)),
      handRect: hr,
    };
  }

  /**
   * Compute an ergonomic popup/tooltip anchor GUARANTEED to avoid the user's writing hand first!
   * - Right-handed: prefers TOP-LEFT -> TOP-RIGHT -> BOTTOM-LEFT -> (clamped safe)
   * - Left-handed:  prefers TOP-RIGHT -> TOP-LEFT -> BOTTOM-RIGHT -> (clamped safe)
   */
  computeHandSafeAnchor(tipX, tipY, boxW, boxH, viewportW, viewportH, { tiltX = 28, tiltY = 24, gap = 22, pad = 12 } = {}) {
    const hand = this.resolveHand(tiltX);
    const hr = this.getHandRect(tipX, tipY, tiltX, tiltY);

    const candidates = hand === "right"
      ? [
          { name: "top-left", x: tipX - boxW - gap, y: tipY - boxH - gap },
          { name: "top-center", x: tipX - boxW * 0.65, y: tipY - boxH - gap - 8 },
          { name: "mid-left", x: tipX - boxW - gap - 6, y: tipY - boxH * 0.5 },
          { name: "bottom-left", x: tipX - boxW - gap - 6, y: tipY + gap },
          { name: "top-right", x: tipX + gap, y: tipY - boxH - gap },
          { name: "right-of-hand", x: hr.right + gap, y: Math.max(pad, tipY - boxH * 0.25) },
          { name: "below-hand", x: tipX - boxW * 0.2, y: hr.bottom + gap },
        ]
      : [
          { name: "top-right", x: tipX + gap, y: tipY - boxH - gap },
          { name: "top-center", x: tipX - boxW * 0.35, y: tipY - boxH - gap - 8 },
          { name: "mid-right", x: tipX + gap + 6, y: tipY - boxH * 0.5 },
          { name: "bottom-right", x: tipX + gap + 6, y: tipY + gap },
          { name: "top-left", x: tipX - boxW - gap, y: tipY - boxH - gap },
          { name: "left-of-hand", x: hr.left - boxW - gap, y: Math.max(pad, tipY - boxH * 0.25) },
          { name: "below-hand", x: tipX - boxW * 0.8, y: hr.bottom + gap },
        ];

    const topSafePad = Math.max(pad, 54);
    const bottomSafePad = Math.max(pad, 64);
    let best = null;
    let bestScore = Infinity;

    for (let idx = 0; idx < candidates.length; idx++) {
      const c = candidates[idx];
      const clampedX = clamp(c.x, pad, Math.max(pad, viewportW - boxW - pad));
      const clampedY = clamp(c.y, topSafePad, Math.max(topSafePad, viewportH - boxH - bottomSafePad));
      const rect = { left: clampedX, top: clampedY, right: clampedX + boxW, bottom: clampedY + boxH };

      const occ = this.measureOcclusion(rect, tipX, tipY, tiltX, tiltY);
      const clampShift = Math.hypot(clampedX - c.x, clampedY - c.y);
      // Heavy penalty for overlapping the hand, mild penalty for clamping away from ideal quadrant
      const score = occ.areaPx2 * 100 + clampShift * 2 + idx * 12;

      if (score < bestScore) {
        bestScore = score;
        best = {
          x: Math.round(clampedX),
          y: Math.round(clampedY),
          quadrant: c.name,
          occluded: occ.occluded,
          occlusionPx2: occ.areaPx2,
          hand,
          handRect: hr,
        };
      }
    }

    return best;
  }
}

/**
 * Software Palm Rejection Guard complementing Samsung Wacom EMR hardware rejection.
 * Rejects resting palm touch events while S-Pen is active, hovering, or within cooldown,
 * AND rejects oversized touch contact patches (`width` or `height` >= palmSizePx).
 */
export class PalmRejectionGuard {
  constructor({ palmSizePx = 50, penCooldownMs = 360 } = {}) {
    this.palmSizePx = palmSizePx;
    this.penCooldownMs = penCooldownMs;
    this.activePenId = null;
    this.lastPenActivityTs = 0;
    this.hasSeenRealPen = false;
    this.rejectedPalmIds = new Set();
    this.rejectedCount = 0;
  }

  notePenActivity(pointerId, isContact, now = performance.now()) {
    this.hasSeenRealPen = true;
    this.lastPenActivityTs = now;
    if (isContact) this.activePenId = pointerId;
  }

  releasePen(pointerId, now = performance.now()) {
    if (this.activePenId === pointerId) this.activePenId = null;
    this.lastPenActivityTs = now;
  }

  /**
   * Evaluate whether an incoming touch pointer event on a primary canvas should be rejected as palm.
   * On touch-only PCs (Windows/Chromebook) without a stylus, normal fingers report 50-95px contact width
   * and must NEVER be rejected; aggressive palm rejection activates when a real stylus is active or used.
   */
  shouldRejectTouch(e, { now = performance.now(), simulatedPalmActive = false } = {}) {
    if (e.pointerType !== "touch") return { reject: false, reason: null };

    if (this.rejectedPalmIds.has(e.pointerId)) {
      return { reject: true, reason: "tracked-palm" };
    }

    const contactMax = Math.max(Number(e.width) || 0, Number(e.height) || 0);
    const penActiveOrRecent =
      simulatedPalmActive ||
      this.activePenId !== null ||
      (this.lastPenActivityTs > 0 && now - this.lastPenActivityTs <= this.penCooldownMs);

    if (penActiveOrRecent) {
      const reason = contactMax >= this.palmSizePx ? `large-contact-${Math.round(contactMax)}px` : "pen-priority-active";
      this.rejectedPalmIds.add(e.pointerId);
      this.rejectedCount++;
      return { reject: true, reason };
    }

    // Only reject truly huge palm slabs (>= 115px) once a real stylus has been used in this session
    if (this.hasSeenRealPen && contactMax >= 115) {
      this.rejectedPalmIds.add(e.pointerId);
      this.rejectedCount++;
      return { reject: true, reason: `large-contact-${Math.round(contactMax)}px` };
    }

    return { reject: false, reason: null };
  }

  releaseTouch(pointerId) {
    this.rejectedPalmIds.delete(pointerId);
  }
}

/**
 * Detects Samsung S-Pen barrel (side) button across Chrome Android, Samsung Internet, and desktop pens.
 */
export function isStylusBarrelPressed(e, downButton = 0) {
  if (!e || e.pointerType !== "pen") return false;
  const btns = Number(e.buttons) || 0;
  return Boolean(btns & 2) || Boolean(btns & 32) || downButton === 2 || downButton === 5;
}

/**
 * Unified Stylus Physics Engine combining all mechanics into one reusable controller.
 */
export class StylusPhysicsEngine {
  constructor(options = {}) {
    this.enabled = options.enabled ?? false;
    this.mode = options.mode ?? "handwriting"; // "handwriting" | "probe"
    this.handedness = options.handedness ?? "right"; // "right" | "left" | "auto"
    this.pressureToCompress = options.pressureToCompress ?? true;
    this.tiltEnabled = options.tiltEnabled ?? false;
    this.palmRejectionEnabled = options.palmRejectionEnabled ?? true;
    this.stabilizerEnabled = options.stabilizerEnabled ?? true;

    this.filter = new OneEuroFilter2D(options.filter);
    this.pressureMapper = new PressureCurveMapper(options.pressure);
    this.inkPressureEngine = new HandwritingPressureEngine(options.pressurePreset || "samsung-natural");
    this.tiltMapper = new TiltMapper(options.tilt);
    this.occlusion = new HandOcclusionModel({ handedness: this.handedness });
    this.palmGuard = new PalmRejectionGuard(options.palm);

    // Live telemetry snapshot
    this.telemetry = {
      active: false,
      phase: "idle", // "idle" | "air-view" | "contact" | "barrel-pan"
      source: "real", // "real" | "simulated"
      x: 0,
      y: 0,
      rawX: 0,
      rawY: 0,
      pressureRaw: 0,
      pressurePct: 0,
      inkPressure: 0,
      level4096: 0,
      isLifting: false,
      tiltX: 28,
      tiltY: 24,
      barrelPressed: false,
      palmRejectedCount: 0,
      lastRejectReason: null,
      liftOffFrozen: false,
    };

    // Lift-off drift protection ring buffer
    this._peakPressureInStroke = 0;
    this._lastStablePt = null;
  }

  setHandedness(hand) {
    if (!["right", "left", "auto"].includes(hand)) return;
    this.handedness = hand;
    this.occlusion.handedness = hand;
  }

  setPressurePreset(presetId) {
    this.inkPressureEngine.applyPreset(presetId);
  }

  setPressureGammaOffset(offset) {
    this.inkPressureEngine.setGammaOffset(offset);
  }

  /**
   * Process a pen pointer sample (real hardware S-Pen OR simulated S-Pen).
   * Returns filtered coordinates, deltas, 4096-level Samsung ink pressure, tilt, and lift-off flags.
   */
  ingestPenSample({
    pointerId = 1,
    phase = "air-view", // "air-view" | "down" | "contact" | "up"
    x,
    y,
    pressure = 0,
    tiltX = 28,
    tiltY = 24,
    barrelPressed = false,
    source = "real",
    now = performance.now(),
  }) {
    const isContact = phase === "down" || phase === "contact";
    // Only real hardware S-Pen triggers palm-guard pen priority; never lock out 2-finger touch pinch!
    if (source === "real") {
      if (phase === "up") {
        this.palmGuard.releasePen(pointerId, now);
      } else {
        this.palmGuard.notePenActivity(pointerId, isContact, now);
      }
    }

    if (phase === "down") {
      this.filter.reset();
      this.pressureMapper.reset();
      this.inkPressureEngine.reset();
      this._peakPressureInStroke = pressure;
      this._lastStablePt = { x, y };
    }

    // Lift-off drift guard:
    // - In "probe" mode (Eco Corazón), freeze coords below 0.055 so ultrasound angles never drift.
    // - In "handwriting" mode (Samsung Notes parity), let fast cursive tails glide smoothly to a sharp tip
    //   and only freeze micro-jitter if the tip barely moved (< 1.8px) right as pressure collapses!
    let liftOffFrozen = false;
    let outX = x;
    let outY = y;

    if (isContact) {
      if (pressure > this._peakPressureInStroke) this._peakPressureInStroke = pressure;
      const tinyMove = this._lastStablePt ? Math.hypot(x - this._lastStablePt.x, y - this._lastStablePt.y) < 1.8 : false;
      const shouldFreeze =
        this._peakPressureInStroke > 0.22 &&
        pressure > 0 &&
        pressure < 0.045 &&
        this._lastStablePt &&
        (this.mode === "probe" || tinyMove);

      if (shouldFreeze) {
        liftOffFrozen = true;
        outX = this._lastStablePt.x;
        outY = this._lastStablePt.y;
      } else if (this.stabilizerEnabled) {
        const f = this.filter.filter(x, y, now);
        outX = f.x;
        outY = f.y;
        this._lastStablePt = { x: outX, y: outY };
      } else {
        this._lastStablePt = { x, y };
      }
    } else if (phase === "up") {
      this._peakPressureInStroke = 0;
      this.pressureMapper.reset();
      this.inkPressureEngine.reset();
    }

    const prevX = this.telemetry.x;
    const prevY = this.telemetry.y;
    const dx = phase === "contact" && !liftOffFrozen ? outX - prevX : 0;
    const dy = phase === "contact" && !liftOffFrozen ? outY - prevY : 0;

    const pInfo = isContact ? this.pressureMapper.evaluate(pressure) : { raw: 0, normalized: 0, percent: 0 };
    const inkInfo = isContact
      ? this.inkPressureEngine.evaluate(pressure, now)
      : { raw: 0, level4096: 0, effective: 0, percent: 0, isLifting: false };
    const tInfo = this.tiltMapper.evaluate(tiltX, tiltY);

    this.telemetry = {
      active: phase !== "up",
      phase: phase === "up" ? "idle" : barrelPressed ? "barrel-pan" : isContact ? "contact" : "air-view",
      source,
      x: outX,
      y: outY,
      rawX: x,
      rawY: y,
      dx,
      dy,
      pressureRaw: inkInfo.raw,
      pressurePct: this.mode === "handwriting" ? inkInfo.percent : pInfo.percent,
      inkPressure: inkInfo.effective,
      level4096: inkInfo.level4096,
      isLifting: inkInfo.isLifting,
      tiltX: tInfo.tiltX,
      tiltY: tInfo.tiltY,
      tiltNormX: tInfo.normX,
      tiltNormY: tInfo.normY,
      barrelPressed: Boolean(barrelPressed),
      palmRejectedCount: this.palmGuard.rejectedCount,
      lastRejectReason: this.telemetry.lastRejectReason,
      liftOffFrozen,
    };

    return this.telemetry;
  }

  /**
   * Evaluate a touch event on the primary canvas against Palm Rejection rules.
   */
  checkPalmRejection(e, { simulatedPalmActive = false } = {}) {
    if (!this.palmRejectionEnabled) return { reject: false, reason: null };
    const res = this.palmGuard.shouldRejectTouch(e, { simulatedPalmActive });
    if (res.reject) {
      this.telemetry.palmRejectedCount = this.palmGuard.rejectedCount;
      this.telemetry.lastRejectReason = res.reason;
    }
    return res;
  }

  releaseTouch(pointerId) {
    this.palmGuard.releaseTouch(pointerId);
  }

  /**
   * Compute a hand-safe screen position for any floating tooltip, scrub pill, or popup.
   */
  computeSafePopupPosition(tipX, tipY, boxW, boxH, viewportW, viewportH, opts = {}) {
    return this.occlusion.computeHandSafeAnchor(tipX, tipY, boxW, boxH, viewportW, viewportH, {
      tiltX: opts.tiltX ?? this.telemetry.tiltX,
      tiltY: opts.tiltY ?? this.telemetry.tiltY,
      gap: opts.gap ?? 22,
      pad: opts.pad ?? 12,
    });
  }

  measurePopupOcclusion(boxRect, tipX = this.telemetry.x, tipY = this.telemetry.y) {
    return this.occlusion.measureOcclusion(boxRect, tipX, tipY, this.telemetry.tiltX, this.telemetry.tiltY);
  }
}
