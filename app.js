/**
 * S-Pen Notes Lab — Menú Fijo Arriba con Desplegables + Hoja Infinita Limpia
 * + Ventana Emergente por 3 Toques Rápidos con el Lápiz (0 aperturas fantasma, 0 manchas)
 * + Sin "Tachar para borrar" + Copia HD Auto-Encuadre para IA
 */

import { StylusPhysicsEngine } from "./mecanicas/01-spen-fisica/spen-physics-engine.mjs?v=16";
import { InfiniteVectorCanvas } from "./mecanicas/02-hoja-infinita/infinite-canvas.mjs?v=16";
import { CORE_PEN_IDS, DEFAULT_FAVORITE_PRESETS, SEMANTIC_COLORS, getPenProfile } from "./mecanicas/03-motor-lapices/pen-engine.mjs?v=16";
import {
  HandSafeQuickPopup,
  bindDropdownPanelEvents,
  buildDropdownPanelHtml,
  getPenShortTag,
  renderEraserIllustrationSvg,
  renderPenIllustrationSvg,
  syncLiveSliderReadouts,
} from "./mecanicas/04-popup-rapido-spen/hand-safe-popup.mjs?v=16";
import {
  LabNotebookStore,
  analyzeInkForAI,
  copyDataUrlToClipboard,
  renderVectorCropToDataUrl,
} from "./mecanicas/05-recorte-ia-export/ai-ink-bridge.mjs?v=16";
import { SPenWritingSimulator } from "./mecanicas/06-simulador-spen/spen-writing-simulator.mjs?v=16";
import { CaptureAnnotateStudio } from "./mecanicas/11-captura-anotacion-ia/capture-studio.mjs?v=16";

const RING_CIRC = 131.95;
const LS_PROFILES_KEY = "spen_lab_pen_profiles_v2";
const LS_FAVS_KEY = "spen_lab_favorites_v2";
const LS_SHEET_KEY = "spen_lab_sheet_prefs_v2";

function safeReadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

class SPenNotesLabApp {
  constructor() {
    this.store = new LabNotebookStore();
    this.lastCursor = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
    this._saveTimer = null;
    this.topOpenTab = null; // null | "pens" | "eraser" | "size" | "colors" | "shapes" | "sheet"
    this.activeFavId = null;
    this.lastEraserMode = "eraser-stroke";
    this.tapDebugEnabled = false;
    this.tapDebugLog = [];

    // Memoria persistente por lápiz (jamás se resetea al cambiar entre lápices!) + Favoritos guardados + Hoja
    this.penProfiles = safeReadJson(LS_PROFILES_KEY, {});
    const storedFavs = safeReadJson(LS_FAVS_KEY, null);
    this.favorites = Array.isArray(storedFavs) && storedFavs.length > 0 ? storedFavs : DEFAULT_FAVORITE_PRESETS.map((f) => ({ ...f }));
    this.sheetPrefs = safeReadJson(LS_SHEET_KEY, {
      paperId: "paper-blank",
      paperSpacing: 28,
      paperOpacity: 1.0,
      showMarginLine: false,
      zoomLocked: false,
      eraserSize: 14,
      eraseHighlighterOnly: false,
      popupTriggerMode: "off",
      barrelAction: "popup",
      tripleTapPreset: "balanced",
      popupLayoutMode: "express",
      showAllPens: false,
      handedness: "right",
      lastPenId: "graphite-mid",
    });

    // Migración suave v13: conserva tus favoritos propios guardados (fav_*) y actualiza los 4 base calibrados
    if (!this.sheetPrefs.v13Calibrated) {
      const customUserFavs = this.favorites.filter((f) => String(f.id || "").startsWith("fav_"));
      const freshDefaults = DEFAULT_FAVORITE_PRESETS.map((f) => ({ ...f }));
      this.favorites = [...customUserFavs, ...freshDefaults].slice(0, 8);
      if (this.penProfiles["brush-ink"] && this.penProfiles["brush-ink"].size >= 3.0) {
        delete this.penProfiles["brush-ink"];
      }
      if (this.penProfiles["highlighter"] && this.penProfiles["highlighter"].size === 13) {
        delete this.penProfiles["highlighter"];
      }
      this.sheetPrefs.showAllPens = false;
      this.sheetPrefs.v13Calibrated = true;
      safeWriteJson(LS_FAVS_KEY, this.favorites);
      safeWriteJson(LS_PROFILES_KEY, this.penProfiles);
      safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
    }

    // Migración suave v15: apaga los 3 golpes en pantalla por defecto para escritura 100% pura y fluida
    if (!this.sheetPrefs.v15CleanFlow) {
      this.sheetPrefs.popupTriggerMode = "off";
      this.sheetPrefs.barrelAction = this.sheetPrefs.barrelAction || "popup";
      this.sheetPrefs.v15CleanFlow = true;
      safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
    }

    // 1. Physics Engine (4096-Level Samsung EMR + Zero-Lag OneEuroFilter)
    this.spenEngine = new StylusPhysicsEngine({
      enabled: true,
      mode: "handwriting",
      pressurePreset: "samsung-natural",
      handedness: this.sheetPrefs.handedness || "right",
      palmRejectionEnabled: true,
      stabilizerEnabled: true,
    });

    // 2. Shared action callbacks for BOTH the Fixed Top Menu and the 3-Tap Floating Popup
    this.menuCallbacks = {
      spenEngine: this.spenEngine,
      onSelectPen: (penId) => {
        this.activeFavId = null;
        this.selectPenById(penId);
      },
      onLoadFavorite: (favId) => this.loadFavoriteById(favId),
      onDeleteFavorite: (favId) => this.deleteFavoriteById(favId),
      onSelectColor: (hex) => {
        if (this.canvasEngine.selectedIds.size > 0) {
          this.canvasEngine.recolorSelection(hex);
          this.showToast("Color de selección actualizado");
        } else {
          this.activeFavId = null;
          this._rememberActivePenPatch({ color: hex });
          this.canvasEngine.setPenConfig({
            color: hex,
            toolMode: this.canvasEngine.toolMode === "shape" ? "shape" : "draw",
          });
        }
      },
      onSelectSize: (sz, live = false) => {
        const clamped = Math.round(Math.max(0.2, Math.min(36, Number(sz) || 0.6)) * 10) / 10;
        this.activeFavId = null;
        this._rememberActivePenPatch({ size: clamped }, !live);
        this.canvasEngine.setPenConfig({ size: clamped, silent: live });
        if (live) this.syncLiveSliders();
      },
      onStepSize: (delta) => {
        const next = Math.round(Math.max(0.2, Math.min(36, this.canvasEngine.size + delta)) * 10) / 10;
        this.activeFavId = null;
        this._rememberActivePenPatch({ size: next }, true);
        this.canvasEngine.setPenConfig({ size: next });
      },
      onSelectTool: (tool, shape) => {
        if (tool === "eraser-stroke" || tool === "eraser-area") {
          this.lastEraserMode = tool;
        }
        this.canvasEngine.setPenConfig({ toolMode: tool, shapeType: shape || this.canvasEngine.shapeType });
      },
      onUpdateEraser: ({ eraserSize, eraseHighlighterOnly }, live = false) => {
        if (typeof eraserSize === "number") this.sheetPrefs.eraserSize = Math.round(eraserSize);
        if (typeof eraseHighlighterOnly === "boolean") {
          this.sheetPrefs.eraseHighlighterOnly = eraseHighlighterOnly;
          this.showToast(eraseHighlighterOnly ? "🖍️ Goma: solo borra destacador (tu letra protegida)" : "🧽 Goma: borra tinta y destacador");
        }
        if (!live) safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
        this.canvasEngine.setPenConfig({ eraserSize, eraseHighlighterOnly, silent: live });
        if (live) this.syncLiveSliders();
      },
      onUpdatePenParams: (customParams, live = false) => {
        this.activeFavId = null;
        this._rememberActivePenPatch(customParams, !live);
        this.canvasEngine.setPenConfig({ customParams, silent: live });
        if (live) this.syncLiveSliders();
      },
      onSelectPaper: (paperId) => {
        this.sheetPrefs.paperId = paperId;
        safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
        this.canvasEngine.setPaperConfig({ paperId });
        this.scheduleAutosave();
      },
      onUpdatePaperConfig: (patch) => {
        this.sheetPrefs = { ...this.sheetPrefs, ...patch };
        safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
        this.canvasEngine.setPaperConfig(patch);
        if (typeof patch.zoomLocked === "boolean") {
          this.showToast(patch.zoomLocked ? "🔒 Zoom fijado (sigues moviendo la hoja con 2 dedos)" : "🔓 Zoom libre");
        }
      },
      onSetZoomPreset: (z) => {
        const wasLocked = this.canvasEngine.zoomLocked;
        this.canvasEngine.zoomLocked = false;
        this.canvasEngine.setZoom(z);
        this.canvasEngine.zoomLocked = wasLocked;
        this.syncMenusState();
      },
      onUpdateTrigger: ({ popupTriggerMode, barrelAction, handedness, tripleTapPreset, popupLayoutMode }) => {
        if (popupTriggerMode) {
          this.canvasEngine.popupTriggerMode = popupTriggerMode;
          this.canvasEngine.hoverPopupEnabled = popupTriggerMode === "hover-2s";
          this.sheetPrefs.popupTriggerMode = popupTriggerMode;
          if (this.canvasEngine.cancelHoverDwell) this.canvasEngine.cancelHoverDwell();
          const labels = { off: "Apagada (solo menú arriba · escritura 100% pura)", "hover-2s": "Hover 2s sin tocar", "triple-tap": "3 toques (opcional)" };
          this.showToast(`Ventana emergente: ${labels[popupTriggerMode] || popupTriggerMode}`);
        }
        if (barrelAction) {
          this.canvasEngine.barrelAction = barrelAction;
          this.sheetPrefs.barrelAction = barrelAction;
          const bLbl = { popup: "Ventana rápida", eraser: "Goma al mantener", off: "Desactivado" };
          this.showToast(`Botón lateral S-Pen: ${bLbl[barrelAction] || barrelAction}`);
        }
        if (tripleTapPreset) {
          this.canvasEngine.tripleTapPreset = tripleTapPreset;
          this.sheetPrefs.tripleTapPreset = tripleTapPreset;
          const pLbl = { fast: "Rápido (920ms)", balanced: "Balanceado (1380ms)", relaxed: "Relajado (1900ms)" };
          this.showToast(`Ritmo 3 toques: ${pLbl[tripleTapPreset] || tripleTapPreset}`);
        }
        if (popupLayoutMode) {
          this.sheetPrefs.popupLayoutMode = popupLayoutMode;
          this.showToast(`Ventana emergente: ${popupLayoutMode === "express" ? "Express + Menú" : "Compacto"}`);
        }
        if (handedness) {
          this.spenEngine.setHandedness(handedness);
          this.spenEngine.telemetry.tiltX = handedness === "left" ? -28 : 28;
          this.sheetPrefs.handedness = handedness;
          this.showToast(`Modo ${handedness === "left" ? "Zurdo" : "Diestro"}`);
        }
        safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
        this.syncMenusState();
      },
      onAction: async (act, val) => {
        if (act === "undo") this.canvasEngine.undo();
        else if (act === "toggle-all-pens") {
          this.sheetPrefs.showAllPens = !this.sheetPrefs.showAllPens;
          safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
          this.syncMenusState();
        } else if (act === "save-fav") this.saveCurrentPenAsFavorite();
        else if (act === "reset-pen") this.resetCurrentPenToDefault();
        else if (act === "zoom-in") this.canvasEngine.setZoom(this.canvasEngine.camera.zoom * 1.25);
        else if (act === "zoom-out") this.canvasEngine.setZoom(this.canvasEngine.camera.zoom / 1.25);
        else if (act === "zoom-origin") this.canvasEngine.resetView();
        else if (act === "run-3tap-sim") await this.runTripleTapSimTest();
        else if (act === "toggle-tap-debug") {
          this.tapDebugEnabled = Boolean(val);
          this.renderTapDebugHud();
          this.syncMenusState();
        } else if (act === "toggle-ruler") {
          const active = this.canvasEngine.ruler.toggle(this.canvasEngine.camera.x, this.canvasEngine.camera.y);
          this.canvasEngine.requestRender();
          this.syncMenusState();
          this.showToast(active ? "📐 Regla Imantada activa" : "Regla oculta");
        } else if (act === "hold-snap") {
          this.canvasEngine.holdToSnap = Boolean(val);
          this.syncMenusState();
        } else if (act === "copy-ai") {
          await this.copyCaptureForAI(null, "Hoja HD");
        } else if (act === "capture-annotate") {
          this.openCaptureStudio();
        } else if (act === "crop-ai") {
          this.canvasEngine.setPenConfig({ toolMode: "crop" });
          this.showToast("✂ Arrastra sobre la zona a recortar para la IA");
        } else if (act === "clear-sheet") {
          this.resetBlankSheet();
        }
      },
    };

    // 3. Infinite Blank Vector Canvas (Fixed Left & Top Origin -> Infinite Right & Down)
    const canvasEl = document.getElementById("infinite-canvas");
    this.canvasEngine = new InfiniteVectorCanvas(canvasEl, {
      spenEngine: this.spenEngine,
      onStrokeAdded: () => this.scheduleAutosave(),
      onStateChange: (st) => this.syncUiFromCanvas(st),
      onQuickPopupRequest: (cx, cy, src) => {
        if (this.captureStudio?.visible) return;
        this.closeTopDropdown();
        this.quickPopup.openAt(cx, cy, src);
      },
      onHoverDwell: (d) => this.updateAirViewRing(d),
      onTapProgress: (info) => this.showTapPulse(info),
      onTapDebug: (ev) => this.recordTapDebug(ev),
      isPopupOpen: () => Boolean((this.quickPopup && this.quickPopup.visible) || this.topOpenTab !== null || this.captureStudio?.visible),
      onTelemetry: (t) => {
        if (t.palmRejected) this.showToast(`✋ Palma rechazada (${t.reason})`);
      },
    });
    this.canvasEngine.popupTriggerMode = this.sheetPrefs.popupTriggerMode || "off";
    this.canvasEngine.barrelAction = this.sheetPrefs.barrelAction || "popup";
    this.canvasEngine.tripleTapPreset = this.sheetPrefs.tripleTapPreset || "balanced";
    this.canvasEngine.hoverPopupEnabled = this.canvasEngine.popupTriggerMode === "hover-2s";
    this.canvasEngine.hoverDwellMs = 2000;
    this.canvasEngine.eraserSize = this.sheetPrefs.eraserSize ?? 14;
    this.canvasEngine.eraseHighlighterOnly = Boolean(this.sheetPrefs.eraseHighlighterOnly);

    this.canvasEngine.onCropFinished = async (worldRect) => {
      await this.copyCaptureForAI(worldRect, "Recorte libre");
    };

    // 4. Floating Popup (Universal 3-Tap across ALL tools, Express + Menu)
    this.quickPopup = new HandSafeQuickPopup(this.menuCallbacks);

    // 5. Real Animated Simulated S-Pen Engine (for live testing of 3-Tap Universal Mechanic!)
    this.simulator = new SPenWritingSimulator({
      canvasEngine: this.canvasEngine,
      spenEngine: this.spenEngine,
      quickPopup: this.quickPopup,
    });

    // 6. Mecánica 11 — Estudio de Captura, Recorte y Anotación Visual para IA
    this.captureStudio = new CaptureAnnotateStudio({
      canvasEngine: this.canvasEngine,
      store: this.store,
      onToast: (msg) => this.showToast(msg),
    });

    this._bindGlobalControls();
    this.canvasEngine.setPaperConfig({
      paperId: this.sheetPrefs.paperId || "paper-blank",
      paperSpacing: this.sheetPrefs.paperSpacing || 28,
      paperOpacity: this.sheetPrefs.paperOpacity || 1.0,
      showMarginLine: Boolean(this.sheetPrefs.showMarginLine),
      zoomLocked: Boolean(this.sheetPrefs.zoomLocked),
    });
    this.selectPenById(this.sheetPrefs.lastPenId || "graphite-mid");
    this.renderTopDropdownBar();
    window.__SPEN_LAB__ = this;
  }

  _getMergedPenProfile(penId) {
    const base = getPenProfile(penId);
    const saved = this.penProfiles[base.id] || {};
    return {
      penId: base.id,
      size: typeof saved.size === "number" ? saved.size : base.baseSize,
      color: saved.color || (base.family === "highlighter" ? "#fde047" : base.defaultColor || "#14181f"),
      opacity: typeof saved.opacity === "number" ? saved.opacity : base.opacity,
      pressureInfluence: typeof saved.pressureInfluence === "number" ? saved.pressureInfluence : base.pressureInfluence,
      smoothing: typeof saved.smoothing === "number" ? saved.smoothing : base.smoothing,
      taper: typeof saved.taper === "number" ? saved.taper : (base.taperEnd ?? 0.4),
      velocityThinning: typeof saved.velocityThinning === "number" ? saved.velocityThinning : base.velocityThinning,
      grain: typeof saved.grain === "number" ? saved.grain : base.grain,
      straightLock: typeof saved.straightLock === "boolean" ? saved.straightLock : Boolean(base.straightLock),
    };
  }

  _rememberActivePenPatch(patch, persist = true) {
    const id = this.canvasEngine.penId;
    const prev = this._getMergedPenProfile(id);
    this.penProfiles[id] = { ...prev, ...patch };
    if (persist) safeWriteJson(LS_PROFILES_KEY, this.penProfiles);
  }

  saveCurrentPenAsFavorite() {
    const prof = getPenProfile(this.canvasEngine.penId);
    const st = this.getMenuState();
    const tag = getPenShortTag(prof.id);
    const name = `${tag} ${st.size.toFixed(1)}`;
    const item = {
      id: `fav_${Date.now().toString(36)}`,
      name,
      penId: prof.id,
      color: st.color,
      size: Number(st.size.toFixed(1)),
      pressureInfluence: st.pressureInfluence,
      smoothing: st.smoothing,
      taper: st.taper,
      grain: st.grain,
      opacity: st.opacity,
      velocityThinning: this.canvasEngine.customParams.velocityThinning ?? prof.velocityThinning,
    };
    this.favorites = [item, ...this.favorites.filter((f) => f.name !== name || f.color !== st.color)].slice(0, 8);
    this.activeFavId = item.id;
    safeWriteJson(LS_FAVS_KEY, this.favorites);
    this.syncMenusState();
    this.showToast(`⭐ Guardado: ${name}`);
  }

  loadFavoriteById(favId) {
    const fav = this.favorites.find((f) => f.id === favId);
    if (!fav) return;
    this.activeFavId = fav.id;
    this.penProfiles[fav.penId] = {
      ...this._getMergedPenProfile(fav.penId),
      size: fav.size,
      color: fav.color,
      pressureInfluence: fav.pressureInfluence,
      smoothing: fav.smoothing,
      taper: fav.taper,
      grain: typeof fav.grain === "number" ? fav.grain : getPenProfile(fav.penId).grain,
      opacity: fav.opacity,
      velocityThinning: fav.velocityThinning,
    };
    safeWriteJson(LS_PROFILES_KEY, this.penProfiles);
    this.selectPenById(fav.penId);
    this.showToast(`⭐ ${fav.name} cargado`);
  }

  deleteFavoriteById(favId) {
    this.favorites = this.favorites.filter((f) => f.id !== favId);
    if (this.activeFavId === favId) this.activeFavId = null;
    safeWriteJson(LS_FAVS_KEY, this.favorites);
    this.syncMenusState();
  }

  resetCurrentPenToDefault() {
    const id = this.canvasEngine.penId;
    delete this.penProfiles[id];
    safeWriteJson(LS_PROFILES_KEY, this.penProfiles);
    this.activeFavId = null;
    this.selectPenById(id);
    this.showToast(`↺ ${getPenProfile(id).label} restaurado`);
  }

  getMenuState() {
    const prof = getPenProfile(this.canvasEngine.penId);
    return {
      penId: this.canvasEngine.penId,
      color: this.canvasEngine.color,
      size: this.canvasEngine.size,
      eraserSize: this.canvasEngine.eraserSize,
      eraseHighlighterOnly: this.canvasEngine.eraseHighlighterOnly,
      toolMode: this.canvasEngine.toolMode,
      shapeType: this.canvasEngine.shapeType,
      rulerActive: this.canvasEngine.ruler.active,
      paperId: this.canvasEngine.paperId,
      paperSpacing: this.canvasEngine.paperSpacing,
      paperOpacity: this.canvasEngine.paperOpacity,
      showMarginLine: this.canvasEngine.showMarginLine,
      zoomLocked: this.canvasEngine.zoomLocked,
      pressureInfluence: this.canvasEngine.customParams.pressureInfluence ?? prof.pressureInfluence,
      smoothing: this.canvasEngine.customParams.smoothing ?? prof.smoothing,
      taper: this.canvasEngine.customParams.taper ?? prof.taperEnd ?? 0.4,
      grain: this.canvasEngine.customParams.grain ?? prof.grain ?? 0,
      opacity: this.canvasEngine.customParams.opacity ?? prof.opacity ?? 0.98,
      straightLock: Boolean(this.canvasEngine.customParams.straightLock),
      popupTriggerMode: this.canvasEngine.popupTriggerMode,
      barrelAction: this.canvasEngine.barrelAction || "popup",
      tripleTapPreset: this.canvasEngine.tripleTapPreset || "balanced",
      popupLayoutMode: this.sheetPrefs.popupLayoutMode || "express",
      showAllPens: Boolean(this.sheetPrefs.showAllPens),
      tapDebugEnabled: this.tapDebugEnabled,
      holdToSnap: this.canvasEngine.holdToSnap,
      handedness: this.spenEngine.handedness,
      zoom: this.canvasEngine.camera.zoom,
      atOrigin: this.canvasEngine.isNearOrigin(),
      canUndo: this.canvasEngine.undoStack.length > 0,
      canRedo: this.canvasEngine.redoStack.length > 0,
      favorites: this.favorites,
      activeFavId: this.activeFavId,
      penProfiles: this.penProfiles,
    };
  }

  syncLiveSliders() {
    const st = this.getMenuState();
    const panelEl = document.getElementById("top-dd-panel");
    syncLiveSliderReadouts(panelEl, st);
    const barDot = document.querySelector("#top-dd-bar .qp2-sz-dot");
    if (barDot) {
      const dotPx = Math.max(4, Math.min(15, Math.round(st.size * 3.4)));
      barDot.style.width = `${dotPx}px`;
      barDot.style.height = `${dotPx}px`;
    }
    const barSzLbl = document.querySelector('#top-dd-bar [data-top-tab="size"] > span:nth-of-type(2)');
    if (barSzLbl) barSzLbl.textContent = st.size.toFixed(1);
    const activePenSz = document.querySelector(`#top-dd-panel [data-pick-pen="${st.penId}"] .qp2-pen-sz`);
    if (activePenSz) activePenSz.textContent = st.size.toFixed(1);
    if (this.quickPopup) this.quickPopup.syncState(st, { liveSlider: true });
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
    const dotPx = Math.max(4, Math.min(15, Math.round(st.size * 3.4)));
    const isDraw = st.toolMode === "draw";
    const isEraser = st.toolMode === "eraser-stroke" || st.toolMode === "eraser-area";
    const isHlActive = st.penId === "highlighter";

    // Tus 4 lápices clave directo en 1 toque (+ el lápiz extra activo si elegiste uno de "Ver todos")
    const dockPenIds = CORE_PEN_IDS.includes(st.penId) ? CORE_PEN_IDS : [...CORE_PEN_IDS, st.penId];
    const quickPensHtml = dockPenIds
      .map((pid) => {
        const prof = getPenProfile(pid);
        const mem = st.penProfiles?.[pid];
        const col = prof.family === "highlighter" ? (mem?.color || "#fde047") : (mem?.color || prof.defaultColor || "#14181f");
        const isSel = isDraw && st.penId === pid;
        return `<button type="button" class="top-qpen ${isSel ? "is-selected" : ""} ${isSel && this.topOpenTab === "pens" ? "is-open" : ""}" data-top-qpen="${pid}" title="${isSel ? `Ajustar ${prof.label}` : `Cambiar a ${prof.label} en 1 toque`}">
          ${renderPenIllustrationSvg(pid, col, 22)}
          <span>${getPenShortTag(pid)}</span>
        </button>`;
      })
      .join("");

    // 4 colores rápidos sensibles al contexto (tinta vs pastel si estás en Destacador!)
    const baseDark = st.penId === "graphite-mid" ? "#333942" : "#14181f";
    const quickColors = isHlActive
      ? [
          { hex: "#fde047", label: "Amarillo" },
          { hex: "#6ee7b7", label: "Menta" },
          { hex: "#fda4af", label: "Coral" },
          { hex: "#93c5fd", label: "Celeste" },
        ]
      : [
          { hex: baseDark, label: st.penId === "graphite-mid" ? "Grafito" : "Negro" },
          { hex: "#155e8a", label: "Azul" },
          { hex: "#0f766e", label: "Verde" },
          { hex: "#c82829", label: "Rojo" },
        ];

    const quickColorsHtml = quickColors
      .map((c) => {
        const sel = st.color.toLowerCase() === c.hex.toLowerCase();
        return `<button type="button" class="top-qcol ${sel ? "is-selected" : ""}" data-top-qcol="${c.hex}" style="--sw:${c.hex};" title="${c.label} (1 toque)"></button>`;
      })
      .join("");

    barEl.innerHTML = `
      <div class="top-qpen-group" role="group" aria-label="Tus 4 lápices rápidos">
        ${quickPensHtml}
        <button type="button" class="top-qpen-more ${this.topOpenTab === "pens" ? "is-open" : ""}" data-top-tab="pens" data-top-caret="pens" title="Ajustes de lápiz, favoritos y ver todos (9)">▾</button>
      </div>
      <button type="button" class="qp2-tab ${isEraser ? "is-tool-active" : ""} ${this.topOpenTab === "eraser" ? "is-open" : ""}" data-top-tab="eraser" title="${isEraser ? "Ajustar tamaño y modo de goma" : "Cambiar a goma en 1 toque"}">
        ${renderEraserIllustrationSvg(19)}
        <span>Goma</span><em class="qp2-caret" data-top-caret="eraser">▾</em>
      </button>
      <span class="top-dd-sep"></span>
      <div class="top-qcol-group" role="group" aria-label="Colores rápidos 1 toque">
        ${quickColorsHtml}
        <button type="button" class="top-qcol-more ${this.topOpenTab === "colors" ? "is-open" : ""}" data-top-tab="colors" title="Más colores (10 tonos)">
          <span class="top-qcol-more-dot" style="background:${st.color};"></span><em>▾</em>
        </button>
      </div>
      <button type="button" class="qp2-tab ${this.topOpenTab === "size" ? "is-open" : ""}" data-top-tab="size" title="Grosor del lápiz actual">
        <span class="qp2-sz-dot" style="width:${dotPx}px;height:${dotPx}px;background:${st.color};"></span>
        <span>${st.size.toFixed(1)}</span><em>▾</em>
      </button>
      <button type="button" class="qp2-tab ${st.toolMode === "shape" ? "is-tool-active" : ""} ${this.topOpenTab === "shapes" ? "is-open" : ""}" data-top-tab="shapes" title="Líneas, formas y regla">
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="9" width="7" height="7" rx="1.2"/><circle cx="13.5" cy="6.5" r="3.5"/><path d="M11.5 16L17 10.5" stroke-linecap="round"/></svg>
        <span>Formas</span><em>▾</em>
      </button>
      <button type="button" class="qp2-tab ${this.topOpenTab === "sheet" ? "is-open" : ""}" data-top-tab="sheet" title="Hoja, guías, zoom y S-Pen">
        <span>Hoja</span><em>▾</em>
      </button>
      <span class="top-dd-sep"></span>
      <button type="button" class="mini-icon-btn" data-top-act="undo" ${st.canUndo ? "" : "disabled"} title="Deshacer (2 dedos / Ctrl+Z)">↶</button>
      <button type="button" class="mini-icon-btn" data-top-act="redo" ${st.canRedo ? "" : "disabled"} title="Rehacer (3 dedos / Ctrl+Y)">↷</button>
      <button type="button" class="mini-zoom-btn ${st.atOrigin ? "" : "is-away"}" data-top-act="zoom-reset" title="Volver al inicio (arriba-izquierda) · 100%">${st.zoomLocked ? "🔒 " : st.atOrigin ? "" : "↖ "}${Math.round(st.zoom * 100)}%</button>
      <button type="button" class="mini-ai-btn" data-top-act="copy-ai" title="Copiar hoja HD al portapapeles para la IA">📋 IA</button>
      <button type="button" class="mini-cap-btn" data-top-act="capture-annotate" title="Capturar, recortar y señalar Bueno / Error / Idea para la IA">📸 Anotar</button>
    `;

    // 1-tap direct pen switcher (2nd tap on already-active pen toggles its sliders panel!)
    barEl.querySelectorAll("[data-top-qpen]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.quickPopup.close();
        const pid = btn.dataset.topQpen;
        const alreadyActive = this.canvasEngine.toolMode === "draw" && this.canvasEngine.penId === pid;
        if (alreadyActive) {
          this.topOpenTab = this.topOpenTab === "pens" ? null : "pens";
          this.renderTopDropdownBar();
        } else {
          this.topOpenTab = null;
          this.activeFavId = null;
          this.selectPenById(pid);
        }
      });
    });

    // 1-tap direct quick color switcher (also returns from Goma straight to writing!)
    barEl.querySelectorAll("[data-top-qcol]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.quickPopup.close();
        this.topOpenTab = null;
        this.menuCallbacks.onSelectColor(btn.dataset.topQcol);
      });
    });

    barEl.querySelectorAll("[data-top-tab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.quickPopup.close();
        const t = btn.dataset.topTab;
        const clickedCaret = Boolean(e.target.closest("[data-top-caret]"));
        const curMode = this.canvasEngine.toolMode;
        const curIsEraser = curMode === "eraser-stroke" || curMode === "eraser-area";

        // Cambio en 1 toque Lápiz ↔ Goma sin quedar atrapado en el desplegable!
        if (t === "pens" && curMode !== "draw" && !clickedCaret) {
          this.topOpenTab = null;
          this.canvasEngine.setPenConfig({ toolMode: "draw" });
          return;
        }
        if (t === "eraser" && !curIsEraser && !clickedCaret) {
          this.topOpenTab = null;
          this.canvasEngine.setPenConfig({ toolMode: this.lastEraserMode || "eraser-stroke" });
          return;
        }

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
        else if (a === "capture-annotate") this.openCaptureStudio();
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
      bindDropdownPanelEvents(panelEl, this.menuCallbacks, () => this.closeTopDropdown(), { autoCloseOnPen: false });
    } else {
      panelEl.hidden = true;
      panelEl.innerHTML = "";
    }
  }

  selectPenById(penId) {
    const cfg = this._getMergedPenProfile(penId);
    this.sheetPrefs.lastPenId = cfg.penId;
    safeWriteJson(LS_SHEET_KEY, this.sheetPrefs);
    this.canvasEngine.setPenConfig({
      penId: cfg.penId,
      size: cfg.size,
      color: cfg.color,
      toolMode: "draw",
      customParams: {
        opacity: cfg.opacity,
        pressureInfluence: cfg.pressureInfluence,
        grain: cfg.grain,
        smoothing: cfg.smoothing,
        taper: cfg.taper,
        velocityThinning: cfg.velocityThinning,
        straightLock: cfg.straightLock,
      },
    });
  }

  showTapPulse({ count, x, y } = {}) {
    let el = document.getElementById("tap-pulse-ring");
    if (!el) {
      el = document.createElement("div");
      el.id = "tap-pulse-ring";
      el.className = "tap-pulse-ring";
      document.body.appendChild(el);
    }
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    el.hidden = false;
    el.classList.remove("is-pop", "is-burst");
    void el.offsetWidth;
    if (count === 3) {
      el.textContent = "✓";
      el.classList.add("is-burst");
      if (this._tapPulseTimer) clearTimeout(this._tapPulseTimer);
      this._tapPulseTimer = setTimeout(() => {
        el.hidden = true;
      }, 340);
      return;
    }
    el.textContent = `${count}/3`;
    el.classList.add("is-pop");
    if (this._tapPulseTimer) clearTimeout(this._tapPulseTimer);
    this._tapPulseTimer = setTimeout(() => {
      el.hidden = true;
    }, 520);
  }

  async runTripleTapSimTest() {
    this.closeTopDropdown();
    this.showToast("▶ S-Pen Simulado probando 10 escenarios de 3 toques universales...");
    const report = await this.simulator.runTripleTapBenchmark();
    if (!report) return null;
    this.latestTripleTapReport = report;

    let card = document.getElementById("sim-3tap-report");
    if (!card) {
      card = document.createElement("aside");
      card.id = "sim-3tap-report";
      card.className = "sim-3tap-report";
      document.body.appendChild(card);
    }
    card.hidden = false;
    card.innerHTML = `
      <div class="sim-3tap-head">
        <strong>🧪 Auditoría S-Pen · 3 Toques Universales (${report.passed}/${report.total})</strong>
        <button type="button" class="mini-icon-btn" id="btn-close-3tap-report" title="Cerrar">✕</button>
      </div>
      <ul class="sim-3tap-list">
        ${report.results
          .map(
            (r) => `<li class="${r.pass ? "is-pass" : "is-fail"}"><span>${r.pass ? "✓" : "✕"} <b>${r.id}</b> ${r.name}</span><small>${r.detail}</small></li>`
          )
          .join("")}
      </ul>`;
    const closeBtn = card.querySelector("#btn-close-3tap-report");
    if (closeBtn) closeBtn.addEventListener("click", () => { card.hidden = true; });
    this.showToast(`✓ Test S-Pen 3-Toques: ${report.passed}/${report.total} pruebas aprobadas`);
    return report;
  }

  recordTapDebug(ev) {
    const line = `[${ev.toolMode}|${ev.pointerType || "?"}] ${ev.status}${ev.dur != null ? ` (${ev.dur}ms, ${ev.moveDist ?? 0}px)` : ""}`;
    this.tapDebugLog.unshift(line);
    if (this.tapDebugLog.length > 8) this.tapDebugLog.length = 8;
    if (this.tapDebugEnabled) this.renderTapDebugHud();
  }

  renderTapDebugHud() {
    let hud = document.getElementById("tap-debug-hud");
    if (!this.tapDebugEnabled) {
      if (hud) hud.hidden = true;
      return;
    }
    if (!hud) {
      hud = document.createElement("aside");
      hud.id = "tap-debug-hud";
      hud.className = "tap-debug-hud";
      document.body.appendChild(hud);
    }
    hud.hidden = false;
    hud.innerHTML = `
      <div class="sim-3tap-head">
        <strong>🔬 Diagnóstico 3x (v16 · ${this.canvasEngine.toolMode})</strong>
        <div class="qp2-head-actions">
          <button type="button" class="qp2-mini-pill is-save" id="btn-copy-tap-log">📋 Copiar log</button>
          <button type="button" class="mini-icon-btn" id="btn-close-tap-hud">✕</button>
        </div>
      </div>
      <div class="tap-debug-lines">
        ${this.tapDebugLog.length === 0 ? "<span>Toca 3 veces la pantalla en Goma o Formas para ver cada evento en vivo...</span>" : this.tapDebugLog.map((l) => `<div>${l}</div>`).join("")}
      </div>`;
    hud.querySelector("#btn-copy-tap-log")?.addEventListener("click", async () => {
      const txt = `S-Pen Lab v16 | tool=${this.canvasEngine.toolMode} | preset=${this.canvasEngine.tripleTapPreset}\n` + this.tapDebugLog.join("\n");
      try {
        await navigator.clipboard.writeText(txt);
        this.showToast("📋 Log de toques copiado — pégalo en el chat");
      } catch {
        this.showToast("Log listo en pantalla");
      }
    });
    hud.querySelector("#btn-close-tap-hud")?.addEventListener("click", () => {
      this.tapDebugEnabled = false;
      hud.hidden = true;
      this.syncMenusState();
    });
  }

  openCaptureStudio({ autoCaptureSheet = true } = {}) {
    this.closeTopDropdown();
    this.quickPopup.close();
    if (this.captureStudio) {
      this.captureStudio.open({ autoCaptureSheet });
    }
  }

  resetBlankSheet() {
    this.canvasEngine.clearAll();
    this.canvasEngine.resetView();
    this.scheduleAutosave();
    this.showToast("📄 Hoja limpia en Inicio (0,0)");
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

    // Pegar cualquier captura con Ctrl+V abre directo el Estudio de Recorte y Anotación IA!
    window.addEventListener("paste", (e) => {
      if (this.captureStudio?.visible) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            this.openCaptureStudio({ autoCaptureSheet: false });
            this.captureStudio.loadImageFromBlob(blob, "Captura pegada");
            return;
          }
        }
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
      if (this.captureStudio?.visible) {
        if (e.key === "Escape") {
          e.preventDefault();
          this.captureStudio.close();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          this.captureStudio.undoAnnotation();
        }
        return;
      }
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
