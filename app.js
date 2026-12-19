/**
 * S-Pen Notes Lab — Menú Fijo Arriba con Desplegables + Hoja Infinita Limpia
 * + Ventana Emergente por 3 Toques Rápidos con el Lápiz (0 aperturas fantasma, 0 manchas)
 * + Sin "Tachar para borrar" + Copia HD Auto-Encuadre para IA
 */

import { StylusPhysicsEngine } from "./mecanicas/01-spen-fisica/spen-physics-engine.mjs?v=7";
import { InfiniteVectorCanvas } from "./mecanicas/02-hoja-infinita/infinite-canvas.mjs?v=7";
import { SEMANTIC_COLORS, getPenProfile } from "./mecanicas/03-motor-lapices/pen-engine.mjs?v=7";
import {
  HandSafeQuickPopup,
  bindDropdownPanelEvents,
  buildDropdownPanelHtml,
  renderEraserIllustrationSvg,
  renderPenIllustrationSvg,
} from "./mecanicas/04-popup-rapido-spen/hand-safe-popup.mjs?v=7";
import {
  LabNotebookStore,
  analyzeInkForAI,
  copyDataUrlToClipboard,
  renderVectorCropToDataUrl,
} from "./mecanicas/05-recorte-ia-export/ai-ink-bridge.mjs?v=7";

const RING_CIRC = 131.95;

class SPenNotesLabApp {
  constructor() {
    this.store = new LabNotebookStore();
    this.lastCursor = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
    this._saveTimer = null;
    this.topOpenTab = null; // null | "pens" | "eraser" | "size" | "colors" | "shapes" | "sheet"

    // 1. Physics Engine (4096-Level Samsung EMR + Zero-Lag OneEuroFilter)
    this.spenEngine = new StylusPhysicsEngine({
      enabled: true,
      mode: "handwriting",
      pressurePreset: "samsung-natural",
      handedness: "right",
      palmRejectionEnabled: true,
      stabilizerEnabled: true,
    });

    // 2. Shared action callbacks for BOTH the Fixed Top Menu and the 3-Tap Floating Popup
    this.menuCallbacks = {
      spenEngine: this.spenEngine,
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
      onSelectSize: (sz) => this.canvasEngine.setPenConfig({ size: sz }),
      onSelectTool: (tool, shape) => {
        this.canvasEngine.setPenConfig({ toolMode: tool, shapeType: shape || this.canvasEngine.shapeType });
      },
      onUpdatePenParams: (customParams) => this.canvasEngine.setPenConfig({ customParams }),
      onSelectPaper: (paperId) => {
        this.canvasEngine.setPaper(paperId);
        this.scheduleAutosave();
      },
      onUpdateTrigger: ({ popupTriggerMode, handedness }) => {
        if (popupTriggerMode) {
          this.canvasEngine.popupTriggerMode = popupTriggerMode;
          this.canvasEngine.hoverPopupEnabled = popupTriggerMode === "hover-2s";
          if (this.canvasEngine.cancelHoverDwell) this.canvasEngine.cancelHoverDwell();
          const labels = { "triple-tap": "3 toques rápidos con el lápiz", "hover-2s": "Hover 2s sin tocar", off: "Solo menú superior" };
          this.showToast(`Ventana emergente: ${labels[popupTriggerMode] || popupTriggerMode}`);
        }
        if (handedness) {
          this.spenEngine.setHandedness(handedness);
          this.spenEngine.telemetry.tiltX = handedness === "left" ? -28 : 28;
          this.showToast(`Modo ${handedness === "left" ? "Zurdo" : "Diestro"}`);
        }
        this.syncMenusState();
      },
      onAction: async (act, val) => {
        if (act === "undo") this.canvasEngine.undo();
        else if (act === "toggle-ruler") {
          const active = this.canvasEngine.ruler.toggle(this.canvasEngine.camera.x, this.canvasEngine.camera.y);
          this.canvasEngine.requestRender();
          this.syncMenusState();
          this.showToast(active ? "📐 Regla Imantada activa" : "Regla oculta");
        } else if (act === "hold-snap") {
          this.canvasEngine.holdToSnap = Boolean(val);
          this.syncMenusState();
        } else if (act === "copy-ai") {
          await this.copyCaptureForAI(null, "Hoja HD");
        } else if (act === "crop-ai") {
          this.canvasEngine.setPenConfig({ toolMode: "crop" });
          this.showToast("✂ Arrastra sobre la zona a recortar para la IA");
        } else if (act === "clear-sheet") {
          this.resetBlankSheet();
        }
      },
    };

    // 3. Infinite Blank Vector Canvas (Triple-Tap popup by default, Hover OFF by default -> 0 ghost popups!)
    const canvasEl = document.getElementById("infinite-canvas");
    this.canvasEngine = new InfiniteVectorCanvas(canvasEl, {
      spenEngine: this.spenEngine,
      onStrokeAdded: () => this.scheduleAutosave(),
      onStateChange: (st) => this.syncUiFromCanvas(st),
      onQuickPopupRequest: (cx, cy, src) => {
        this.closeTopDropdown();
        this.quickPopup.openAt(cx, cy, src);
      },
      onHoverDwell: (d) => this.updateAirViewRing(d),
      isPopupOpen: () => Boolean((this.quickPopup && this.quickPopup.visible) || this.topOpenTab !== null),
      onTelemetry: (t) => {
        if (t.palmRejected) this.showToast(`✋ Palma rechazada (${t.reason})`);
      },
    });
    this.canvasEngine.popupTriggerMode = "triple-tap";
    this.canvasEngine.hoverPopupEnabled = false;
    this.canvasEngine.hoverDwellMs = 2000;

    this.canvasEngine.onCropFinished = async (worldRect) => {
      await this.copyCaptureForAI(worldRect, "Recorte libre");
    };

    // 4. Floating Popup (opened cleanly by 3 quick stylus taps in the same spot, right-click, or Space)
    this.quickPopup = new HandSafeQuickPopup(this.menuCallbacks);

    this._bindGlobalControls();
    this.canvasEngine.setPaper("paper-blank");
    this.selectPenById("fountain", "#14181f", 2.6);
    this.renderTopDropdownBar();
    window.__SPEN_LAB__ = this;
  }

  getMenuState() {
    const prof = getPenProfile(this.canvasEngine.penId);
    return {
      penId: this.canvasEngine.penId,
      color: this.canvasEngine.color,
      size: this.canvasEngine.size,
      toolMode: this.canvasEngine.toolMode,
      shapeType: this.canvasEngine.shapeType,
      rulerActive: this.canvasEngine.ruler.active,
      paperId: this.canvasEngine.paperId,
      pressureInfluence: this.canvasEngine.customParams.pressureInfluence ?? prof.pressureInfluence,
      smoothing: this.canvasEngine.customParams.smoothing ?? prof.smoothing,
      popupTriggerMode: this.canvasEngine.popupTriggerMode,
      holdToSnap: this.canvasEngine.holdToSnap,
      handedness: this.spenEngine.handedness,
      zoom: this.canvasEngine.camera.zoom,
      atOrigin: this.canvasEngine.isNearOrigin(),
      canUndo: this.canvasEngine.undoStack.length > 0,
      canRedo: this.canvasEngine.redoStack.length > 0,
    };
  }

  closeTopDropdown() {
    if (this.topOpenTab !== null) {
      this.topOpenTab = null;
      this.renderTopDropdownBar();
    }
  }

  renderTopDropdownBar() {
    const barEl = document.getElementById("top-dd-bar");
    const panelEl = document.getElementById("top-dd-panel");
    if (!barEl || !panelEl) return;

    const st = this.getMenuState();
    const dotPx = Math.max(5, Math.min(15, Math.round(st.size * 2.1)));
    const isEraser = st.toolMode === "eraser-stroke" || st.toolMode === "eraser-area";

    barEl.innerHTML = `
      <button type="button" class="qp2-tab ${this.topOpenTab === "pens" ? "is-open" : ""}" data-top-tab="pens">
        ${renderPenIllustrationSvg(st.penId, st.penId === "highlighter" ? "#fde047" : st.color, 22)}
        <span>Lápices</span><em>▾</em>
      </button>
      <button type="button" class="qp2-tab ${this.topOpenTab === "eraser" || isEraser ? "is-open" : ""}" data-top-tab="eraser">
        ${renderEraserIllustrationSvg(19)}
        <span>Goma</span><em>▾</em>
      </button>
      <button type="button" class="qp2-tab ${this.topOpenTab === "size" ? "is-open" : ""}" data-top-tab="size">
        <span class="qp2-sz-dot" style="width:${dotPx}px;height:${dotPx}px;background:${st.color};"></span>
        <span>Grosor</span><em>▾</em>
      </button>
      <button type="button" class="qp2-tab ${this.topOpenTab === "colors" ? "is-open" : ""}" data-top-tab="colors">
        <span class="qp2-col-dot" style="background:${st.color};"></span>
        <span>Colores</span><em>▾</em>
      </button>
      <button type="button" class="qp2-tab ${this.topOpenTab === "shapes" || st.toolMode === "shape" ? "is-open" : ""}" data-top-tab="shapes">
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="9" width="7" height="7" rx="1.2"/><circle cx="13.5" cy="6.5" r="3.5"/><path d="M11.5 16L17 10.5" stroke-linecap="round"/></svg>
        <span>Formas</span><em>▾</em>
      </button>
      <button type="button" class="qp2-tab ${this.topOpenTab === "sheet" ? "is-open" : ""}" data-top-tab="sheet">
        <span>Hoja</span><em>▾</em>
      </button>
      <span class="top-dd-sep"></span>
      <button type="button" class="mini-icon-btn" data-top-act="undo" ${st.canUndo ? "" : "disabled"} title="Deshacer (2 dedos / Ctrl+Z)">↶</button>
      <button type="button" class="mini-icon-btn" data-top-act="redo" ${st.canRedo ? "" : "disabled"} title="Rehacer (3 dedos / Ctrl+Y)">↷</button>
      <button type="button" class="mini-zoom-btn ${st.atOrigin ? "" : "is-away"}" data-top-act="zoom-reset" title="Volver al inicio (arriba-izquierda) · 100%">${st.atOrigin ? "" : "↖ "}${Math.round(st.zoom * 100)}%</button>
      <button type="button" class="mini-ai-btn" data-top-act="copy-ai" title="Copiar hoja HD al portapapeles para la IA">📋 Copiar IA</button>
      <button type="button" class="mini-icon-btn ${st.toolMode === "crop" ? "is-active" : ""}" data-top-act="crop-ai" title="Recortar zona para IA">✂</button>
    `;

    barEl.querySelectorAll("[data-top-tab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.quickPopup.close();
        const t = btn.dataset.topTab;
        this.topOpenTab = this.topOpenTab === t ? null : t;
        this.renderTopDropdownBar();
      });
    });

    barEl.querySelectorAll("[data-top-act]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const a = btn.dataset.topAct;
        if (a === "undo") this.canvasEngine.undo();
        else if (a === "redo") this.canvasEngine.redo();
        else if (a === "zoom-reset") {
          if (this.canvasEngine.isNearOrigin() && this.canvasEngine.strokes.length > 0) this.canvasEngine.fitContentToView();
          else this.canvasEngine.resetView();
        } else if (a === "copy-ai") this.copyCaptureForAI(null, "Hoja HD");
        else if (a === "crop-ai") {
          this.closeTopDropdown();
          this.canvasEngine.setPenConfig({ toolMode: "crop" });
          this.showToast("✂ Arrastra sobre la hoja para recortar y copiar HD");
        }
      });
    });

    if (this.topOpenTab) {
      panelEl.hidden = false;
      panelEl.innerHTML = buildDropdownPanelHtml(this.topOpenTab, st);
      bindDropdownPanelEvents(panelEl, this.menuCallbacks, () => this.closeTopDropdown());
    } else {
      panelEl.hidden = true;
      panelEl.innerHTML = "";
    }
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

  _bindGlobalControls() {
    document.addEventListener("pointermove", (e) => {
      if (e.target && e.target.id === "infinite-canvas") {
        this.lastCursor = { x: e.clientX, y: e.clientY };
      }
    });

    // Cerrar desplegable superior al tocar fuera en la hoja
    document.addEventListener("pointerdown", (e) => {
      if (this.topOpenTab !== null && !e.target.closest("#top-dropdown-bar")) {
        this.closeTopDropdown();
      }
    });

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
        this.closeTopDropdown();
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

  syncMenusState() {
    const st = this.getMenuState();
    if (this.quickPopup) this.quickPopup.syncState(st);
    this.renderTopDropdownBar();
  }

  syncUiFromCanvas(st) {
    const canvasEl = document.getElementById("infinite-canvas");
    canvasEl.classList.toggle("cursor-pan", st.toolMode === "pan");
    canvasEl.classList.toggle("cursor-crop", st.toolMode === "crop");

    const selBar = document.getElementById("selection-bar");
    selBar.hidden = st.selectedCount === 0;
    document.getElementById("selection-count").textContent = `${st.selectedCount} trazo${st.selectedCount === 1 ? "" : "s"}`;

    this.syncMenusState();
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
