/**
 * Mecánica 02 — Hoja Infinita Vectorial sin Pérdida de Calidad
 *
 * - Coordenadas de mundo continuas (zoom 15% .. 800%, pan ilimitado)
 * - Re-renderizado vectorial a máxima resolución DPR del dispositivo (cero pixelación)
 * - Culling espacial por bounding box (solo renderiza trazos visibles en cámara)
 * - Palm Rejection real integrado con `StylusPhysicsEngine` (Mecánica 01):
 *     * S-Pen escribe con 4096 niveles de presión + tilt + OneEuroFilter2D + getCoalescedEvents
 *     * Dedos (1 dedo en modo pan / 2 dedos pinch-zoom) navegan la hoja suavemente
 *     * Toque 2 dedos = Undo, 3 dedos = Redo
 *     * Botón lateral del S-Pen: borrador rápido o menú emergente según preferencia
 * - Borrador inteligente (por trazo completo o por área)
 * - Lazo (seleccionar, mover y re-colorear trazos)
 * - Auto-Forma (Hold-to-Snap al sostener la punta 380 ms)
 */

import {
  computeStrokeBounds,
  detectAutoShape,
  getPenProfile,
  getSemanticRoleForColor,
  renderVectorStroke,
  smoothWorldPoints,
} from "../03-motor-lapices/pen-engine.mjs?v=16";
import { isStylusBarrelPressed } from "../01-spen-fisica/spen-physics-engine.mjs?v=16";
import { StudyTapeManager, LaserPointerManager } from "../08-cinta-estudio-y-laser/study-tools.mjs?v=16";
import { PrecisionRuler } from "../09-regla-y-precision-concepts/precision-ruler.mjs?v=16";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export const TRIPLE_TAP_PRESETS = {
  fast: {
    id: "fast",
    label: "Rápido",
    windowMs: 920,
    maxGapMs: 460,
    maxTapDurMs: 320,
    maxSlipPx: 18,
    clusterRadiusPx: 42,
  },
  balanced: {
    id: "balanced",
    label: "Balanceado",
    windowMs: 1380,
    maxGapMs: 680,
    maxTapDurMs: 440,
    maxSlipPx: 24,
    clusterRadiusPx: 54,
  },
  relaxed: {
    id: "relaxed",
    label: "Relajado",
    windowMs: 1900,
    maxGapMs: 920,
    maxTapDurMs: 580,
    maxSlipPx: 32,
    clusterRadiusPx: 66,
  },
};

export const PAPER_BACKGROUNDS = [
  { id: "paper-blank", label: "Hoja en Blanco", bg: "#ffffff", line: "rgba(100,116,139,0.08)", dark: false },
  { id: "paper-warm", label: "Papel Cálido", bg: "#fbfaf6", line: "rgba(100,116,139,0.14)", dark: false },
  { id: "dotted", label: "Punteado", bg: "#fcfbf8", line: "rgba(71,85,105,0.28)", dark: false },
  { id: "lined", label: "Rayado", bg: "#fcfbf8", line: "rgba(59,130,246,0.16)", dark: false },
  { id: "grid", label: "Cuadriculado", bg: "#fcfbf8", line: "rgba(100,116,139,0.16)", dark: false },
  { id: "ecg", label: "Milimetrado ECG", bg: "#fff9f7", line: "rgba(220,38,38,0.15)", dark: false },
  { id: "dark-board", label: "Pizarra Oscura", bg: "#141820", line: "rgba(148,163,184,0.12)", dark: true },
];

export class InfiniteVectorCanvas {
  constructor(
    canvasEl,
    { spenEngine, onStrokeAdded, onStateChange, onQuickPopupRequest, onTelemetry, onTapeToggled, onHoverDwell, onTapProgress, onTapDebug, isPopupOpen } = {}
  ) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d", { alpha: false, desynchronized: true });
    this.spenEngine = spenEngine;
    this.onStrokeAdded = onStrokeAdded || null;
    this.onStateChange = onStateChange || null;
    this.onQuickPopupRequest = onQuickPopupRequest || null;
    this.onTelemetry = onTelemetry || null;
    this.onTapeToggled = onTapeToggled || null;
    this.onHoverDwell = onHoverDwell || null;
    this.onTapProgress = onTapProgress || null;
    this.onTapDebug = onTapDebug || null;
    this.isPopupOpen = isPopupOpen || (() => false);

    // Hoja con límite fijo en Izquierda (x = 0) y Superior (y = 0) -> Infinita hacia Derecha (+X) y Abajo (+Y)
    this.originPadX = 34;
    this.originPadY = 74;
    this._cameraInitialized = false;
    // Camera (world -> screen: sx = (wx - cam.x) * zoom + vw/2)
    this.camera = { x: 0, y: 0, zoom: 1.0 };
    this.minZoom = 0.18;
    this.maxZoom = 8.0;
    this.zoomLocked = false;

    // Paper & Document State — Hoja en blanco infinita con personalización de plantilla
    this.paperId = "paper-blank";
    this.paperSpacing = 28; // 20 | 28 | 38 | 50
    this.paperOpacity = 1.0; // 0.55 | 1.0 | 1.65
    this.showMarginLine = false;
    this.strokes = [];
    this.undoStack = [];
    this.redoStack = [];
    this.selectedIds = new Set();

    // Active Tool State
    this.toolMode = "draw"; // "draw" | "eraser-stroke" | "eraser-area" | "shape" | "lasso" | "pan" | "crop" | "tape" | "laser"
    this.shapeType = "line"; // "line" | "arrow" | "rect" | "ellipse"
    this.penId = "graphite-mid";
    this.color = "#333942";
    this.size = 0.6;
    this.eraserSize = 14; // Radio en px de pantalla (constante visualmente a 100% o 300% zoom!)
    this.eraseHighlighterOnly = false; // Modo pro: borra solo resaltador sin tocar letra escrita debajo
    this.customParams = {
      opacity: null,
      pressureInfluence: null,
      grain: null,
      smoothing: null,
      taper: null,
      velocityThinning: null,
      nibAngleDeg: null,
      straightLock: false,
    };
    this.holdToSnap = true;
    this.scribbleToErase = false; // Eliminado definitivamente a petición del usuario
    this.penOnlyDraw = false; // When true: only pointerType==='pen' draws; touch always pans
    this.barrelAction = "popup"; // "popup" | "eraser" | "off"

    // Disparador de Ventana Emergente: apagado por defecto (0 interrupciones al escribir; opcional desde Hoja ▾ o botón lateral S-Pen)
    this.popupTriggerMode = "off";
    this.tripleTapPreset = "balanced"; // "fast" | "balanced" | "relaxed"
    this.hoverPopupEnabled = false;
    this.hoverDwellMs = 2000;
    this._hoverRaf = null;
    this._hoverOrigin = null;
    this._hoverStart = 0;
    this._hoverCooldownOrigin = null;
    this._tapHistory = [];
    this._tapDownByPointer = new Map();
    this._tripleTapStats = { triggered: 0, ellipsisBlocked: 0, sideEffectsReverted: 0 };

    // Reverse-Engineered Pro Mechanics (M08 + M09)
    this.studyTape = new StudyTapeManager();
    this.laser = new LaserPointerManager();
    this.ruler = new PrecisionRuler();
    this._tapeDown = null;
    this._rulerPointerId = null;

    // Live transient states
    this.activeStroke = null;
    this.lassoPoints = null;
    this.lassoDragging = null;
    this.cropRectWorld = null;
    this.cropDragStart = null;
    this.onCropFinished = null;
    this.eraserCursor = null;
    this.penHoverCursor = null;
    this._lastErasePos = null;

    // Hold-to-snap timer
    this._holdTimer = null;
    this._lastMoveAnchor = null;
    this._snappedCurrent = false;

    // Multi-touch gesture tracking
    this._activeTouches = new Map();
    this._pinchStart = null;
    this._inMultiTouchGesture = false;
    this._panStart = null;
    this._tapGestureCandidate = null;
    this._rafScheduled = false;
    this._lastFrameTs = performance.now();
    this.fps = 60;
    this.lastRenderMs = 0;
    this.visibleStrokeCount = 0;

    // Dual-layer offscreen static backing canvas (paper + committed strokes cached at full DPR!)
    // While actively writing, render() only blits this buffer (<0.2 ms) + draws activeStroke -> locked 60–120 FPS!
    this._staticCanvas = document.createElement("canvas");
    this._staticCtx = this._staticCanvas.getContext("2d", { alpha: false });
    this._staticDirty = true;
    this._paperPatternCache = new Map();

    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.canvas);
    this.resize();
    this._bindPointerEvents();
    this.requestRender();
  }

  markStaticDirty() {
    this._staticDirty = true;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dpr = dpr;
    this.viewW = Math.max(1, rect.width);
    this.viewH = Math.max(1, rect.height);
    const targetW = Math.round(this.viewW * dpr);
    const targetH = Math.round(this.viewH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    if (this._staticCanvas.width !== targetW || this._staticCanvas.height !== targetH) {
      this._staticCanvas.width = targetW;
      this._staticCanvas.height = targetH;
    }
    if (!this._cameraInitialized && this.viewW > 40 && this.viewH > 40) {
      this.camera = this._getHomeCamera(1.0);
      this._cameraInitialized = true;
    } else {
      this._clampCamera();
    }
    this._staticDirty = true;
    this.requestRender();
  }

  _getHomeCamera(zoom = 1.0) {
    const z = clamp(zoom, this.minZoom, this.maxZoom);
    return {
      x: (this.viewW * 0.5 - this.originPadX) / z,
      y: (this.viewH * 0.5 - this.originPadY) / z,
      zoom: z,
    };
  }

  _clampCamera() {
    if (!this.viewW || !this.viewH) return;
    // Al 100% (o menos) fija el origen limpiamente en (34, 74) para nunca perderte.
    // Al hacer zoom IN (>100%) permite centrar cómodamente la escritura de arriba-izquierda sin chocar contra el borde ni el menú!
    const z = this.camera.zoom;
    const extraPadX = z > 1.0 ? Math.min(this.viewW * 0.38, (z - 1.0) * 185) : 0;
    const extraPadY = z > 1.0 ? Math.min(this.viewH * 0.34, (z - 1.0) * 145) : 0;
    const maxPadX = this.originPadX + extraPadX;
    const maxPadY = this.originPadY + extraPadY;
    const minCamX = (this.viewW * 0.5 - maxPadX) / z;
    const minCamY = (this.viewH * 0.5 - maxPadY) / z;
    if (this.camera.x < minCamX) this.camera.x = minCamX;
    if (this.camera.y < minCamY) this.camera.y = minCamY;
  }

  isNearOrigin() {
    const home = this._getHomeCamera(1.0);
    return (
      Math.abs(this.camera.zoom - 1.0) < 0.05 &&
      Math.abs(this.camera.x - home.x) < 16 &&
      Math.abs(this.camera.y - home.y) < 16
    );
  }

  screenToWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.viewW * 0.5) / this.camera.zoom + this.camera.x,
      y: (sy - this.viewH * 0.5) / this.camera.zoom + this.camera.y,
      sx,
      sy,
    };
  }

  worldToScreen(wx, wy) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = (wx - this.camera.x) * this.camera.zoom + this.viewW * 0.5;
    const sy = (wy - this.camera.y) * this.camera.zoom + this.viewH * 0.5;
    return { sx, sy, clientX: rect.left + sx, clientY: rect.top + sy };
  }

  setPenConfig({ penId, color, size, toolMode, shapeType, customParams, eraserSize, eraseHighlighterOnly, silent = false } = {}) {
    if (penId) {
      this.penId = penId;
      const prof = getPenProfile(penId);
      if (size == null) this.size = prof.baseSize;
    }
    if (color) this.color = color;
    if (typeof size === "number") this.size = clamp(size, 0.2, 48);
    if (typeof eraserSize === "number" && Number.isFinite(eraserSize)) {
      this.eraserSize = clamp(Math.round(eraserSize), 5, 48);
    }
    if (typeof eraseHighlighterOnly === "boolean") {
      this.eraseHighlighterOnly = eraseHighlighterOnly;
    }
    if (toolMode) {
      this.toolMode = toolMode;
      this.eraserCursor = null;
      this.penHoverCursor = null;
      this._lastErasePos = null;
    }
    if (shapeType) this.shapeType = shapeType;
    if (customParams) this.customParams = { ...this.customParams, ...customParams };
    if (!silent) this._emitState();
    this.requestRender();
  }

  setPaper(paperId) {
    if (PAPER_BACKGROUNDS.some((p) => p.id === paperId)) {
      this.paperId = paperId;
      this._staticDirty = true;
      this._emitState();
      this.requestRender();
    }
  }

  setPaperConfig({ paperId, paperSpacing, paperOpacity, showMarginLine, zoomLocked } = {}) {
    let invalidatePattern = false;
    if (paperId && PAPER_BACKGROUNDS.some((p) => p.id === paperId)) {
      this.paperId = paperId;
    }
    if (typeof paperSpacing === "number" && Number.isFinite(paperSpacing)) {
      this.paperSpacing = clamp(Math.round(paperSpacing), 16, 72);
      invalidatePattern = true;
    }
    if (typeof paperOpacity === "number" && Number.isFinite(paperOpacity)) {
      this.paperOpacity = clamp(paperOpacity, 0.3, 2.2);
      invalidatePattern = true;
    }
    if (typeof showMarginLine === "boolean") {
      this.showMarginLine = showMarginLine;
    }
    if (typeof zoomLocked === "boolean") {
      this.zoomLocked = zoomLocked;
    }
    if (invalidatePattern) this._paperPatternCache.clear();
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
  }

  setZoom(nextZoom, pivotClientX = null, pivotClientY = null) {
    const clamped = clamp(nextZoom, this.minZoom, this.maxZoom);
    if (pivotClientX != null && pivotClientY != null) {
      const before = this.screenToWorld(pivotClientX, pivotClientY);
      this.camera.zoom = clamped;
      const after = this.screenToWorld(pivotClientX, pivotClientY);
      this.camera.x += before.x - after.x;
      this.camera.y += before.y - after.y;
    } else {
      this.camera.zoom = clamped;
    }
    this._clampCamera();
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
  }

  resetView() {
    this.camera = this._getHomeCamera(1.0);
    this._cameraInitialized = true;
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
  }

  fitContentToView(padding = 60) {
    if (this.strokes.length === 0) {
      this.resetView();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of this.strokes) {
      const b = s.bounds || computeStrokeBounds(s);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    const contentW = Math.max(100, maxX - minX);
    const contentH = Math.max(100, maxY - minY);
    const zx = (this.viewW - padding * 2) / contentW;
    const zy = (this.viewH - padding * 2) / contentH;
    this.camera.x = (minX + maxX) * 0.5;
    this.camera.y = (minY + maxY) * 0.5;
    this.camera.zoom = clamp(Math.min(zx, zy, 1.35), this.minZoom, this.maxZoom);
    this._clampCamera();
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
  }

  pushUndoSnapshot() {
    this.undoStack.push(
      this.strokes.map((s) => {
        const clone = { ...s, points: s.points.map((p) => ({ ...p })) };
        delete clone._polyCache;
        delete clone._splineCache;
        return clone;
      })
    );
    if (this.undoStack.length > 60 && this._tapHistory.length === 0) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    this.redoStack.push(this.strokes);
    this.strokes = this.undoStack.pop();
    this.selectedIds.clear();
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    this.undoStack.push(this.strokes);
    this.strokes = this.redoStack.pop();
    this.selectedIds.clear();
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
    return true;
  }

  clearAll() {
    if (this.strokes.length === 0) return;
    this.pushUndoSnapshot();
    this.strokes = [];
    this.selectedIds.clear();
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
  }

  recolorSelection(hex) {
    if (this.selectedIds.size === 0) return;
    this.pushUndoSnapshot();
    for (const s of this.strokes) {
      if (this.selectedIds.has(s.id)) {
        s.color = hex;
        s.semanticRole = getSemanticRoleForColor(hex);
      }
    }
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
  }

  deleteSelection() {
    if (this.selectedIds.size === 0) return;
    this.pushUndoSnapshot();
    this.strokes = this.strokes.filter((s) => !this.selectedIds.has(s.id));
    this.selectedIds.clear();
    this._staticDirty = true;
    this._emitState();
    this.requestRender();
  }

  /**
   * Programmatic stroke API used by the Simulated S-Pen Engine (Mecánica 06)
   * so simulated strokes flow through the EXACT same physics & vector pipeline as hardware S-Pen!
   */
  beginStrokeAtWorld(wx, wy, { pressure = 0.55, tiltX = 28, tiltY = 24, toolOverride = null, shapeOverride = null, timeStamp = null } = {}) {
    wx = Math.max(0, wx);
    wy = Math.max(0, wy);
    const mode = toolOverride || this.toolMode;
    const prof = getPenProfile(this.penId);
    if (this.ruler.active && mode === "draw") {
      const snap = this.ruler.tryLockEdge(wx, wy, this.camera.zoom);
      wx = Math.max(0, snap.x);
      wy = Math.max(0, snap.y);
    } else {
      this.ruler.releaseEdgeLock();
    }
    const ts = typeof timeStamp === "number" && timeStamp > 0 ? timeStamp : performance.now();
    const customTaper = this.customParams.taper;
    const stroke = {
      id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      penId: prof.id,
      family: prof.family,
      color: this.color,
      size: this.size,
      opacity: this.customParams.opacity ?? prof.opacity,
      pressureInfluence: this.customParams.pressureInfluence ?? prof.pressureInfluence,
      pressureToOpacity: prof.pressureToOpacity ?? 0,
      minWidthRatio: prof.minWidthRatio ?? 0.3,
      maxWidthRatio: prof.maxWidthRatio ?? 1.5,
      velocityThinning: this.customParams.velocityThinning ?? prof.velocityThinning,
      tiltSpread: prof.tiltSpread,
      grain: this.customParams.grain ?? prof.grain,
      taperStart: customTaper != null ? customTaper * 0.85 : prof.taperStart,
      taperEnd: customTaper != null ? customTaper : prof.taperEnd,
      smoothing: this.customParams.smoothing ?? prof.smoothing,
      nibAngleDeg: this.customParams.nibAngleDeg ?? prof.nibAngleDeg,
      nibRatio: prof.nibRatio,
      straightLock: prof.family === "highlighter" && Boolean(this.customParams.straightLock),
      shapeType: mode === "shape" ? (shapeOverride || this.shapeType) : null,
      semanticRole: getSemanticRoleForColor(this.color),
      createdAt: Date.now(),
      points: [{ x: wx, y: wy, p: pressure, tx: tiltX, ty: tiltY, t: ts }],
    };
    this.activeStroke = stroke;
    this.predictedTail = null;
    this._snappedCurrent = false;
    this._lastMoveAnchor = { x: wx, y: wy, t: ts };
    this.requestRender();
    return stroke;
  }

  appendPointAtWorld(wx, wy, { pressure = 0.55, tiltX = 28, tiltY = 24, timeStamp = null } = {}) {
    if (!this.activeStroke) return;
    wx = Math.max(0, wx);
    wy = Math.max(0, wy);
    if (this.ruler.active && this.ruler.lockedEdge !== 0 && !this.activeStroke.shapeType) {
      const snap = this.ruler.projectLockedPoint(wx, wy);
      wx = Math.max(0, snap.x);
      wy = Math.max(0, snap.y);
    }
    const pts = this.activeStroke.points;
    const last = pts[pts.length - 1];
    const dist = Math.hypot(wx - last.x, wy - last.y);
    // Fine adaptive world-unit spacing for crisp cursive micro-loops at 100%-400% zoom
    const minDist = Math.max(0.18, 0.6 / this.camera.zoom);
    if (dist < minDist) return;

    const now = typeof timeStamp === "number" && timeStamp > 0 ? timeStamp : performance.now();
    if (this.activeStroke.shapeType) {
      if (pts.length === 1) pts.push({ x: wx, y: wy, p: pressure, tx: tiltX, ty: tiltY, t: now });
      else pts[1] = { x: wx, y: wy, p: pressure, tx: tiltX, ty: tiltY, t: now };
    } else {
      // Estabilizador en tiempo real según "Fluidez" del lápiz (sensación sedosa incluso mientras escribes)
      const sm = this.activeStroke.smoothing ?? 0.45;
      let sx = wx;
      let sy = wy;
      if (sm > 0.25 && pts.length >= 2 && this.ruler.lockedEdge === 0) {
        const pull = clamp((sm - 0.22) * 0.36, 0, 0.24);
        sx = wx * (1 - pull) + last.x * pull;
        sy = wy * (1 - pull) + last.y * pull;
      }
      pts.push({ x: sx, y: sy, p: pressure, tx: tiltX, ty: tiltY, t: now });
      if (this.ruler.lockedEdge === 0) this._scheduleHoldToSnap(sx, sy);
    }
    this.requestRender();
  }

  finishActiveStroke() {
    this._clearHoldTimer();
    this.predictedTail = null;
    const wasRulerLocked = this.ruler.lockedEdge !== 0;
    this.ruler.releaseEdgeLock();
    if (!this.activeStroke) return null;
    const stroke = this.activeStroke;
    this.activeStroke = null;

    // 1-tap directly on a Study Tape in Draw mode toggles reveal/mask without leaving an ink dot!
    if (!stroke.shapeType && stroke.points.length <= 2 && this.studyTape.tapes.length > 0) {
      const p0 = stroke.points[0];
      const p1 = stroke.points[stroke.points.length - 1];
      if (Math.hypot(p1.x - p0.x, p1.y - p0.y) < 6 / this.camera.zoom) {
        const hitTape = this.studyTape.toggleAt(p0.x, p0.y);
        if (hitTape) {
          if (this.onTapeToggled) this.onTapeToggled(hitTape);
          this.requestRender();
          return null;
        }
      }
    }

    if (!wasRulerLocked && !stroke.shapeType && stroke.points.length >= 3 && (stroke.smoothing ?? 0) > 0.05) {
      stroke.points = smoothWorldPoints(stroke.points, stroke.smoothing);
    }
    delete stroke._polyCache;
    delete stroke._splineCache;
    stroke.bounds = computeStrokeBounds(stroke);

    this.pushUndoSnapshot();
    this.strokes.push(stroke);
    this._appendStrokeToStaticLayer(stroke);
    if (this.onStrokeAdded) this.onStrokeAdded(stroke);
    this._emitState();
    this.requestRender();
    return stroke;
  }

  _scheduleHoldToSnap(wx, wy) {
    if (!this.holdToSnap || !this.activeStroke || this.activeStroke.family === "highlighter" || this._snappedCurrent) return;
    if (this._lastMoveAnchor && Math.hypot(wx - this._lastMoveAnchor.x, wy - this._lastMoveAnchor.y) > 6 / this.camera.zoom) {
      this._lastMoveAnchor = { x: wx, y: wy, t: performance.now() };
      this._clearHoldTimer();
      this._holdTimer = setTimeout(() => {
        if (!this.activeStroke || this.activeStroke.shapeType) return;
        const detected = detectAutoShape(this.activeStroke.points);
        if (detected) {
          this.activeStroke.shapeType = detected.shapeType;
          this.activeStroke.points = detected.points;
          this._snappedCurrent = true;
          this.requestRender();
        }
      }, 380);
    }
  }

  _clearHoldTimer() {
    if (this._holdTimer) {
      clearTimeout(this._holdTimer);
      this._holdTimer = null;
    }
  }

  _getEraserWorldRadius() {
    // Tamaño constante en píxeles de pantalla: a 300% zoom sigue siendo quirúrgico sin borrar letras vecinas!
    const basePx = clamp(this.eraserSize || 14, 5, 48);
    const screenPx = this.toolMode === "eraser-stroke" ? Math.min(basePx, 24) : basePx;
    return screenPx / Math.max(0.18, this.camera.zoom);
  }

  eraseAtWorld(wx, wy) {
    const radius = this._getEraserWorldRadius();
    this.eraserCursor = { x: wx, y: wy, r: radius, hovering: false };

    // Barrido continuo desde la posición anterior (nunca salta trazos finos 0.4–0.6 px al mover rápido el S-Pen!)
    const prev = this._lastErasePos || { x: wx, y: wy };
    const sweepDist = Math.hypot(wx - prev.x, wy - prev.y);
    const subSteps = Math.min(18, Math.max(1, Math.ceil(sweepDist / Math.max(0.8, radius * 0.55))));
    const probePts = [];
    for (let k = 1; k <= subSteps; k++) {
      const t = k / subSteps;
      probePts.push({ x: prev.x + (wx - prev.x) * t, y: prev.y + (wy - prev.y) * t });
    }
    this._lastErasePos = { x: wx, y: wy };

    let changed = false;

    if (this.toolMode === "eraser-stroke") {
      const remaining = [];
      for (const s of this.strokes) {
        if (this.eraseHighlighterOnly && s.family !== "highlighter") {
          remaining.push(s);
          continue;
        }
        let hit = false;
        for (let k = 0; k < probePts.length; k++) {
          if (this._pointHitsStroke(probePts[k].x, probePts[k].y, s, radius)) {
            hit = true;
            break;
          }
        }
        if (hit) changed = true;
        else remaining.push(s);
      }
      if (changed) {
        if (!this._erasingPushedUndo) {
          this.pushUndoSnapshot();
          this._erasingPushedUndo = true;
        }
        this.strokes = remaining;
        this._staticDirty = true;
        this._emitState();
      }
    } else {
      // Goma Precisión mejorada: recorta tanto por puntos como por segmentos rectos largos sin dejar restos!
      const nextStrokes = [];
      for (const s of this.strokes) {
        if (this.eraseHighlighterOnly && s.family !== "highlighter") {
          nextStrokes.push(s);
          continue;
        }
        if (s.shapeType) {
          let hit = false;
          for (let k = 0; k < probePts.length; k++) {
            if (this._pointHitsStroke(probePts[k].x, probePts[k].y, s, radius)) {
              hit = true;
              break;
            }
          }
          if (hit) changed = true;
          else nextStrokes.push(s);
          continue;
        }

        const b = s.bounds || computeStrokeBounds(s);
        const minPX = Math.min(prev.x, wx) - radius - s.size;
        const maxPX = Math.max(prev.x, wx) + radius + s.size;
        const minPY = Math.min(prev.y, wy) - radius - s.size;
        const maxPY = Math.max(prev.y, wy) + radius + s.size;
        if (b.maxX < minPX || b.minX > maxPX || b.maxY < minPY || b.minY > maxPY) {
          nextStrokes.push(s);
          continue;
        }

        const eraseR = radius + s.size * 0.35;
        let segments = [[]];
        let hitAny = false;
        const pts = s.points;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const pHit = distToSegment(p.x, p.y, prev.x, prev.y, wx, wy) <= eraseR;
          let segCrossed = false;
          if (!pHit && i > 0) {
            const pPrev = pts[i - 1];
            for (let k = 0; k < probePts.length; k++) {
              if (distToSegment(probePts[k].x, probePts[k].y, pPrev.x, pPrev.y, p.x, p.y) <= eraseR) {
                segCrossed = true;
                break;
              }
            }
          }
          if (pHit) {
            hitAny = true;
            if (segments[segments.length - 1].length > 0) segments.push([]);
          } else if (segCrossed) {
            hitAny = true;
            if (segments[segments.length - 1].length > 0) segments.push([]);
            segments[segments.length - 1].push(p);
          } else {
            segments[segments.length - 1].push(p);
          }
        }
        if (!hitAny) {
          nextStrokes.push(s);
        } else {
          changed = true;
          for (const seg of segments) {
            if (seg.length >= 2) {
              const piece = {
                ...s,
                id: `${s.id}_${Math.random().toString(36).slice(2, 5)}`,
                points: seg,
              };
              delete piece._polyCache;
              delete piece._splineCache;
              piece.bounds = computeStrokeBounds(piece);
              nextStrokes.push(piece);
            }
          }
        }
      }
      if (changed) {
        if (!this._erasingPushedUndo) {
          this.pushUndoSnapshot();
          this._erasingPushedUndo = true;
        }
        this.strokes = nextStrokes;
        this._staticDirty = true;
        this._emitState();
      }
    }
    this.requestRender();
  }

  _pointHitsStroke(wx, wy, stroke, radius) {
    const b = stroke.bounds || computeStrokeBounds(stroke);
    if (wx < b.minX - radius || wx > b.maxX + radius || wy < b.minY - radius || wy > b.maxY + radius) return false;
    const pts = stroke.points;
    if (stroke.shapeType === "line" || stroke.shapeType === "arrow") {
      return distToSegment(wx, wy, pts[0].x, pts[0].y, pts[pts.length - 1].x, pts[pts.length - 1].y) <= radius + stroke.size * 0.5;
    }
    if (stroke.shapeType === "rect") {
      const a = pts[0], c = pts[pts.length - 1];
      const x1 = Math.min(a.x, c.x), x2 = Math.max(a.x, c.x);
      const y1 = Math.min(a.y, c.y), y2 = Math.max(a.y, c.y);
      return (
        distToSegment(wx, wy, x1, y1, x2, y1) <= radius ||
        distToSegment(wx, wy, x2, y1, x2, y2) <= radius ||
        distToSegment(wx, wy, x2, y2, x1, y2) <= radius ||
        distToSegment(wx, wy, x1, y2, x1, y1) <= radius
      );
    }
    for (let i = 0; i < pts.length; i++) {
      if (Math.hypot(pts[i].x - wx, pts[i].y - wy) <= radius + (stroke.size || 2) * 0.5) return true;
    }
    return false;
  }

  _bindPointerEvents() {
    let activeDrawPointerId = null;
    let barrelEraserActive = false;
    let nativeTouchPinch = false;

    const anchorPinchFromPair = (p0, p1) => {
      const x0 = p0.clientX ?? p0.x, y0 = p0.clientY ?? p0.y;
      const x1 = p1.clientX ?? p1.x, y1 = p1.clientY ?? p1.y;
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const wMid = this.screenToWorld(midX, midY);
      this._pinchStart = {
        dist: Math.max(12, Math.hypot(x1 - x0, y1 - y0)),
        midX,
        midY,
        worldX: wMid.x,
        worldY: wMid.y,
        zoom: this.camera.zoom,
      };
    };

    const applyPinchFromPair = (p0, p1) => {
      const x0 = p0.clientX ?? p0.x, y0 = p0.clientY ?? p0.y;
      const x1 = p1.clientX ?? p1.x, y1 = p1.clientY ?? p1.y;
      if (!this._pinchStart) anchorPinchFromPair(p0, p1);
      const dist = Math.hypot(x1 - x0, y1 - y0);
      const midX = (x0 + x1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      if (Math.hypot(midX - this._pinchStart.midX, midY - this._pinchStart.midY) > 8 || Math.abs(dist - this._pinchStart.dist) > 8) {
        if (this._tapGestureCandidate) this._tapGestureCandidate.moved = true;
      }
      const scale = dist / Math.max(12, this._pinchStart.dist);
      const nextZoom = this.zoomLocked
        ? this._pinchStart.zoom
        : clamp(this._pinchStart.zoom * scale, this.minZoom, this.maxZoom);
      const rect = this.canvas.getBoundingClientRect();
      const sx = midX - rect.left;
      const sy = midY - rect.top;
      this.camera.zoom = nextZoom;
      this.camera.x = this._pinchStart.worldX - (sx - this.viewW * 0.5) / nextZoom;
      this.camera.y = this._pinchStart.worldY - (sy - this.viewH * 0.5) / nextZoom;
      this._clampCamera();
      this._staticDirty = true;
      this._emitState();
      this.requestRender();
    };

    const cancelActiveToolsForPinch = () => {
      if (this.activeStroke) {
        this.activeStroke = null;
        this.predictedTail = null;
        this._clearHoldTimer();
        this.ruler.releaseEdgeLock();
      }
      if (this.strokes.length > 0) {
        const prev = this.strokes[this.strokes.length - 1];
        if (Date.now() - (prev.createdAt || 0) < 200 && (prev.points?.length || 0) <= 4) {
          this.strokes.pop();
          this._staticDirty = true;
        }
      }
      activeDrawPointerId = null;
      this._panStart = null;
      this._tapeDown = null;
      this._rulerPointerId = null;
      this._lastErasePos = null;
      this._tapDownByPointer.clear();
      this._tapHistory = [];
    };

    const startPinchAnchor = () => {
      const pts = [...this._activeTouches.values()];
      if (pts.length >= 2) anchorPinchFromPair(pts[0], pts[1]);
    };

    // Native TouchEvent 2-finger pinch-zoom + guaranteed self-healing on Windows Touch PCs, Android, and iPadOS
    this.canvas.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches && e.touches.length >= 2) {
          e.preventDefault();
          cancelActiveToolsForPinch();
          nativeTouchPinch = true;
          this._inMultiTouchGesture = true;
          anchorPinchFromPair(e.touches[0], e.touches[1]);
          this._tapGestureCandidate = { count: e.touches.length, startTs: performance.now(), moved: false };
          this.requestRender();
        }
      },
      { passive: false }
    );
    this.canvas.addEventListener(
      "touchmove",
      (e) => {
        e.preventDefault();
        if (e.touches && e.touches.length >= 2) {
          nativeTouchPinch = true;
          this._inMultiTouchGesture = true;
          applyPinchFromPair(e.touches[0], e.touches[1]);
        }
      },
      { passive: false }
    );
    const onNativeTouchEnd = (e) => {
      if (!e.touches || e.touches.length === 0) {
        if (this._tapGestureCandidate && nativeTouchPinch) {
          const dur = performance.now() - this._tapGestureCandidate.startTs;
          if (!this._tapGestureCandidate.moved && dur < 280) {
            if (this._tapGestureCandidate.count === 2) this.undo();
            else if (this._tapGestureCandidate.count >= 3) this.redo();
          }
        }
        nativeTouchPinch = false;
        this._inMultiTouchGesture = false;
        this._pinchStart = null;
        this._tapGestureCandidate = null;
        this._activeTouches.clear();
      } else if (e.touches.length >= 2) {
        anchorPinchFromPair(e.touches[0], e.touches[1]);
      } else {
        this._pinchStart = null;
      }
    };
    this.canvas.addEventListener("touchend", onNativeTouchEnd, { passive: true });
    this.canvas.addEventListener("touchcancel", onNativeTouchEnd, { passive: true });
    this.canvas.addEventListener("gesturestart", (e) => e.preventDefault());
    this.canvas.addEventListener("gesturechange", (e) => e.preventDefault());

    this.canvas.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (this.onQuickPopupRequest) {
        this.onQuickPopupRequest(e.clientX, e.clientY, "contextmenu");
      }
    });

    // Wheel zoom + Windows Precision Touchpad pinch (ctrlKey === true) centered on pointer!
    this.canvas.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (this.zoomLocked) {
          // Con zoom bloqueado, la rueda desplaza vertical/horizontal suavemente
          this.camera.x += e.deltaX / this.camera.zoom;
          this.camera.y += e.deltaY / this.camera.zoom;
          this._clampCamera();
          this._staticDirty = true;
          this._emitState();
          this.requestRender();
          return;
        }
        if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
          const sens = e.ctrlKey ? 0.0085 : 0.0016;
          const factor = Math.exp(-e.deltaY * sens);
          this.setZoom(this.camera.zoom * factor, e.clientX, e.clientY);
        }
      },
      { passive: false }
    );

    const cancelHoverDwell = () => {
      if (this._hoverRaf) {
        cancelAnimationFrame(this._hoverRaf);
        this._hoverRaf = null;
      }
      this._hoverOrigin = null;
      if (this.onHoverDwell) this.onHoverDwell({ active: false, progress: 0, remainingSec: 0, x: 0, y: 0 });
    };

    const startHoverDwell = (cx, cy) => {
      cancelHoverDwell();
      this._hoverOrigin = { x: cx, y: cy };
      this._hoverStart = performance.now();
      const graceMs = 260;

      const tick = (now) => {
        if (!this._hoverOrigin || !this.hoverPopupEnabled || this.isPopupOpen()) {
          cancelHoverDwell();
          return;
        }
        const elapsed = now - this._hoverStart;
        const dwellMs = Math.max(600, Number(this.hoverDwellMs) || 2000);
        if (elapsed >= graceMs && this.onHoverDwell) {
          const frac = Math.min(1, (elapsed - graceMs) / Math.max(200, dwellMs - graceMs));
          this.onHoverDwell({
            active: true,
            progress: frac,
            remainingSec: Math.max(0, (dwellMs - elapsed) / 1000),
            x: this._hoverOrigin.x,
            y: this._hoverOrigin.y,
          });
        }
        if (elapsed >= dwellMs) {
          const ox = this._hoverOrigin.x;
          const oy = this._hoverOrigin.y;
          cancelHoverDwell();
          this._hoverCooldownOrigin = { x: ox, y: oy };
          if (this.onQuickPopupRequest) this.onQuickPopupRequest(ox, oy, "hover-dwell");
          return;
        }
        this._hoverRaf = requestAnimationFrame(tick);
      };
      this._hoverRaf = requestAnimationFrame(tick);
    };

    this.cancelHoverDwell = cancelHoverDwell;
    this.canvas.addEventListener("pointerleave", () => {
      cancelHoverDwell();
      if (this.eraserCursor?.hovering || this.penHoverCursor) {
        if (this.eraserCursor?.hovering) this.eraserCursor = null;
        this.penHoverCursor = null;
        this.requestRender();
      }
    });

    const resetUniversalTap = () => {
      this._tapDownByPointer.clear();
      this._tapHistory = [];
    };

    const emitTapDebug = (status, info = {}) => {
      if (!this.onTapDebug) return;
      this.onTapDebug({
        ts: Date.now(),
        status,
        toolMode: this.toolMode,
        ...info,
      });
    };

    const getTripleTapCfg = () => TRIPLE_TAP_PRESETS[this.tripleTapPreset] || TRIPLE_TAP_PRESETS.balanced;

    const evaluateUniversalTripleTap = (e, createdStrokeId = null) => {
      const tapDown = this._tapDownByPointer.get(e.pointerId);
      if (!tapDown) return false;
      this._tapDownByPointer.delete(e.pointerId);

      if (this.popupTriggerMode !== "triple-tap") {
        this._tapHistory = [];
        emitTapDebug("modo-apagado", { pointerType: tapDown.pointerType });
        return false;
      }

      if (this._inMultiTouchGesture) {
        this._tapHistory = [];
        emitTapDebug("multitoque", { pointerType: tapDown.pointerType });
        return false;
      }

      const cfg = getTripleTapCfg();
      const now = performance.now();
      const dur = Math.round(now - tapDown.t);
      const moveDist = Math.round(Math.max(tapDown.maxMove, Math.hypot(e.clientX - tapDown.x, e.clientY - tapDown.y)));

      if (dur > cfg.maxTapDurMs) {
        this._tapHistory = [];
        emitTapDebug(`descartado-largo (${dur}ms > ${cfg.maxTapDurMs}ms)`, { pointerType: tapDown.pointerType, dur, moveDist });
        return false;
      }
      if (moveDist > cfg.maxSlipPx) {
        this._tapHistory = [];
        emitTapDebug(`descartado-arrastre (${moveDist}px > ${cfg.maxSlipPx}px)`, { pointerType: tapDown.pointerType, dur, moveDist });
        return false;
      }

      // Prune expired taps or taps too far from previous tap / anchor
      // Medimos el espacio entre levantada anterior y bajada actual para que compresiones firmes no caduquen por tiempo de apoyo
      const lastPrev = this._tapHistory[this._tapHistory.length - 1];
      if (lastPrev && tapDown.t - lastPrev.t > cfg.maxGapMs) {
        this._tapHistory = [];
      }
      this._tapHistory = this._tapHistory.filter(
        (tp) => now - tp.t <= cfg.windowMs && Math.hypot(tp.x - tapDown.x, tp.y - tapDown.y) <= cfg.clusterRadiusPx
      );

      this._tapHistory.push({
        x: tapDown.x,
        y: tapDown.y,
        t: now,
        strokeId: createdStrokeId,
        undoLenBefore: tapDown.undoLenBefore,
        toolMode: tapDown.toolMode,
        pointerType: tapDown.pointerType,
      });

      // Guard anti-falso-positivo: puntos suspensivos "..." (solo cuando está dibujando tinta, 3 puntos avanzando en línea recta)
      if (this._tapHistory.length >= 3 && tapDown.toolMode === "draw") {
        const [t1, t2, t3] = this._tapHistory.slice(-3);
        const v1x = t2.x - t1.x;
        const v1y = t2.y - t1.y;
        const v2x = t3.x - t2.x;
        const v2y = t3.y - t2.y;
        const d1 = Math.hypot(v1x, v1y);
        const d2 = Math.hypot(v2x, v2y);
        const d13 = Math.hypot(t3.x - t1.x, t3.y - t1.y);
        if (d1 >= 10 && d2 >= 10 && d13 >= 24) {
          const cos = (v1x * v2x + v1y * v2y) / (d1 * d2);
          if (cos > 0.78) {
            // Es un "..." o línea punteada deliberada -> conservar tinta y NO abrir popup!
            this._tapHistory = [];
            this._tripleTapStats.ellipsisBlocked++;
            emitTapDebug('puntos-suspensivos "..." conservados', { pointerType: tapDown.pointerType, dur, moveDist });
            return false;
          }
        }
      }

      if (this._tapHistory.length === 1) {
        emitTapDebug("toque 1/3", { pointerType: tapDown.pointerType, dur, moveDist });
        return false;
      }

      // Feedback táctil sutil en el toque 2/3
      if (this._tapHistory.length === 2) {
        emitTapDebug("toque 2/3", { pointerType: tapDown.pointerType, dur, moveDist });
        const [t1, t2] = this._tapHistory;
        if (Math.hypot(t2.x - t1.x, t2.y - t1.y) <= Math.min(34, cfg.clusterRadiusPx * 0.85) && this.onTapProgress) {
          this.onTapProgress({ count: 2, x: tapDown.x, y: tapDown.y });
        }
        return false;
      }

      if (this._tapHistory.length >= 3) {
        const taps = this._tapHistory.slice(-3);
        const firstTap = taps[0];
        const tapIds = new Set(taps.map((tp) => tp.strokeId).filter(Boolean));
        this._tapHistory = [];

        // Reversión universal 0 efectos secundarios:
        // - En Lápiz/Formas: borra los 3 puntitos/microformas y sus 3 snapshots de Undo
        // - En Goma (Trazo o Precisión): RESTAURA cualquier trazo tocado accidentalmente al hacer los 3 toques!
        let reverted = false;
        if (this.undoStack.length > firstTap.undoLenBefore) {
          const restored = this.undoStack[firstTap.undoLenBefore];
          if (Array.isArray(restored)) {
            this.strokes = restored;
            this.undoStack.length = firstTap.undoLenBefore;
            this.redoStack = [];
            reverted = true;
          }
        } else if (tapIds.size > 0) {
          this.strokes = this.strokes.filter((s) => !tapIds.has(s.id));
          reverted = true;
        }

        if (reverted) {
          this._tripleTapStats.sideEffectsReverted++;
          this.selectedIds.clear();
          this._staticDirty = true;
        }

        // Si estaba en modo recorte y solo hizo 3 toques rápidos, conservar el modo limpio
        if (firstTap.toolMode === "crop" && this.toolMode === "draw") {
          this.toolMode = "crop";
        }

        this._tripleTapStats.triggered++;
        this._emitState();
        this.requestRender();
        emitTapDebug("✓ 3/3 POPUP ABIERTO", { pointerType: tapDown.pointerType, dur, moveDist, reverted });
        if (this.onTapProgress) this.onTapProgress({ count: 3, x: tapDown.x, y: tapDown.y });
        if (this.onQuickPopupRequest) this.onQuickPopupRequest(tapDown.x, tapDown.y, "triple-tap");
        return true;
      }

      return false;
    };

    const safeCapture = (e) => {
      if (e.pointerType !== "touch") {
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
      }
    };

    this.canvas.addEventListener("pointerdown", (e) => {
      cancelHoverDwell();
      this._hoverCooldownOrigin = { x: e.clientX, y: e.clientY };

      // CRÍTICO: Notificar actividad S-Pen en TODOS los modos (Goma, Formas, Lazo, Pan, Recorte, Lápiz!)
      // para que PalmRejectionGuard proteja siempre contra la palma apoyada en la pantalla!
      const isPen = e.pointerType === "pen";
      if (isPen && this.spenEngine?.palmGuard) {
        this.spenEngine.palmGuard.notePenActivity(e.pointerId, true, e.timeStamp || performance.now());
      }

      // If floating popup is open, tapping outside dismisses it cleanly (no stray ink dot!)
      if (this.isPopupOpen()) {
        resetUniversalTap();
        return;
      }

      // 1. Multi-touch pinch-zoom & Palm rejection on touch events
      if (e.pointerType === "touch") {
        if (this.spenEngine) {
          const palm = this.spenEngine.checkPalmRejection(e);
          if (palm.reject) {
            // NUNCA borrar _tapHistory del S-Pen cuando la palma apoyada es rechazada!
            emitTapDebug(`palma-ignorada (${palm.reason})`, { pointerType: "touch" });
            if (this.onTelemetry) this.onTelemetry({ palmRejected: true, reason: palm.reason });
            return;
          }
        }
        this._activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });

        if (nativeTouchPinch || this._activeTouches.size >= 2) {
          cancelActiveToolsForPinch();
          this._inMultiTouchGesture = true;
          if (!nativeTouchPinch) {
            startPinchAnchor();
            this._tapGestureCandidate = { count: this._activeTouches.size, startTs: performance.now(), moved: false };
          }
          this.requestRender();
          return;
        }
        if (this._inMultiTouchGesture) {
          return;
        }
      }

      // 2. S-Pen barrel button handling
      const barrel = isPen ? isStylusBarrelPressed(e, e.button) : (e.button === 2);
      if (barrel) {
        resetUniversalTap();
        if (this.barrelAction === "popup") {
          if (this.onQuickPopupRequest) this.onQuickPopupRequest(e.clientX, e.clientY, "barrel-button");
          return;
        }
        if (this.barrelAction === "pan") {
          this._panStart = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, camX: this.camera.x, camY: this.camera.y };
          safeCapture(e);
          return;
        }
        if (this.barrelAction === "eraser") {
          barrelEraserActive = true;
        }
      }

      // Registro universal por pointerId SOLO cuando 3 toques está activado explícitamente (0 sobrecarga ni interferencia al escribir!)
      if (this.popupTriggerMode === "triple-tap" && (e.button === 0 || isPen || e.pointerType === "touch")) {
        this._tapDownByPointer.set(e.pointerId, {
          pointerId: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          t: performance.now(),
          maxMove: 0,
          undoLenBefore: this.undoStack.length,
          toolMode: this.toolMode,
          pointerType: e.pointerType,
        });
      }

      if (e.pointerType === "touch" && this.penOnlyDraw) {
        this._panStart = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, camX: this.camera.x, camY: this.camera.y };
        return;
      }

      // Middle mouse or Pan mode -> Pan
      if (e.button === 1 || this.toolMode === "pan") {
        if (e.button === 1) resetUniversalTap();
        this._panStart = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, camX: this.camera.x, camY: this.camera.y };
        safeCapture(e);
        return;
      }

      // 2b. M09 Precision Ruler move / rotate handle
      if (this.ruler.active) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        const rHit = this.ruler.hitTestHandle(w.x, w.y);
        if (rHit) {
          resetUniversalTap();
          this.ruler.beginInteraction(rHit, w.x, w.y);
          this._rulerPointerId = e.pointerId;
          safeCapture(e);
          this.requestRender();
          return;
        }
      }

      // 2c. M08 Study Tape (Active Recall) — tap existing tape to toggle, drag to place new tape
      if (this.toolMode === "tape") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this._tapeDown = { pointerId: e.pointerId, wx: w.x, wy: w.y, moved: false };
        safeCapture(e);
        return;
      }

      // 2d. M08 Ephemeral Laser Pointer (fades automatically in 1.4 s)
      if (this.toolMode === "laser") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.laser.begin(w.x, w.y);
        activeDrawPointerId = e.pointerId;
        safeCapture(e);
        this.requestRender();
        return;
      }

      // 3. Crop tool on infinite canvas
      if (this.toolMode === "crop") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.cropDragStart = { x: w.x, y: w.y };
        this.cropRectWorld = { x: w.x, y: w.y, w: 0, h: 0 };
        activeDrawPointerId = e.pointerId;
        safeCapture(e);
        this.requestRender();
        return;
      }

      // 4. Lasso tool
      if (this.toolMode === "lasso") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        // Check if clicking inside existing selection bbox -> drag to move!
        if (this.selectedIds.size > 0 && this._isInsideSelectionBounds(w.x, w.y)) {
          this.pushUndoSnapshot();
          this.lassoDragging = { pointerId: e.pointerId, lastX: w.x, lastY: w.y };
        } else {
          if (this.selectedIds.size > 0) {
            this.selectedIds.clear();
            this._staticDirty = true;
          }
          this.lassoPoints = [{ x: w.x, y: w.y }];
        }
        activeDrawPointerId = e.pointerId;
        safeCapture(e);
        this.requestRender();
        return;
      }

      // 5. Eraser
      if (barrelEraserActive || this.toolMode === "eraser-stroke" || this.toolMode === "eraser-area") {
        activeDrawPointerId = e.pointerId;
        this._erasingPushedUndo = false;
        this._lastErasePos = null;
        this.penHoverCursor = null;
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.eraseAtWorld(w.x, w.y);
        safeCapture(e);
        return;
      }

      // 6. Standard Drawing / Shape with OneEuroFilter2D & 4096-Level Samsung Pressure
      // Si el toque cae fuera del límite izquierdo o superior (en el margen gris), no ensucia la hoja
      // (pero _tapDownByPointer sigue activo para permitir 3 toques también desde el margen!)
      const wProbe = this.screenToWorld(e.clientX, e.clientY);
      if (wProbe.x < -2 || wProbe.y < -2) return;

      activeDrawPointerId = e.pointerId;
      this.penHoverCursor = null;
      safeCapture(e);

      let cx = e.clientX;
      let cy = e.clientY;
      const sampleTs = e.timeStamp || performance.now();
      const rawPressure = isPen ? (e.pressure || 0.5) : 0.55;
      let effPressure = rawPressure;
      let tiltX = isPen ? (e.tiltX || 24) : 24;
      let tiltY = isPen ? (e.tiltY || 20) : 20;

      if (this.spenEngine) {
        const tel = this.spenEngine.ingestPenSample({
          pointerId: e.pointerId,
          phase: "down",
          x: cx,
          y: cy,
          pressure: rawPressure,
          tiltX,
          tiltY,
          barrelPressed: barrel,
          source: isPen ? "real" : "simulated",
          now: sampleTs,
        });
        cx = tel.x;
        cy = tel.y;
        effPressure = Math.max(0.02, tel.inkPressure);
        if (this.onTelemetry) {
          this.onTelemetry({ rawPressure, inkPressure: effPressure, level4096: tel.level4096 });
        }
      }

      const w = this.screenToWorld(cx, cy);
      this.beginStrokeAtWorld(w.x, w.y, { pressure: effPressure, tiltX, tiltY, timeStamp: sampleTs });
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "pen" && this.spenEngine?.palmGuard) {
        const isDown = (e.buttons || 0) > 0 || (e.pressure || 0) > 0.01;
        this.spenEngine.palmGuard.notePenActivity(e.pointerId, isDown, e.timeStamp || performance.now());
      }

      const trackedTap = this._tapDownByPointer.get(e.pointerId);
      if (trackedTap) {
        trackedTap.maxMove = Math.max(
          trackedTap.maxMove,
          Math.hypot(e.clientX - trackedTap.x, e.clientY - trackedTap.y)
        );
      }

      // Previsualización Air View S-Pen / Mouse (círculo exacto de Goma o micro-aro del Lápiz antes de apoyar!)
      const isHovering =
        e.pointerType !== "touch" &&
        (!e.buttons || e.buttons === 0) &&
        (e.pointerType !== "pen" || (e.pressure || 0) <= 0.01) &&
        activeDrawPointerId === null &&
        !this._panStart &&
        !this._rulerPointerId &&
        !this.isPopupOpen();

      if (isHovering) {
        const hw = this.screenToWorld(e.clientX, e.clientY);
        if (this.toolMode === "eraser-stroke" || this.toolMode === "eraser-area") {
          this.eraserCursor = { x: hw.x, y: hw.y, r: this._getEraserWorldRadius(), hovering: true };
          this.penHoverCursor = null;
          this.requestRender();
        } else if (this.toolMode === "draw" && hw.x >= 0 && hw.y >= 0) {
          this.penHoverCursor = { x: hw.x, y: hw.y, r: Math.max(1.8 / this.camera.zoom, this.size * 0.5) };
          if (this.eraserCursor?.hovering) this.eraserCursor = null;
          this.requestRender();
        } else if (this.eraserCursor?.hovering || this.penHoverCursor) {
          if (this.eraserCursor?.hovering) this.eraserCursor = null;
          this.penHoverCursor = null;
          this.requestRender();
        }
      } else if (this.eraserCursor?.hovering || this.penHoverCursor) {
        if (this.eraserCursor?.hovering) this.eraserCursor = null;
        this.penHoverCursor = null;
      }

      // Hover Air View 2s (SOLO si el usuario lo activa explícitamente en Hoja ▾; apagado por defecto para 0 aperturas fantasma)
      if (this.popupTriggerMode === "hover-2s" && this.hoverPopupEnabled && isHovering) {
        if (this._hoverCooldownOrigin) {
          if (Math.hypot(e.clientX - this._hoverCooldownOrigin.x, e.clientY - this._hoverCooldownOrigin.y) >= 24) {
            this._hoverCooldownOrigin = null;
          }
        }
        if (!this._hoverCooldownOrigin) {
          if (!this._hoverOrigin) {
            startHoverDwell(e.clientX, e.clientY);
          } else if (Math.hypot(e.clientX - this._hoverOrigin.x, e.clientY - this._hoverOrigin.y) > 10) {
            startHoverDwell(e.clientX, e.clientY);
          }
        }
      } else if (this._hoverOrigin) {
        cancelHoverDwell();
      }

      // Multi-touch pinch-zoom (expand / shrink) + simultaneous 2-finger pan anchored under fingertips!
      if (e.pointerType === "touch") {
        if (this._activeTouches.has(e.pointerId)) {
          this._activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now() });
        }
        if (nativeTouchPinch) return;
        if (this._activeTouches.size >= 2) {
          const pts = [...this._activeTouches.values()];
          applyPinchFromPair(pts[0], pts[1]);
          return;
        }
        if (this._inMultiTouchGesture) {
          return;
        }
      }

      // Pan drag (clamped to fixed left & top origin, infinite right & down)
      if (this._panStart && this._panStart.pointerId === e.pointerId) {
        this.camera.x = this._panStart.camX - (e.clientX - this._panStart.sx) / this.camera.zoom;
        this.camera.y = this._panStart.camY - (e.clientY - this._panStart.sy) / this.camera.zoom;
        this._clampCamera();
        this._staticDirty = true;
        this._emitState();
        this.requestRender();
        return;
      }

      // M09 Precision Ruler drag / rotate
      if (this._rulerPointerId === e.pointerId) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.ruler.updateInteraction(w.x, w.y);
        this.requestRender();
        return;
      }

      // M08 Study Tape drag
      if (this._tapeDown && this._tapeDown.pointerId === e.pointerId) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        if (!this._tapeDown.moved && Math.hypot(w.x - this._tapeDown.wx, w.y - this._tapeDown.wy) >= 8 / this.camera.zoom) {
          this._tapeDown.moved = true;
          this.studyTape.beginTape(this._tapeDown.wx, this._tapeDown.wy, Math.max(24, this.size * 5));
        }
        if (this._tapeDown.moved) {
          this.studyTape.updateTape(w.x, w.y);
          this.requestRender();
        }
        return;
      }

      if (activeDrawPointerId !== e.pointerId) return;

      // M08 Ephemeral Laser Pointer trail
      if (this.toolMode === "laser") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.laser.move(w.x, w.y);
        this.requestRender();
        return;
      }

      // Crop drag
      if (this.toolMode === "crop" && this.cropDragStart) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.cropRectWorld = {
          x: Math.min(this.cropDragStart.x, w.x),
          y: Math.min(this.cropDragStart.y, w.y),
          w: Math.abs(w.x - this.cropDragStart.x),
          h: Math.abs(w.y - this.cropDragStart.y),
        };
        this.requestRender();
        return;
      }

      // Lasso drag / move
      if (this.toolMode === "lasso") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        if (this.lassoDragging) {
          const dx = w.x - this.lassoDragging.lastX;
          const dy = w.y - this.lassoDragging.lastY;
          this.lassoDragging.lastX = w.x;
          this.lassoDragging.lastY = w.y;
          for (const s of this.strokes) {
            if (!this.selectedIds.has(s.id)) continue;
            for (const p of s.points) {
              p.x = Math.max(0, p.x + dx);
              p.y = Math.max(0, p.y + dy);
            }
            delete s._polyCache;
            delete s._splineCache;
            s.bounds = computeStrokeBounds(s);
          }
          this._staticDirty = true;
        } else if (this.lassoPoints) {
          this.lassoPoints.push({ x: w.x, y: w.y });
        }
        this.requestRender();
        return;
      }

      // Eraser drag
      if (barrelEraserActive || this.toolMode === "eraser-stroke" || this.toolMode === "eraser-area") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.eraseAtWorld(w.x, w.y);
        return;
      }

      // High-frequency coalesced events (120-240 Hz Samsung S-Pen & Windows Precision Touch!)
      const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
      const samples = events.length > 0 ? events : [e];
      const isPen = e.pointerType === "pen";

      for (const sample of samples) {
        let cx = sample.clientX;
        let cy = sample.clientY;
        const sampleTs = sample.timeStamp || performance.now();
        const rawPressure = isPen ? (sample.pressure || 0.5) : 0.55;
        let effPressure = rawPressure;
        const tiltX = isPen ? (sample.tiltX || 24) : 24;
        const tiltY = isPen ? (sample.tiltY || 20) : 20;

        if (this.spenEngine) {
          const tel = this.spenEngine.ingestPenSample({
            pointerId: e.pointerId,
            phase: "contact",
            x: cx,
            y: cy,
            pressure: rawPressure,
            tiltX,
            tiltY,
            source: isPen ? "real" : "simulated",
            now: sampleTs,
          });
          if (tel.liftOffFrozen) continue;
          cx = tel.x;
          cy = tel.y;
          effPressure = Math.max(0.02, tel.inkPressure);
          if (this.onTelemetry) {
            this.onTelemetry({ rawPressure, inkPressure: effPressure, level4096: tel.level4096 });
          }
        }

        const w = this.screenToWorld(cx, cy);
        this.appendPointAtWorld(w.x, w.y, { pressure: effPressure, tiltX, tiltY, timeStamp: sampleTs });
      }

      // Zero-latency Samsung 120Hz lookahead prediction (never committed to final vector stroke!)
      if (this.activeStroke && !this.activeStroke.shapeType && typeof e.getPredictedEvents === "function") {
        const preds = e.getPredictedEvents();
        if (preds && preds.length > 0) {
          this.predictedTail = preds.slice(0, 2).map((pe) => {
            const pw = this.screenToWorld(pe.clientX, pe.clientY);
            return { x: pw.x, y: pw.y, p: this.spenEngine ? Math.max(0.02, this.spenEngine.telemetry.inkPressure) : 0.5, tx: pe.tiltX || 24, ty: pe.tiltY || 20, t: pe.timeStamp || performance.now() };
          });
        } else {
          this.predictedTail = null;
        }
      }
    });

    const endPointer = (e) => {
      if (e.pointerType === "pen" && this.spenEngine?.palmGuard) {
        this.spenEngine.palmGuard.releasePen(e.pointerId, e.timeStamp || performance.now());
      }

      // Touch gesture release (pinch-zoom cleanup + 2-finger tap = undo, 3-finger tap = redo)
      if (e.pointerType === "touch") {
        this._activeTouches.delete(e.pointerId);
        if (this.spenEngine) this.spenEngine.releaseTouch(e.pointerId);
        if (this._activeTouches.size >= 2) {
          startPinchAnchor();
        } else {
          this._pinchStart = null;
        }
        if (this._activeTouches.size === 0) {
          if (this._tapGestureCandidate) {
            const dur = performance.now() - this._tapGestureCandidate.startTs;
            if (!this._tapGestureCandidate.moved && dur < 280) {
              if (this._tapGestureCandidate.count === 2) this.undo();
              else if (this._tapGestureCandidate.count >= 3) this.redo();
            }
          }
          this._tapGestureCandidate = null;
          this._pinchStart = null;
          this._inMultiTouchGesture = false;
        }
      }

      if (this._panStart && this._panStart.pointerId === e.pointerId) {
        this._panStart = null;
        evaluateUniversalTripleTap(e, null);
        return;
      }

      if (this._rulerPointerId === e.pointerId) {
        this.ruler.endInteraction();
        this._rulerPointerId = null;
        this.requestRender();
        return;
      }

      if (this._tapeDown && this._tapeDown.pointerId === e.pointerId) {
        const td = this._tapeDown;
        this._tapeDown = null;
        if (td.moved) {
          this.studyTape.finishTape();
        } else {
          const hit = this.studyTape.toggleAt(td.wx, td.wy);
          if (hit && this.onTapeToggled) this.onTapeToggled(hit);
        }
        this.requestRender();
        evaluateUniversalTripleTap(e, null);
        return;
      }

      if (activeDrawPointerId !== e.pointerId) {
        // Permite 3 toques incluso sobre el margen gris exterior!
        evaluateUniversalTripleTap(e, null);
        return;
      }
      activeDrawPointerId = null;

      if (this.toolMode === "laser") {
        this.laser.end();
        this.requestRender();
        evaluateUniversalTripleTap(e, null);
        return;
      }

      if (this.toolMode === "crop" && this.cropRectWorld) {
        const rect = { ...this.cropRectWorld };
        this.cropDragStart = null;
        this.cropRectWorld = null;
        const isRealCrop = rect.w > 12 && rect.h > 12;
        if (isRealCrop) {
          this.toolMode = "draw";
          this._emitState();
          this.requestRender();
          if (this.onCropFinished) this.onCropFinished(rect);
        } else {
          this.requestRender();
          evaluateUniversalTripleTap(e, null);
        }
        return;
      }

      if (this.toolMode === "lasso") {
        if (this.lassoPoints && this.lassoPoints.length > 3) {
          this._selectStrokesInsidePolygon(this.lassoPoints);
        }
        this.lassoPoints = null;
        this.lassoDragging = null;
        this._emitState();
        this.requestRender();
        evaluateUniversalTripleTap(e, null);
        return;
      }

      if (barrelEraserActive || this.toolMode === "eraser-stroke" || this.toolMode === "eraser-area") {
        barrelEraserActive = false;
        this.eraserCursor = null;
        this._lastErasePos = null;
        this._erasingPushedUndo = false;
        this.requestRender();
        evaluateUniversalTripleTap(e, null);
        return;
      }

      if (this.spenEngine && e.pointerType === "pen") {
        this.spenEngine.ingestPenSample({ pointerId: e.pointerId, phase: "up", x: e.clientX, y: e.clientY, pressure: 0, now: e.timeStamp || performance.now() });
      }
      const finished = this.finishActiveStroke();
      evaluateUniversalTripleTap(e, finished ? finished.id : null);
    };

    window.addEventListener("pointerup", endPointer);
    window.addEventListener("pointercancel", endPointer);
    window.addEventListener("blur", () => {
      cancelHoverDwell();
      nativeTouchPinch = false;
      this._inMultiTouchGesture = false;
      this._pinchStart = null;
      this._tapGestureCandidate = null;
      this._activeTouches.clear();
      this._panStart = null;
      activeDrawPointerId = null;
      resetUniversalTap();
    });
  }

  _isInsideSelectionBounds(wx, wy) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of this.strokes) {
      if (!this.selectedIds.has(s.id)) continue;
      const b = s.bounds || computeStrokeBounds(s);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    return wx >= minX - 12 && wx <= maxX + 12 && wy >= minY - 12 && wy <= maxY + 12;
  }

  _selectStrokesInsidePolygon(poly) {
    this.selectedIds.clear();
    for (const s of this.strokes) {
      const b = s.bounds || computeStrokeBounds(s);
      const cx = (b.minX + b.maxX) * 0.5;
      const cy = (b.minY + b.maxY) * 0.5;
      if (pointInPolygon(cx, cy, poly)) {
        this.selectedIds.add(s.id);
      }
    }
    this._staticDirty = true;
  }

  requestRender() {
    if (this._rafScheduled) return;
    this._rafScheduled = true;
    requestAnimationFrame(() => {
      this._rafScheduled = false;
      this.render();
    });
  }

  _getSheetOriginScreen() {
    const zoom = this.camera.zoom;
    return {
      sx0: (0 - this.camera.x) * zoom + this.viewW * 0.5,
      sy0: (0 - this.camera.y) * zoom + this.viewH * 0.5,
    };
  }

  _drawSheetBoundaryFrame(ctx, paper, sx0, sy0, w, h) {
    const leftVis = sx0 >= -2 && sx0 <= w + 2;
    const topVis = sy0 >= -2 && sy0 <= h + 2;
    if (!leftVis && !topVis) return;

    const r = 10;
    const borderCol = paper.dark ? "rgba(45, 212, 191, 0.45)" : "rgba(15, 118, 110, 0.38)";
    const accentCol = paper.dark ? "#2dd4bf" : "#0f766e";
    const labelCol = paper.dark ? "rgba(148, 163, 184, 0.78)" : "rgba(71, 85, 105, 0.78)";

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Borde continuo izquierda y superior de la hoja
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (leftVis && topVis) {
      ctx.moveTo(sx0 + 0.5, h);
      ctx.lineTo(sx0 + 0.5, sy0 + r);
      ctx.quadraticCurveTo(sx0 + 0.5, sy0 + 0.5, sx0 + r, sy0 + 0.5);
      ctx.lineTo(w, sy0 + 0.5);
    } else if (leftVis) {
      ctx.moveTo(sx0 + 0.5, Math.max(0, sy0));
      ctx.lineTo(sx0 + 0.5, h);
    } else if (topVis) {
      ctx.moveTo(Math.max(0, sx0), sy0 + 0.5);
      ctx.lineTo(w, sy0 + 0.5);
    }
    ctx.stroke();

    // Escuadra acentuada justo en la esquina de inicio (0,0)
    if (leftVis && topVis && sx0 > -20 && sy0 > -20) {
      ctx.strokeStyle = accentCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(sx0 + 0.5, sy0 + 26);
      ctx.lineTo(sx0 + 0.5, sy0 + r);
      ctx.quadraticCurveTo(sx0 + 0.5, sy0 + 0.5, sx0 + r, sy0 + 0.5);
      ctx.lineTo(sx0 + 26, sy0 + 0.5);
      ctx.stroke();
    }

    // Etiquetas sutiles en el margen externo (nunca invaden la hoja blanca)
    ctx.font = "600 10.5px 'Inter', system-ui, -apple-system, sans-serif";
    ctx.fillStyle = labelCol;
    if (topVis && sy0 >= 18) {
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      if (leftVis) {
        ctx.fillStyle = accentCol;
        ctx.fillText("Inicio", Math.max(10, sx0 + 2), sy0 - 7);
      } else {
        ctx.fillText("↑ Límite superior", 14, sy0 - 7);
      }
      ctx.fillStyle = labelCol;
      ctx.textAlign = "right";
      ctx.fillText("→ ∞", w - 14, sy0 - 7);
    }
    if (leftVis && sx0 >= 22) {
      ctx.fillStyle = labelCol;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const midX = sx0 * 0.5;
      const anchorY = Math.min(h - 46, Math.max(sy0 + 44, 118));
      ctx.font = "700 12px 'Inter', system-ui, sans-serif";
      ctx.fillText("↓", midX, anchorY);
      ctx.font = "600 13px 'Inter', system-ui, sans-serif";
      ctx.fillText("∞", midX, anchorY + 15);
    }
    ctx.restore();
  }

  _rebuildStaticLayer() {
    const sctx = this._staticCtx;
    const w = this.viewW;
    const h = this.viewH;
    const zoom = this.camera.zoom;

    sctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Fondo de escritorio exterior (fuera del límite izquierdo x < 0 o superior y < 0)
    const paper = PAPER_BACKGROUNDS.find((p) => p.id === this.paperId) || PAPER_BACKGROUNDS[0];
    sctx.fillStyle = paper.dark ? "#090c12" : "#ebeff5";
    sctx.fillRect(0, 0, w, h);

    // Compute visible world rectangle for spatial culling
    const halfW = (w * 0.5) / zoom;
    const halfH = (h * 0.5) / zoom;
    const viewMinX = this.camera.x - halfW;
    const viewMaxX = this.camera.x + halfW;
    const viewMinY = this.camera.y - halfH;
    const viewMaxY = this.camera.y + halfH;

    const { sx0, sy0 } = this._getSheetOriginScreen();
    const r = 10;

    // 2. Superficie de la hoja (solo x >= 0, y >= 0, infinita a derecha y abajo)
    if (sx0 < w && sy0 < h) {
      sctx.save();
      sctx.beginPath();
      const leftEdge = sx0;
      const topEdge = sy0;
      if (leftEdge > -20 && topEdge > -20) {
        sctx.moveTo(leftEdge, h + 24);
        sctx.lineTo(leftEdge, topEdge + r);
        sctx.quadraticCurveTo(leftEdge, topEdge, leftEdge + r, topEdge);
        sctx.lineTo(w + 24, topEdge);
        sctx.lineTo(w + 24, h + 24);
        sctx.closePath();
      } else {
        const rx = Math.max(0, leftEdge);
        const ry = Math.max(0, topEdge);
        sctx.rect(rx, ry, w - rx + 24, h - ry + 24);
      }

      // Sombra suave para distinguir claramente el borde de la hoja sobre el escritorio
      sctx.save();
      sctx.shadowColor = paper.dark ? "rgba(0, 0, 0, 0.45)" : "rgba(15, 23, 42, 0.09)";
      sctx.shadowBlur = 16;
      sctx.shadowOffsetX = -2;
      sctx.shadowOffsetY = -2;
      sctx.fillStyle = paper.bg;
      sctx.fill();
      sctx.restore();

      // Recorte estricto: plantilla y trazos viven solo dentro de la hoja (x >= 0, y >= 0)
      sctx.clip();

      sctx.save();
      sctx.translate(w * 0.5, h * 0.5);
      sctx.scale(zoom, zoom);
      sctx.translate(-this.camera.x, -this.camera.y);

      const sheetMinX = Math.max(0, viewMinX);
      const sheetMinY = Math.max(0, viewMinY);
      this._drawInfinitePaperPattern(sctx, paper, sheetMinX, viewMaxX, sheetMinY, viewMaxY, zoom);

      // 3. Render only visible committed vector strokes (using cached Path2D geometry!)
      let drawn = 0;
      for (let i = 0; i < this.strokes.length; i++) {
        const s = this.strokes[i];
        const b = s.bounds || (s.bounds = computeStrokeBounds(s));
        if (b.maxX < viewMinX || b.minX > viewMaxX || b.maxY < viewMinY || b.minY > viewMaxY) {
          continue;
        }
        renderVectorStroke(sctx, s, { selected: this.selectedIds.has(s.id), isLive: false });
        drawn++;
      }
      this.visibleStrokeCount = drawn;
      sctx.restore();
      sctx.restore();
    }

    // 4. Borde nítido izquierdo/superior + guías de orientación (Inicio, → ∞, ↓ ∞)
    this._drawSheetBoundaryFrame(sctx, paper, sx0, sy0, w, h);

    this._staticDirty = false;
  }

  _appendStrokeToStaticLayer(stroke) {
    if (
      this._staticDirty ||
      this._staticCanvas.width !== this.canvas.width ||
      this._staticCanvas.height !== this.canvas.height
    ) {
      this._staticDirty = true;
      return;
    }
    const sctx = this._staticCtx;
    const w = this.viewW;
    const h = this.viewH;
    const zoom = this.camera.zoom;
    const { sx0, sy0 } = this._getSheetOriginScreen();

    sctx.save();
    sctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    sctx.beginPath();
    const rx = Math.max(0, sx0);
    const ry = Math.max(0, sy0);
    sctx.rect(rx, ry, Math.max(0, w - rx), Math.max(0, h - ry));
    sctx.clip();
    sctx.translate(w * 0.5, h * 0.5);
    sctx.scale(zoom, zoom);
    sctx.translate(-this.camera.x, -this.camera.y);
    renderVectorStroke(sctx, stroke, { selected: this.selectedIds.has(stroke.id), isLive: false });
    sctx.restore();
    this.visibleStrokeCount++;
  }

  render() {
    const t0 = performance.now();
    const dt = t0 - this._lastFrameTs;
    // Measure real active frame rate (ignore idle pauses between strokes > 200 ms)
    if (dt > 1 && dt < 200) {
      this.fps = Math.round(this.fps * 0.82 + Math.min(120, 1000 / dt) * 0.18);
    }
    this._lastFrameTs = t0;

    if (this._staticDirty) {
      this._rebuildStaticLayer();
    }

    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;
    const zoom = this.camera.zoom;

    // 1. Ultra-fast GPU blit of cached static paper + committed strokes (<0.2 ms!)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this._staticCanvas, 0, 0);

    // 2. Enter DPR + World Coordinate Space ONLY for live active stroke & transient overlays
    const { sx0, sy0 } = this._getSheetOriginScreen();
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.beginPath();
    const rx = Math.max(0, sx0);
    const ry = Math.max(0, sy0);
    ctx.rect(rx, ry, Math.max(0, w - rx), Math.max(0, h - ry));
    ctx.clip();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    // 3. Render live active stroke (+ zero-latency predicted lookahead tip on 120Hz S-Pen!)
    if (this.activeStroke) {
      if (this.predictedTail && this.predictedTail.length > 0 && !this.activeStroke.shapeType) {
        renderVectorStroke(
          ctx,
          { ...this.activeStroke, points: [...this.activeStroke.points, ...this.predictedTail] },
          { isLive: true }
        );
      } else {
        renderVectorStroke(ctx, this.activeStroke, { isLive: true });
      }
    }

    // 3b. M08 Study Tape (Active Recall masking strips)
    this.studyTape.render(ctx, zoom);

    // 3c. M09 Magnetic Precision Ruler
    this.ruler.render(ctx, zoom);

    // 3d. M08 Ephemeral Laser Pointer (fades smoothly over 1.4s)
    const laserAlive = this.laser.render(ctx, zoom, t0);

    // 4. Render lasso path
    if (this.lassoPoints && this.lassoPoints.length > 1) {
      ctx.save();
      ctx.strokeStyle = "#0f766e";
      ctx.fillStyle = "rgba(15, 118, 110, 0.08)";
      ctx.lineWidth = 1.6 / zoom;
      ctx.setLineDash([6 / zoom, 4 / zoom]);
      ctx.beginPath();
      ctx.moveTo(this.lassoPoints[0].x, this.lassoPoints[0].y);
      for (let i = 1; i < this.lassoPoints.length; i++) ctx.lineTo(this.lassoPoints[i].x, this.lassoPoints[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 5. Render crop selection box
    if (this.cropRectWorld && (this.cropRectWorld.w > 2 || this.cropRectWorld.h > 2)) {
      const r = this.cropRectWorld;
      ctx.save();
      ctx.fillStyle = "rgba(15, 118, 110, 0.12)";
      ctx.strokeStyle = "#0f766e";
      ctx.lineWidth = 2 / zoom;
      ctx.setLineDash([7 / zoom, 4 / zoom]);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
      ctx.restore();
    }

    // 6. Eraser cursor ring (en vivo con Air View y al borrar; punteado en Precisión, ámbar en Solo Destacador)
    if (this.eraserCursor) {
      ctx.save();
      const isHlOnly = this.eraseHighlighterOnly;
      const isArea = this.toolMode === "eraser-area";
      const isHover = Boolean(this.eraserCursor.hovering);
      ctx.strokeStyle = isHlOnly ? "#d97706" : "#e11d48";
      ctx.fillStyle = isHlOnly
        ? (isHover ? "rgba(250, 204, 21, 0.12)" : "rgba(250, 204, 21, 0.24)")
        : (isHover ? "rgba(225, 29, 72, 0.06)" : "rgba(225, 29, 72, 0.14)");
      ctx.lineWidth = (isHover ? 1.25 : 1.7) / zoom;
      if (isArea) ctx.setLineDash([4 / zoom, 3 / zoom]);
      ctx.beginPath();
      ctx.arc(this.eraserCursor.x, this.eraserCursor.y, this.eraserCursor.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 7. Pen Air View micro-dot preview (ubica con precisión quirúrgica dónde cae la punta 0.4-0.6 px)
    if (this.penHoverCursor && !this.activeStroke) {
      ctx.save();
      ctx.strokeStyle = this.color;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.1 / zoom;
      ctx.beginPath();
      ctx.arc(this.penHoverCursor.x, this.penHoverCursor.y, this.penHoverCursor.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
    this.lastRenderMs = Number((performance.now() - t0).toFixed(2));

    if (laserAlive) {
      this.requestRender();
    }
  }

  _getPaperPattern(ctx, paper, zoom) {
    if (typeof DOMMatrix === "undefined") return null;
    const zoomBucket = zoom < 0.45 ? 0 : zoom < 0.75 ? 1 : zoom < 1.5 ? 2 : zoom < 3.0 ? 3 : 4;
    const baseStep = clamp(this.paperSpacing || 28, 16, 72);
    const opScale = clamp(this.paperOpacity || 1.0, 0.3, 2.2);
    const key = `${paper.id}_${zoomBucket}_${baseStep}_${Math.round(opScale * 100)}`;
    if (this._paperPatternCache.has(key)) return this._paperPatternCache.get(key);

    const repZoom = [0.35, 0.6, 1.0, 2.2, 4.0][zoomBucket];
    const step = zoomBucket === 0 ? baseStep * 4 : zoomBucket === 1 ? baseStep * 2 : baseStep;
    const tileScale = zoomBucket >= 3 ? 4 : 2;

    const tile = document.createElement("canvas");
    const tctx = tile.getContext("2d");
    let tx = 0;
    let ty = 0;

    // Scale base rgba alpha cleanly according to user's paperOpacity preference
    const scaledLineColor = paper.line.replace(/rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)/, (_, r, g, b, a) => {
      const nextA = clamp(parseFloat(a) * opScale, 0.04, 0.72).toFixed(3);
      return `rgba(${r},${g},${b},${nextA})`;
    });

    if (paper.id === "dotted") {
      tile.width = step * tileScale;
      tile.height = step * tileScale;
      const r = Math.max(0.85 / repZoom, 0.85) * tileScale;
      tctx.fillStyle = scaledLineColor;
      tctx.beginPath();
      tctx.arc(tile.width * 0.5, tile.height * 0.5, r, 0, Math.PI * 2);
      tctx.fill();
      tx = -step * 0.5;
      ty = -step * 0.5;
    } else if (paper.id === "lined" || paper.id === "dark-board") {
      const lineStep = Math.round(step * 1.15);
      tile.width = 16 * tileScale;
      tile.height = lineStep * tileScale;
      tctx.strokeStyle = scaledLineColor;
      tctx.lineWidth = Math.max(0.65, (1 / repZoom) * tileScale);
      const y = tile.height * 0.5;
      tctx.beginPath();
      tctx.moveTo(0, y);
      tctx.lineTo(tile.width, y);
      tctx.stroke();
      ty = -lineStep * 0.5;
    } else if (paper.id === "grid") {
      tile.width = step * tileScale;
      tile.height = step * tileScale;
      tctx.strokeStyle = scaledLineColor;
      tctx.lineWidth = Math.max(0.65, (1 / repZoom) * tileScale);
      tctx.beginPath();
      tctx.moveTo(0.5, 0);
      tctx.lineTo(0.5, tile.height);
      tctx.moveTo(0, 0.5);
      tctx.lineTo(tile.width, 0.5);
      tctx.stroke();
    } else if (paper.id === "ecg") {
      const big = Math.max(25, Math.round(baseStep * 1.45));
      tile.width = big * tileScale;
      tile.height = big * tileScale;
      const minorA = clamp(0.1 * opScale, 0.03, 0.4).toFixed(3);
      const majorA = clamp(0.25 * opScale, 0.08, 0.65).toFixed(3);
      if (repZoom >= 0.6) {
        tctx.strokeStyle = `rgba(220, 38, 38, ${minorA})`;
        tctx.lineWidth = Math.max(0.5, (0.7 / repZoom) * tileScale);
        tctx.beginPath();
        const sub = big / 5;
        for (let k = sub; k < big - 0.5; k += sub) {
          const p = k * tileScale;
          tctx.moveTo(p, 0);
          tctx.lineTo(p, tile.height);
          tctx.moveTo(0, p);
          tctx.lineTo(tile.width, p);
        }
        tctx.stroke();
      }
      tctx.strokeStyle = `rgba(220, 38, 38, ${majorA})`;
      tctx.lineWidth = Math.max(0.7, (1.1 / repZoom) * tileScale);
      tctx.beginPath();
      tctx.moveTo(0.5, 0);
      tctx.lineTo(0.5, tile.height);
      tctx.moveTo(0, 0.5);
      tctx.lineTo(tile.width, 0.5);
      tctx.stroke();
    } else {
      return null;
    }

    const pattern = ctx.createPattern(tile, "repeat");
    if (pattern && typeof pattern.setTransform === "function") {
      pattern.setTransform(new DOMMatrix().translate(tx, ty).scale(1 / tileScale));
      this._paperPatternCache.set(key, pattern);
      return pattern;
    }
    return null;
  }

  _drawInfinitePaperPattern(ctx, paper, minX, maxX, minY, maxY, zoom) {
    if (paper.id !== "paper-blank" && paper.id !== "paper-warm") {
      // 1 single GPU fillRect call using a cached 2×/4× retina repeating CanvasPattern!
      const pattern = this._getPaperPattern(ctx, paper, zoom);
      if (pattern) {
        ctx.save();
        ctx.fillStyle = pattern;
        ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
        ctx.restore();
      }
    }

    // Margen vertical opcional de cuaderno (guía sutil a x = 76 que baja hasta el infinito)
    if (this.showMarginLine && minX <= 78 && maxX >= 74) {
      ctx.save();
      ctx.strokeStyle = paper.dark ? "rgba(248, 113, 113, 0.28)" : "rgba(225, 29, 72, 0.22)";
      ctx.lineWidth = Math.max(0.8, 1.15 / zoom);
      ctx.beginPath();
      ctx.moveTo(76, Math.max(0, minY));
      ctx.lineTo(76, maxY);
      ctx.stroke();
      ctx.restore();
    }
  }

  _emitState() {
    if (!this.onStateChange) return;
    this.onStateChange({
      zoom: this.camera.zoom,
      zoomLocked: this.zoomLocked,
      cameraX: Math.round(this.camera.x),
      cameraY: Math.round(this.camera.y),
      strokeCount: this.strokes.length,
      visibleStrokeCount: this.visibleStrokeCount,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      selectedCount: this.selectedIds.size,
      toolMode: this.toolMode,
      penId: this.penId,
      color: this.color,
      size: this.size,
      eraserSize: this.eraserSize,
      eraseHighlighterOnly: this.eraseHighlighterOnly,
      paperId: this.paperId,
      paperSpacing: this.paperSpacing,
      paperOpacity: this.paperOpacity,
      showMarginLine: this.showMarginLine,
    });
  }
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 0.00001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
