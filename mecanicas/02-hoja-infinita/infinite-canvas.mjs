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
} from "../03-motor-lapices/pen-engine.mjs";
import { isStylusBarrelPressed } from "../01-spen-fisica/spen-physics-engine.mjs";
import { detectScribbleToErase } from "../07-gestos-tinta-nebo/ink-gestures.mjs";
import { StudyTapeManager, LaserPointerManager } from "../08-cinta-estudio-y-laser/study-tools.mjs";
import { PrecisionRuler } from "../09-regla-y-precision-concepts/precision-ruler.mjs";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export const PAPER_BACKGROUNDS = [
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
    { spenEngine, onStrokeAdded, onStateChange, onQuickPopupRequest, onTelemetry, onScribbleErased, onTapeToggled } = {}
  ) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext("2d", { alpha: false, desynchronized: true });
    this.spenEngine = spenEngine;
    this.onStrokeAdded = onStrokeAdded || null;
    this.onStateChange = onStateChange || null;
    this.onQuickPopupRequest = onQuickPopupRequest || null;
    this.onTelemetry = onTelemetry || null;
    this.onScribbleErased = onScribbleErased || null;
    this.onTapeToggled = onTapeToggled || null;

    // Camera (world -> screen: sx = (wx - cam.x) * zoom + vw/2)
    this.camera = { x: 0, y: 0, zoom: 1.0 };
    this.minZoom = 0.18;
    this.maxZoom = 8.0;

    // Paper & Document State
    this.paperId = "dotted";
    this.strokes = [];
    this.undoStack = [];
    this.redoStack = [];
    this.selectedIds = new Set();

    // Active Tool State
    this.toolMode = "draw"; // "draw" | "eraser-stroke" | "eraser-area" | "shape" | "lasso" | "pan" | "crop" | "tape" | "laser"
    this.shapeType = "arrow"; // "line" | "arrow" | "rect" | "ellipse"
    this.penId = "fineliner";
    this.color = "#14181f";
    this.size = 1.65;
    this.customParams = {
      opacity: null,
      pressureInfluence: null,
      grain: null,
      smoothing: null,
      straightLock: false,
    };
    this.holdToSnap = true;
    this.scribbleToErase = true;
    this.penOnlyDraw = false; // When true: only pointerType==='pen' draws; touch always pans
    this.barrelAction = "popup"; // "popup" | "eraser" | "pan"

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
    this.visibleStrokeCount = 0;

    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.canvas);
    this.resize();
    this._bindPointerEvents();
    this.requestRender();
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
    this.requestRender();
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

  setPenConfig({ penId, color, size, toolMode, shapeType, customParams } = {}) {
    if (penId) {
      this.penId = penId;
      const prof = getPenProfile(penId);
      if (size == null) this.size = prof.baseSize;
    }
    if (color) this.color = color;
    if (typeof size === "number") this.size = clamp(size, 0.4, 48);
    if (toolMode) this.toolMode = toolMode;
    if (shapeType) this.shapeType = shapeType;
    if (customParams) this.customParams = { ...this.customParams, ...customParams };
    this._emitState();
    this.requestRender();
  }

  setPaper(paperId) {
    if (PAPER_BACKGROUNDS.some((p) => p.id === paperId)) {
      this.paperId = paperId;
      this._emitState();
      this.requestRender();
    }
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
    this._emitState();
    this.requestRender();
  }

  resetView() {
    this.camera = { x: 0, y: 0, zoom: 1.0 };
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
    this._emitState();
    this.requestRender();
  }

  pushUndoSnapshot() {
    this.undoStack.push(this.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) })));
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    this.redoStack.push(this.strokes);
    this.strokes = this.undoStack.pop();
    this.selectedIds.clear();
    this._emitState();
    this.requestRender();
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    this.undoStack.push(this.strokes);
    this.strokes = this.redoStack.pop();
    this.selectedIds.clear();
    this._emitState();
    this.requestRender();
    return true;
  }

  clearAll() {
    if (this.strokes.length === 0) return;
    this.pushUndoSnapshot();
    this.strokes = [];
    this.selectedIds.clear();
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
    this._emitState();
    this.requestRender();
  }

  deleteSelection() {
    if (this.selectedIds.size === 0) return;
    this.pushUndoSnapshot();
    this.strokes = this.strokes.filter((s) => !this.selectedIds.has(s.id));
    this.selectedIds.clear();
    this._emitState();
    this.requestRender();
  }

  /**
   * Programmatic stroke API used by the Simulated S-Pen Engine (Mecánica 06)
   * so simulated strokes flow through the EXACT same physics & vector pipeline as hardware S-Pen!
   */
  beginStrokeAtWorld(wx, wy, { pressure = 0.55, tiltX = 28, tiltY = 24, toolOverride = null, shapeOverride = null } = {}) {
    const mode = toolOverride || this.toolMode;
    const prof = getPenProfile(this.penId);
    if (this.ruler.active && mode === "draw") {
      const snap = this.ruler.tryLockEdge(wx, wy, this.camera.zoom);
      wx = snap.x;
      wy = snap.y;
    } else {
      this.ruler.releaseEdgeLock();
    }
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
      velocityThinning: prof.velocityThinning,
      tiltSpread: prof.tiltSpread,
      grain: this.customParams.grain ?? prof.grain,
      taperStart: prof.taperStart,
      taperEnd: prof.taperEnd,
      smoothing: this.customParams.smoothing ?? prof.smoothing,
      nibAngleDeg: prof.nibAngleDeg,
      nibRatio: prof.nibRatio,
      straightLock: prof.family === "highlighter" && Boolean(this.customParams.straightLock),
      shapeType: mode === "shape" ? (shapeOverride || this.shapeType) : null,
      semanticRole: getSemanticRoleForColor(this.color),
      createdAt: Date.now(),
      points: [{ x: wx, y: wy, p: pressure, tx: tiltX, ty: tiltY, t: performance.now() }],
    };
    this.activeStroke = stroke;
    this.predictedTail = null;
    this._snappedCurrent = false;
    this._lastMoveAnchor = { x: wx, y: wy, t: performance.now() };
    this.requestRender();
    return stroke;
  }

  appendPointAtWorld(wx, wy, { pressure = 0.55, tiltX = 28, tiltY = 24 } = {}) {
    if (!this.activeStroke) return;
    if (this.ruler.active && this.ruler.lockedEdge !== 0 && !this.activeStroke.shapeType) {
      const snap = this.ruler.projectLockedPoint(wx, wy);
      wx = snap.x;
      wy = snap.y;
    }
    const pts = this.activeStroke.points;
    const last = pts[pts.length - 1];
    const dist = Math.hypot(wx - last.x, wy - last.y);
    // Adaptive minimum spacing in world units so fast strokes stay dense & slow strokes avoid pileups
    const minDist = Math.max(0.35, 0.9 / this.camera.zoom);
    if (dist < minDist) return;

    const now = performance.now();
    if (this.activeStroke.shapeType) {
      if (pts.length === 1) pts.push({ x: wx, y: wy, p: pressure, tx: tiltX, ty: tiltY, t: now });
      else pts[1] = { x: wx, y: wy, p: pressure, tx: tiltX, ty: tiltY, t: now };
    } else {
      pts.push({ x: wx, y: wy, p: pressure, tx: tiltX, ty: tiltY, t: now });
      if (this.ruler.lockedEdge === 0) this._scheduleHoldToSnap(wx, wy);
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

    // M07 · Scribble-to-Erase (evaluated on raw stroke before smoothing for crisp corner detection!)
    if (this.scribbleToErase && !wasRulerLocked && !stroke.shapeType && stroke.family !== "highlighter") {
      const sc = detectScribbleToErase(stroke, this.strokes);
      if (sc.isScribble && sc.targetIds.length > 0) {
        this.pushUndoSnapshot();
        const idSet = new Set(sc.targetIds);
        this.strokes = this.strokes.filter((s) => !idSet.has(s.id));
        this.selectedIds.clear();
        if (this.onScribbleErased) this.onScribbleErased(sc);
        this._emitState();
        this.requestRender();
        return null;
      }
    }

    if (!wasRulerLocked && !stroke.shapeType && stroke.points.length >= 3 && (stroke.smoothing ?? 0) > 0.05) {
      stroke.points = smoothWorldPoints(stroke.points, stroke.smoothing);
    }
    stroke.bounds = computeStrokeBounds(stroke);

    this.pushUndoSnapshot();
    this.strokes.push(stroke);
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

  eraseAtWorld(wx, wy) {
    const radius = (this.toolMode === "eraser-area" ? Math.max(10, this.size * 2.2) : Math.max(8, 12 / this.camera.zoom));
    this.eraserCursor = { x: wx, y: wy, r: radius };
    let changed = false;

    if (this.toolMode === "eraser-stroke") {
      const remaining = [];
      for (const s of this.strokes) {
        if (this._pointHitsStroke(wx, wy, s, radius)) {
          changed = true;
        } else {
          remaining.push(s);
        }
      }
      if (changed) {
        if (!this._erasingPushedUndo) {
          this.pushUndoSnapshot();
          this._erasingPushedUndo = true;
        }
        this.strokes = remaining;
        this._emitState();
      }
    } else {
      // Partial area eraser: splits strokes around erased points so you can trim part of a letter!
      const nextStrokes = [];
      for (const s of this.strokes) {
        if (s.shapeType) {
          if (this._pointHitsStroke(wx, wy, s, radius)) {
            changed = true;
          } else {
            nextStrokes.push(s);
          }
          continue;
        }
        let segments = [[]];
        let hitAny = false;
        for (const p of s.points) {
          if (Math.hypot(p.x - wx, p.y - wy) <= radius) {
            hitAny = true;
            if (segments[segments.length - 1].length > 0) segments.push([]);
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
      const nextZoom = clamp(this._pinchStart.zoom * scale, this.minZoom, this.maxZoom);
      const rect = this.canvas.getBoundingClientRect();
      const sx = midX - rect.left;
      const sy = midY - rect.top;
      this.camera.zoom = nextZoom;
      this.camera.x = this._pinchStart.worldX - (sx - this.viewW * 0.5) / nextZoom;
      this.camera.y = this._pinchStart.worldY - (sy - this.viewH * 0.5) / nextZoom;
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
        }
      }
      activeDrawPointerId = null;
      this._panStart = null;
      this._tapeDown = null;
      this._rulerPointerId = null;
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
        if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
          const sens = e.ctrlKey ? 0.0085 : 0.0016;
          const factor = Math.exp(-e.deltaY * sens);
          this.setZoom(this.camera.zoom * factor, e.clientX, e.clientY);
        }
      },
      { passive: false }
    );

    this.canvas.addEventListener("pointerdown", (e) => {
      // 1. Multi-touch pinch-zoom & Palm rejection on touch events
      if (e.pointerType === "touch") {
        if (this.spenEngine) {
          const palm = this.spenEngine.checkPalmRejection(e);
          if (palm.reject) {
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
        if (this.penOnlyDraw) {
          this._panStart = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, camX: this.camera.x, camY: this.camera.y };
          return;
        }
      }

      // 2. S-Pen barrel button handling
      const isPen = e.pointerType === "pen";
      const barrel = isPen ? isStylusBarrelPressed(e, e.button) : (e.button === 2);
      if (barrel) {
        if (this.barrelAction === "popup") {
          if (this.onQuickPopupRequest) this.onQuickPopupRequest(e.clientX, e.clientY, "barrel-button");
          return;
        }
        if (this.barrelAction === "pan") {
          this._panStart = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, camX: this.camera.x, camY: this.camera.y };
          try { this.canvas.setPointerCapture(e.pointerId); } catch {}
          return;
        }
        if (this.barrelAction === "eraser") {
          barrelEraserActive = true;
        }
      }

      // Middle mouse or Pan mode -> Pan
      if (e.button === 1 || this.toolMode === "pan") {
        this._panStart = { pointerId: e.pointerId, sx: e.clientX, sy: e.clientY, camX: this.camera.x, camY: this.camera.y };
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        return;
      }

      // 2b. M09 Precision Ruler move / rotate handle
      if (this.ruler.active) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        const rHit = this.ruler.hitTestHandle(w.x, w.y);
        if (rHit) {
          this.ruler.beginInteraction(rHit, w.x, w.y);
          this._rulerPointerId = e.pointerId;
          try { this.canvas.setPointerCapture(e.pointerId); } catch {}
          this.requestRender();
          return;
        }
      }

      // 2c. M08 Study Tape (Active Recall) — tap existing tape to toggle, drag to place new tape
      if (this.toolMode === "tape") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this._tapeDown = { pointerId: e.pointerId, wx: w.x, wy: w.y, moved: false };
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        return;
      }

      // 2d. M08 Ephemeral Laser Pointer (fades automatically in 1.4 s)
      if (this.toolMode === "laser") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.laser.begin(w.x, w.y);
        activeDrawPointerId = e.pointerId;
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        this.requestRender();
        return;
      }

      // 3. Crop tool on infinite canvas
      if (this.toolMode === "crop") {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.cropDragStart = { x: w.x, y: w.y };
        this.cropRectWorld = { x: w.x, y: w.y, w: 0, h: 0 };
        activeDrawPointerId = e.pointerId;
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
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
          this.selectedIds.clear();
          this.lassoPoints = [{ x: w.x, y: w.y }];
        }
        activeDrawPointerId = e.pointerId;
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        this.requestRender();
        return;
      }

      // 5. Eraser
      if (barrelEraserActive || this.toolMode === "eraser-stroke" || this.toolMode === "eraser-area") {
        activeDrawPointerId = e.pointerId;
        this._erasingPushedUndo = false;
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.eraseAtWorld(w.x, w.y);
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
        return;
      }

      // 6. Standard Drawing / Shape with OneEuroFilter2D & 4096-Level Samsung Pressure
      activeDrawPointerId = e.pointerId;
      if (e.pointerType !== "touch") {
        try { this.canvas.setPointerCapture(e.pointerId); } catch {}
      }

      let cx = e.clientX;
      let cy = e.clientY;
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
        });
        cx = tel.x;
        cy = tel.y;
        effPressure = Math.max(0.02, tel.inkPressure);
        if (this.onTelemetry) {
          this.onTelemetry({ rawPressure, inkPressure: effPressure, level4096: tel.level4096 });
        }
      }

      const w = this.screenToWorld(cx, cy);
      this.beginStrokeAtWorld(w.x, w.y, { pressure: effPressure, tiltX, tiltY });
    });

    this.canvas.addEventListener("pointermove", (e) => {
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

      // Pan drag
      if (this._panStart && this._panStart.pointerId === e.pointerId) {
        this.camera.x = this._panStart.camX - (e.clientX - this._panStart.sx) / this.camera.zoom;
        this.camera.y = this._panStart.camY - (e.clientY - this._panStart.sy) / this.camera.zoom;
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
              p.x += dx;
              p.y += dy;
            }
            s.bounds = computeStrokeBounds(s);
          }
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

      // High-frequency coalesced events (120-240 Hz Samsung S-Pen!)
      const events = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
      const samples = events.length > 0 ? events : [e];
      const isPen = e.pointerType === "pen";

      for (const sample of samples) {
        let cx = sample.clientX;
        let cy = sample.clientY;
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
        this.appendPointAtWorld(w.x, w.y, { pressure: effPressure, tiltX, tiltY });
      }

      // Zero-latency Samsung 120Hz lookahead prediction (never committed to final vector stroke!)
      if (this.activeStroke && !this.activeStroke.shapeType && typeof e.getPredictedEvents === "function") {
        const preds = e.getPredictedEvents();
        if (preds && preds.length > 0) {
          this.predictedTail = preds.slice(0, 2).map((pe) => {
            const pw = this.screenToWorld(pe.clientX, pe.clientY);
            return { x: pw.x, y: pw.y, p: this.spenEngine ? Math.max(0.02, this.spenEngine.telemetry.inkPressure) : 0.5, tx: pe.tiltX || 24, ty: pe.tiltY || 20, t: performance.now() };
          });
        } else {
          this.predictedTail = null;
        }
      }
    });

    const endPointer = (e) => {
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
        return;
      }

      if (activeDrawPointerId !== e.pointerId) return;
      activeDrawPointerId = null;

      if (this.toolMode === "laser") {
        this.laser.end();
        this.requestRender();
        return;
      }

      if (this.toolMode === "crop" && this.cropRectWorld) {
        const rect = { ...this.cropRectWorld };
        this.cropDragStart = null;
        this.cropRectWorld = null;
        this.toolMode = "draw";
        this._emitState();
        this.requestRender();
        if (rect.w > 12 && rect.h > 12 && this.onCropFinished) {
          this.onCropFinished(rect);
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
        return;
      }

      if (barrelEraserActive || this.toolMode === "eraser-stroke" || this.toolMode === "eraser-area") {
        barrelEraserActive = false;
        this.eraserCursor = null;
        this._erasingPushedUndo = false;
        this.requestRender();
        return;
      }

      if (this.spenEngine && e.pointerType === "pen") {
        this.spenEngine.ingestPenSample({ pointerId: e.pointerId, phase: "up", x: e.clientX, y: e.clientY, pressure: 0 });
      }
      this.finishActiveStroke();
    };

    window.addEventListener("pointerup", endPointer);
    window.addEventListener("pointercancel", endPointer);
    window.addEventListener("blur", () => {
      nativeTouchPinch = false;
      this._inMultiTouchGesture = false;
      this._pinchStart = null;
      this._tapGestureCandidate = null;
      this._activeTouches.clear();
      this._panStart = null;
      activeDrawPointerId = null;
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
  }

  requestRender() {
    if (this._rafScheduled) return;
    this._rafScheduled = true;
    requestAnimationFrame(() => {
      this._rafScheduled = false;
      this.render();
    });
  }

  render() {
    const now = performance.now();
    const dt = now - this._lastFrameTs;
    if (dt > 0) this.fps = Math.round(this.fps * 0.85 + Math.min(120, 1000 / dt) * 0.15);
    this._lastFrameTs = now;

    const ctx = this.ctx;
    const w = this.viewW;
    const h = this.viewH;
    const zoom = this.camera.zoom;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Infinite world-locked paper background
    const paper = PAPER_BACKGROUNDS.find((p) => p.id === this.paperId) || PAPER_BACKGROUNDS[1];
    ctx.fillStyle = paper.bg;
    ctx.fillRect(0, 0, w, h);

    // Compute visible world rectangle for spatial culling
    const halfW = (w * 0.5) / zoom;
    const halfH = (h * 0.5) / zoom;
    const viewMinX = this.camera.x - halfW;
    const viewMaxX = this.camera.x + halfW;
    const viewMinY = this.camera.y - halfH;
    const viewMaxY = this.camera.y + halfH;

    // Enter World Coordinate Space
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.camera.x, -this.camera.y);

    this._drawInfinitePaperPattern(ctx, paper, viewMinX, viewMaxX, viewMinY, viewMaxY, zoom);

    // 2. Render only visible vector strokes (spatial culling!)
    let drawn = 0;
    for (let i = 0; i < this.strokes.length; i++) {
      const s = this.strokes[i];
      const b = s.bounds || (s.bounds = computeStrokeBounds(s));
      if (b.maxX < viewMinX || b.minX > viewMaxX || b.maxY < viewMinY || b.minY > viewMaxY) {
        continue;
      }
      renderVectorStroke(ctx, s, { selected: this.selectedIds.has(s.id) });
      drawn++;
    }
    this.visibleStrokeCount = drawn;

    // 3. Render live active stroke (+ zero-latency predicted lookahead tip on 120Hz S-Pen!)
    if (this.activeStroke) {
      if (this.predictedTail && this.predictedTail.length > 0 && !this.activeStroke.shapeType) {
        renderVectorStroke(ctx, { ...this.activeStroke, points: [...this.activeStroke.points, ...this.predictedTail] });
      } else {
        renderVectorStroke(ctx, this.activeStroke);
      }
    }

    // 3b. M08 Study Tape (Active Recall masking strips)
    this.studyTape.render(ctx, zoom);

    // 3c. M09 Magnetic Precision Ruler
    this.ruler.render(ctx, zoom);

    // 3d. M08 Ephemeral Laser Pointer (fades smoothly over 1.4s)
    const laserAlive = this.laser.render(ctx, zoom, now);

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

    // 6. Eraser cursor ring
    if (this.eraserCursor) {
      ctx.save();
      ctx.strokeStyle = "#c82829";
      ctx.fillStyle = "rgba(200, 40, 41, 0.08)";
      ctx.lineWidth = 1.5 / zoom;
      ctx.beginPath();
      ctx.arc(this.eraserCursor.x, this.eraserCursor.y, this.eraserCursor.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    if (laserAlive) {
      this.requestRender();
    }
  }

  _drawInfinitePaperPattern(ctx, paper, minX, maxX, minY, maxY, zoom) {
    if (paper.id === "paper-warm") return;

    // Adaptive spacing so grid never turns into solid mush when zoomed way out
    let step = 28;
    if (zoom < 0.45) step = 112;
    else if (zoom < 0.75) step = 56;

    const startX = Math.floor(minX / step) * step;
    const startY = Math.floor(minY / step) * step;

    ctx.save();
    if (paper.id === "dotted") {
      ctx.fillStyle = paper.line;
      const r = Math.max(0.8 / zoom, 1.05);
      for (let x = startX; x <= maxX; x += step) {
        for (let y = startY; y <= maxY; y += step) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (paper.id === "lined" || paper.id === "dark-board") {
      const lineStep = step * 1.15;
      const sy0 = Math.floor(minY / lineStep) * lineStep;
      ctx.strokeStyle = paper.line;
      ctx.lineWidth = 1 / zoom;
      ctx.beginPath();
      for (let y = sy0; y <= maxY; y += lineStep) {
        ctx.moveTo(minX, y);
        ctx.lineTo(maxX, y);
      }
      ctx.stroke();
    } else if (paper.id === "grid") {
      ctx.strokeStyle = paper.line;
      ctx.lineWidth = 1 / zoom;
      ctx.beginPath();
      for (let x = startX; x <= maxX; x += step) {
        ctx.moveTo(x, minY);
        ctx.lineTo(x, maxY);
      }
      for (let y = startY; y <= maxY; y += step) {
        ctx.moveTo(minX, y);
        ctx.lineTo(maxX, y);
      }
      ctx.stroke();
    } else if (paper.id === "ecg") {
      const small = zoom < 0.6 ? 40 : 8;
      const big = 40;
      if (small === 8) {
        ctx.strokeStyle = "rgba(220, 38, 38, 0.10)";
        ctx.lineWidth = 0.7 / zoom;
        ctx.beginPath();
        for (let x = Math.floor(minX / small) * small; x <= maxX; x += small) {
          ctx.moveTo(x, minY);
          ctx.lineTo(x, maxY);
        }
        for (let y = Math.floor(minY / small) * small; y <= maxY; y += small) {
          ctx.moveTo(minX, y);
          ctx.lineTo(maxX, y);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(220, 38, 38, 0.25)";
      ctx.lineWidth = 1.1 / zoom;
      ctx.beginPath();
      for (let x = Math.floor(minX / big) * big; x <= maxX; x += big) {
        ctx.moveTo(x, minY);
        ctx.lineTo(x, maxY);
      }
      for (let y = Math.floor(minY / big) * big; y <= maxY; y += big) {
        ctx.moveTo(minX, y);
        ctx.lineTo(maxX, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _emitState() {
    if (!this.onStateChange) return;
    this.onStateChange({
      zoom: this.camera.zoom,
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
      paperId: this.paperId,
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
