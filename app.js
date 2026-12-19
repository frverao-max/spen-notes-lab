/**
 * S-Pen Notes Lab — Hoja en Blanco Infinita Pura (0 Barras Laterales)
 * + Ventana Emergente Rectangular Hover 2s (sin tocar pantalla) con Lápices y Goma visuales
 * + Sin "Tachar para borrar" + Exportación HD Auto-Encuadre directa al Portapapeles para IA
 */

import { StylusPhysicsEngine } from "./mecanicas/01-spen-fisica/spen-physics-engine.mjs?v=4";
import { InfiniteVectorCanvas, PAPER_BACKGROUNDS } from "./mecanicas/02-hoja-infinita/infinite-canvas.mjs?v=4";
import {
  DEFAULT_FAVORITE_PRESETS,
  SEMANTIC_COLORS,
  getPenProfile,
} from "./mecanicas/03-motor-lapices/pen-engine.mjs?v=4";
import { HandSafeQuickPopup } from "./mecanicas/04-popup-rapido-spen/hand-safe-popup.mjs?v=4";
import {
  LabNotebookStore,
  analyzeInkForAI,
  copyDataUrlToClipboard,
  renderVectorCropToDataUrl,
} from "./mecanicas/05-recorte-ia-export/ai-ink-bridge.mjs?v=4";

const RING_CIRC = 131.95;

class SPenNotesLabApp {
  constructor() {
    this.favorites = structuredClone(DEFAULT_FAVORITE_PRESETS);
    this.store = new LabNotebookStore();
    this.lastCursor = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
    this._saveTimer = null;

    // 1. Physics Engine (4096-Level Samsung EMR + Zero-Lag OneEuroFilter)
    this.spenEngine = new StylusPhysicsEngine({
      enabled: true,
      mode: "handwriting",
      pressurePreset: "samsung-natural",
      handedness: "right",
      palmRejectionEnabled: true,
      stabilizerEnabled: true,
    });

    // 2. 100% Pure Blank Infinite Vector Canvas + Hover Air View 2s (no touch required)
    const canvasEl = document.getElementById("infinite-canvas");
    this.canvasEngine = new InfiniteVectorCanvas(canvasEl, {
      spenEngine: this.spenEngine,
      onStrokeAdded: () => this.scheduleAutosave(),
      onStateChange: (st) => this.syncUiFromCanvas(st),
      onQuickPopupRequest: (cx, cy, src) => this.quickPopup.openAt(cx, cy, src),
      onHoverDwell: (d) => this.updateAirViewRing(d),
      isPopupOpen: () => Boolean(this.quickPopup && this.quickPopup.visible),
      onTelemetry: (t) => {
        if (t.palmRejected) this.showToast(`✋ Palma rechazada (${t.reason})`);
      },
    });
    this.canvasEngine.hoverPopupEnabled = true;
    this.canvasEngine.hoverDwellMs = 2000;

    this.canvasEngine.onCropFinished = async (worldRect) => {
      await this.copyCaptureForAI(worldRect, "Recorte libre");
    };

    // 3. Ventana Emergente Rectangular (Hover 2s sin presionar · Lápices/Goma reales)
    this.quickPopup = new HandSafeQuickPopup({
      spenEngine: this.spenEngine,
      favorites: this.favorites,
      onSelectPen: (penId) => this.selectPenById(penId),
      onSelectColor: (hex) => {
        if (this.canvasEngine.selectedIds.size > 0) {
          this.canvasEngine.recolorSelection(hex);
          this.showToast("Color de selección actualizado");
        } else {
          this.canvasEngine.setPenConfig({
            color: hex,
            toolMode: this.canvasEngine.toolMode === "shape" ? "shape" : "draw",
          });
        }
      },
      onSelectSize: (sz) => {
        this.canvasEngine.setPenConfig({ size: sz });
      },
      onSelectTool: (tool, shape) => {
        this.canvasEngine.setPenConfig({ toolMode: tool, shapeType: shape || this.canvasEngine.shapeType });
      },
      onUpdatePenParams: (customParams) => {
        this.canvasEngine.setPenConfig({ customParams });
      },
      onSelectPaper: (paperId) => {
        this.canvasEngine.setPaper(paperId);
        this.scheduleAutosave();
      },
      onUpdateHover: ({ hoverEnabled, hoverDwellMs, handedness }) => {
        if (typeof hoverEnabled === "boolean") this.canvasEngine.hoverPopupEnabled = hoverEnabled;
        if (typeof hoverDwellMs === "number") {
          this.canvasEngine.hoverDwellMs = hoverDwellMs;
          this.showToast(`Hover sin tocar: ${(hoverDwellMs / 1000).toFixed(1)} s`);
        }
        if (handedness) {
          this.spenEngine.setHandedness(handedness);
          this.spenEngine.telemetry.tiltX = handedness === "left" ? -28 : 28;
          this.showToast(`Modo ${handedness === "left" ? "Zurdo" : "Diestro"}`);
        }
        this.syncPopupState();
      },
      onAction: async (act, val) => {
        if (act === "undo") this.canvasEngine.undo();
        else if (act === "toggle-ruler") {
          const active = this.canvasEngine.ruler.toggle(this.canvasEngine.camera.x, this.canvasEngine.camera.y);
          this.canvasEngine.requestRender();
          this.syncPopupState();
          this.showToast(active ? "📐 Regla Imantada activa" : "Regla oculta");
        } else if (act === "hold-snap") {
          this.canvasEngine.holdToSnap = Boolean(val);
          this.syncPopupState();
        } else if (act === "copy-ai") {
          await this.copyCaptureForAI(null, "Hoja HD");
        } else if (act === "crop-ai") {
          this.canvasEngine.setPenConfig({ toolMode: "crop" });
          this.showToast("✂ Arrastra sobre la zona a recortar para la IA");
        } else if (act === "clear-sheet") {
          this.resetBlankSheet();
        }
      },
    });

    this._bindDomControls();
    this.canvasEngine.setPaper("paper-blank");
    this.selectPenById("fountain", "#14181f", 2.6);
    window.__SPEN_LAB__ = this;
  }

  selectPenById(penId, colorOverride = null, sizeOverride = null) {
    const prof = getPenProfile(penId);
    this.canvasEngine.setPenConfig({
      penId: prof.id,
      size: sizeOverride != null ? sizeOverride : prof.baseSize,
      color: colorOverride || (prof.family === "highlighter" ? "#fde047" : this.canvasEngine.color === "#fde047" ? "#14181f" : this.canvasEngine.color),
      toolMode: "draw",
      customParams: {
        opacity: prof.opacity,
        pressureInfluence: prof.pressureInfluence,
        grain: prof.grain,
        smoothing: prof.smoothing,
      },
    });
  }

  resetBlankSheet() {
    this.canvasEngine.clearAll();
    this.canvasEngine.setPaper("paper-blank");
    this.canvasEngine.resetView();
    this.scheduleAutosave();
    this.showToast("📄 Hoja en blanco lista");
  }

  updateAirViewRing(d) {
    const ring = document.getElementById("airview-dwell-ring");
    if (!ring) return;
    if (!d || !d.active) {
      ring.hidden = true;
      return;
    }
    ring.hidden = false;
    ring.style.left = `${Math.round(d.x)}px`;
    ring.style.top = `${Math.round(d.y)}px`;
    const prog = document.getElementById("airview-ring-prog");
    const txt = document.getElementById("airview-ring-txt");
    if (prog) prog.style.strokeDashoffset = String((RING_CIRC * (1 - d.progress)).toFixed(2));
    if (txt) txt.textContent = `${d.remainingSec.toFixed(1)}s`;
  }

  async copyCaptureForAI(worldRect = null, label = "Hoja HD") {
    const rendered = renderVectorCropToDataUrl(this.canvasEngine.strokes, worldRect, { mode: "ai-clean", scale: 2.5 });
    const analysis = analyzeInkForAI(this.canvasEngine.strokes, worldRect, label);
    this.latestAICapture = { ...rendered, ...analysis };
    const res = await copyDataUrlToClipboard(rendered.dataUrl);
    if (res.ok) {
      this.showToast(`📋 PNG HD copiado (${rendered.widthPx}×${rendered.heightPx}px) — pega con Ctrl+V`);
    } else {
      const a = document.createElement("a");
      a.download = `apunte-spen-${Date.now()}.png`;
      a.href = rendered.dataUrl;
      a.click();
      this.showToast("⬇ PNG HD descargado (el navegador bloqueó el portapapeles)");
    }
    return this.latestAICapture;
  }

  scheduleAutosave() {
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(async () => {
      await this.store.saveNotebook({
        id: "main_notebook",
        title: "Hoja S-Pen",
        paperId: this.canvasEngine.paperId,
        strokes: this.canvasEngine.strokes,
      });
    }, 500);
  }

  _bindDomControls() {
    document.addEventListener("pointermove", (e) => {
      if (e.target && e.target.id === "infinite-canvas") {
        this.lastCursor = { x: e.clientX, y: e.clientY };
      }
    });

    document.getElementById("btn-open-popup-mini").addEventListener("click", (e) => {
      e.stopPropagation();
      this.quickPopup.toggleAt(
        Math.min(Math.max(240, this.lastCursor.x), window.innerWidth - 240),
        Math.min(Math.max(180, this.lastCursor.y), window.innerHeight - 120),
        "mini-button"
      );
    });
    document.getElementById("btn-undo").addEventListener("click", () => this.canvasEngine.undo());
    document.getElementById("btn-redo").addEventListener("click", () => this.canvasEngine.redo());
    document.getElementById("btn-zoom-reset").addEventListener("click", () => {
      if (Math.abs(this.canvasEngine.camera.zoom - 1) < 0.05 && this.canvasEngine.strokes.length > 0) {
        this.canvasEngine.fitContentToView();
      } else {
        this.canvasEngine.resetView();
      }
    });
    document.getElementById("btn-quick-ai-copy").addEventListener("click", () => this.copyCaptureForAI(null, "Hoja HD"));
    document.getElementById("btn-open-crop").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: "crop" });
      this.showToast("✂ Arrastra sobre la hoja para recortar y copiar HD");
    });
    document.getElementById("btn-blank-sheet-now").addEventListener("click", () => this.resetBlankSheet());

    const selSwatches = document.getElementById("sel-swatches");
    SEMANTIC_COLORS.slice(0, 6).forEach((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "sel-swatch";
      b.style.background = c.hex;
      b.title = c.name;
      b.addEventListener("click", () => this.canvasEngine.recolorSelection(c.hex));
      selSwatches.appendChild(b);
    });
    document.getElementById("btn-sel-delete").addEventListener("click", () => this.canvasEngine.deleteSelection());
    document.getElementById("btn-sel-clear").addEventListener("click", () => {
      this.canvasEngine.selectedIds.clear();
      this.canvasEngine.markStaticDirty();
      this.canvasEngine.setPenConfig({ toolMode: "draw" });
    });

    document.addEventListener("keydown", (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        this.quickPopup.toggleAt(this.lastCursor.x, this.lastCursor.y, "keyboard-space");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) this.canvasEngine.redo();
        else this.canvasEngine.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        this.canvasEngine.redo();
      } else if (e.key.toLowerCase() === "e") {
        this.canvasEngine.setPenConfig({ toolMode: "eraser-stroke" });
      }
    });
  }

  syncPopupState() {
    if (!this.quickPopup) return;
    const prof = getPenProfile(this.canvasEngine.penId);
    this.quickPopup.syncState({
      penId: this.canvasEngine.penId,
      color: this.canvasEngine.color,
      size: this.canvasEngine.size,
      toolMode: this.canvasEngine.toolMode,
      shapeType: this.canvasEngine.shapeType,
      rulerActive: this.canvasEngine.ruler.active,
      paperId: this.canvasEngine.paperId,
      pressureInfluence: this.canvasEngine.customParams.pressureInfluence ?? prof.pressureInfluence,
      smoothing: this.canvasEngine.customParams.smoothing ?? prof.smoothing,
      hoverEnabled: this.canvasEngine.hoverPopupEnabled,
      hoverDwellMs: this.canvasEngine.hoverDwellMs,
      holdToSnap: this.canvasEngine.holdToSnap,
      handedness: this.spenEngine.handedness,
    });
  }

  syncUiFromCanvas(st) {
    document.getElementById("btn-zoom-reset").textContent = `${Math.round(st.zoom * 100)}%`;
    document.getElementById("btn-undo").disabled = !st.canUndo;
    document.getElementById("btn-redo").disabled = !st.canRedo;
    document.getElementById("btn-open-crop").classList.toggle("is-active", st.toolMode === "crop");

    const canvasEl = document.getElementById("infinite-canvas");
    canvasEl.classList.toggle("cursor-pan", st.toolMode === "pan");
    canvasEl.classList.toggle("cursor-crop", st.toolMode === "crop");

    const selBar = document.getElementById("selection-bar");
    selBar.hidden = st.selectedCount === 0;
    document.getElementById("selection-count").textContent = `${st.selectedCount} trazo${st.selectedCount === 1 ? "" : "s"}`;

    const prof = getPenProfile(st.penId);
    const modeNames = { "eraser-stroke": "Goma Trazo", "eraser-area": "Goma Precisión", lasso: "Lazo", pan: "Mover", crop: "Recorte IA" };
    const shapeNames = { arrow: "Flecha", rect: "Caja", ellipse: "Óvalo", line: "Línea" };
    document.getElementById("status-pen-pill").textContent =
      st.toolMode === "draw"
        ? `${prof.shortLabel} · ${st.size.toFixed(1)}px`
        : st.toolMode === "shape"
          ? `Forma: ${shapeNames[this.canvasEngine.shapeType] || this.canvasEngine.shapeType}`
          : modeNames[st.toolMode] || st.toolMode;

    this.syncPopupState();
  }

  showToast(msg) {
    const el = document.getElementById("toast-banner");
    el.textContent = msg;
    el.hidden = false;
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2200);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new SPenNotesLabApp();
});
