/**
 * S-Pen Notes Lab — Orquestador Principal V2
 * Hoja en Blanco Infinita + Barra Derecha Única Colapsable + Ventana Emergente Hover 2s (Air View)
 * + Lápices y Goma Visuales Reales + Sin "Tachar para borrar" + Exportación HD Auto-Encuadre para IA
 */

import { StylusPhysicsEngine } from "./mecanicas/01-spen-fisica/spen-physics-engine.mjs?v=3";
import { InfiniteVectorCanvas, PAPER_BACKGROUNDS } from "./mecanicas/02-hoja-infinita/infinite-canvas.mjs?v=3";
import {
  DEFAULT_FAVORITE_PRESETS,
  PEN_CATALOG,
  SEMANTIC_COLORS,
  getPenProfile,
  getSemanticRoleForColor,
} from "./mecanicas/03-motor-lapices/pen-engine.mjs?v=3";
import {
  HandSafeQuickPopup,
  getPenShortTag,
  renderEraserIllustrationSvg,
  renderPenIllustrationSvg,
} from "./mecanicas/04-popup-rapido-spen/hand-safe-popup.mjs?v=3";
import {
  LabNotebookStore,
  analyzeInkForAI,
  copyDataUrlToClipboard,
  copyTextToClipboard,
  renderVectorCropToDataUrl,
  triggerDownload,
} from "./mecanicas/05-recorte-ia-export/ai-ink-bridge.mjs?v=3";
import { SPenWritingSimulator } from "./mecanicas/06-simulador-spen/spen-writing-simulator.mjs?v=3";
import { runFull10MechanicsAudit } from "./mecanicas/10-auditoria-integral/mechanics-audit.mjs?v=3";

const MY_PEN_KEY = "spen_notes_lab_my_pen_v2";
const POPUP_PREFS_KEY = "spen_notes_lab_popup_prefs_v2";
const RING_CIRC = 131.95;

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, obj) {
  try {
    localStorage.setItem(key, JSON.stringify(obj));
  } catch {}
}

class SPenNotesLabApp {
  constructor() {
    this.favorites = structuredClone(DEFAULT_FAVORITE_PRESETS);
    this.store = new LabNotebookStore();
    this.latestAICapture = null;
    this.lastCursor = { x: window.innerWidth * 0.42, y: window.innerHeight * 0.5 };
    this._saveTimer = null;
    this._lastUiKey = "";
    this.activeRightTab = "studio";
    this.sidebarCollapsed = false;

    this.popupPrefs = loadJson(POPUP_PREFS_KEY, {
      hoverEnabled: true,
      dwellMs: 2000,
      variant: "A",
      enabledTabs: { pens: true, eraser: true, size: true, colors: true, shapes: true },
    });

    // 1. Physics Engine (M01 — 4096-Level Samsung EMR + Zero-Lag OneEuroFilter)
    this.spenEngine = new StylusPhysicsEngine({
      enabled: true,
      mode: "handwriting",
      pressurePreset: "samsung-natural",
      handedness: "right",
      palmRejectionEnabled: true,
      stabilizerEnabled: true,
    });

    // 2. Infinite Blank Vector Canvas (M02 + M03 + M08 + M09 + Hover Air View 2s)
    const canvasEl = document.getElementById("infinite-canvas");
    this.canvasEngine = new InfiniteVectorCanvas(canvasEl, {
      spenEngine: this.spenEngine,
      onStrokeAdded: () => this.scheduleAutosave(),
      onStateChange: (st) => this.syncUiFromCanvas(st),
      onQuickPopupRequest: (cx, cy, src) => this.quickPopup.openAt(cx, cy, src),
      onHoverDwell: (d) => this.updateAirViewRing(d),
      isPopupOpen: () => Boolean(this.quickPopup && this.quickPopup.visible),
      onTapeToggled: (tape) => {
        this.showToast(tape.revealed ? "👁 Cinta revelada" : "▦ Cinta oculta");
      },
      onTelemetry: (t) => {
        if (t.palmRejected) {
          this.showToast(`✋ Palma rechazada (${t.reason})`);
          this.updateStatusDock();
        }
        if (typeof t.rawPressure === "number") {
          const meter = document.getElementById("pc-live-level");
          if (meter) meter.textContent = `${t.level4096 ?? Math.round(t.rawPressure * 4096)} / 4096`;
        }
      },
    });
    this.canvasEngine.hoverPopupEnabled = Boolean(this.popupPrefs.hoverEnabled);
    this.canvasEngine.hoverDwellMs = Number(this.popupPrefs.dwellMs) || 2000;

    this.canvasEngine.onCropFinished = (worldRect) => {
      this.captureForAI(worldRect, "Recorte libre", { openDrawer: true });
    };

    // 3. Nueva Ventana Emergente Rectangular (M04 v2 — Hover 2s sin presionar + Lápices/Goma reales)
    this.quickPopup = new HandSafeQuickPopup({
      spenEngine: this.spenEngine,
      favorites: this.favorites,
      onSelectPen: (penId) => this.selectPenById(penId),
      onSelectFavorite: (fav) => this.selectPenById(fav.penId, fav.color, fav.size),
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
        if (tool === "crop") {
          this.enterCropMode();
        } else {
          this.canvasEngine.setPenConfig({ toolMode: tool, shapeType: shape || this.canvasEngine.shapeType });
        }
      },
      onAction: (act) => {
        if (act === "undo") this.canvasEngine.undo();
        else if (act === "toggle-ruler") this.togglePrecisionRuler();
      },
    });
    this.quickPopup.setCustomization({
      variant: this.popupPrefs.variant,
      enabledTabs: this.popupPrefs.enabledTabs,
    });

    // 4. Live S-Pen Simulator & Auditor (M06 + M10)
    this.simulator = new SPenWritingSimulator({
      canvasEngine: this.canvasEngine,
      spenEngine: this.spenEngine,
      quickPopup: this.quickPopup,
      onRunCropAI: (rect, opts) => this.captureForAI(rect, "Demo S-Pen AI-Ready", opts || { openDrawer: false }),
      onAuditLog: (msg, level) => this.appendAuditLog(msg, level),
      onVisualUpdate: (v) => this.updateSimTelemetry(v),
      onPalmAudit: () => this.updateStatusDock(),
    });
    this.simulator.speedMultiplier = 2;

    this._renderEraserButtonsIcons();
    this._bindDomControls();
    this._renderPenLabCatalog();
    this._renderSemanticColors();
    this._renderPaperPicker();
    this._renderSavedCrops();
    this._syncPopupCustomizationUi();
    this._applySavedMyPen();
    this._hydrateNotebook();

    window.__SPEN_LAB__ = this;
  }

  _renderEraserButtonsIcons() {
    const e1 = document.getElementById("rsb-er-icon-1");
    const e2 = document.getElementById("rsb-er-icon-2");
    if (e1) e1.innerHTML = renderEraserIllustrationSvg(18);
    if (e2) e2.innerHTML = `<span class="qp2-er-prec-icon" style="width:16px;height:16px;border-width:1.5px;"><span style="width:5px;height:5px;"></span></span>`;
  }

  _applySavedMyPen() {
    const saved = loadJson(MY_PEN_KEY, null);
    if (saved && saved.penId) {
      this.canvasEngine.setPenConfig({
        penId: saved.penId,
        color: saved.color || "#14181f",
        size: saved.size || 2.6,
        toolMode: "draw",
        customParams: saved.customParams || {},
      });
      if (saved.pressurePreset) {
        this.spenEngine.setPressurePreset(saved.pressurePreset);
        document.querySelectorAll("#seg-pressure-preset button").forEach((b) => {
          b.classList.toggle("is-active", b.dataset.preset === saved.pressurePreset);
        });
      }
    } else {
      // Arranca por defecto con Pluma Fuente limpia para que pruebe su trazo al instante
      this.selectPenById("fountain", "#14181f", 2.6);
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

  switchRightTab(tab) {
    this.activeRightTab = tab;
    if (tab !== "sim" && !this.simulator.running) this.simulator.hideVisual();
    if (this.sidebarCollapsed) this.setSidebarCollapsed(false);
    document.querySelectorAll("[data-rsb-tab]").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.rsbTab === tab);
    });
    document.getElementById("rsb-pane-studio").hidden = tab !== "studio";
    document.getElementById("rsb-pane-ai").hidden = tab !== "ai";
    document.getElementById("rsb-pane-sim").hidden = tab !== "sim";
    if (tab === "ai") this.refreshLiveAIAnalysis();
  }

  setSidebarCollapsed(collapsed) {
    this.sidebarCollapsed = Boolean(collapsed);
    document.getElementById("right-studio-bar").classList.toggle("is-collapsed", this.sidebarCollapsed);
    const btn = document.getElementById("studio-toggle-btn");
    btn.classList.toggle("is-collapsed", this.sidebarCollapsed);
    document.getElementById("studio-toggle-icon").textContent = this.sidebarCollapsed ? "◂" : "▸";
    document.getElementById("studio-toggle-label").textContent = this.sidebarCollapsed ? "Barra" : "Ocultar";
  }

  async _hydrateNotebook() {
    const saved = await this.store.loadNotebook("main_notebook");
    if (saved && Array.isArray(saved.strokes) && saved.strokes.length > 0) {
      document.getElementById("doc-title").value = saved.title || "Mi Pluma & Apuntes";
      this.canvasEngine.strokes = saved.strokes;
      // Mantener hoja en blanco limpia si tenía el punteado antiguo o restaurar si eligió otra
      if (saved.paperId && PAPER_BACKGROUNDS.some((p) => p.id === saved.paperId)) {
        this.canvasEngine.setPaper(saved.paperId);
      }
      this.canvasEngine.markStaticDirty();
      this.canvasEngine.requestRender();
      this.canvasEngine._emitState();
      this.refreshLiveAIAnalysis();
      document.getElementById("status-save").textContent = "Cuaderno restaurado";
    }
  }

  scheduleAutosave() {
    document.getElementById("status-save").textContent = "Guardando…";
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(async () => {
      const title = document.getElementById("doc-title").value.trim() || "Mi Pluma & Apuntes";
      await this.store.saveNotebook({
        id: "main_notebook",
        title,
        paperId: this.canvasEngine.paperId,
        strokes: this.canvasEngine.strokes,
      });
      document.getElementById("status-save").textContent = `Guardado ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
      if (this.activeRightTab === "ai") this.refreshLiveAIAnalysis();
    }, 450);
  }

  _syncPopupCustomizationUi() {
    document.getElementById("chk-hover-popup").checked = Boolean(this.popupPrefs.hoverEnabled);
    document.querySelectorAll("#seg-hover-ms button").forEach((b) => {
      b.classList.toggle("is-active", Number(b.dataset.ms) === Number(this.popupPrefs.dwellMs));
    });
    document.querySelectorAll("#seg-popup-variant button").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.variant === this.popupPrefs.variant);
    });
    document.querySelectorAll("[data-pop-tab]").forEach((cb) => {
      cb.checked = Boolean(this.popupPrefs.enabledTabs[cb.dataset.popTab]);
    });
  }

  _bindDomControls() {
    document.addEventListener("pointermove", (e) => {
      if (e.target && e.target.id === "infinite-canvas") {
        this.lastCursor = { x: e.clientX, y: e.clientY };
        const simPaneVisible = !document.getElementById("rsb-pane-sim").hidden && !this.sidebarCollapsed;
        if (!this.simulator.running && simPaneVisible && this.simulator.showVisualRig) {
          const isDown = (e.buttons & 1) !== 0;
          const hand = this.spenEngine.handedness === "left" ? "left" : "right";
          this.simulator.updateVisualAtClient(e.clientX, e.clientY, {
            phase: isDown ? "contact" : "air-view",
            pressure: isDown ? (e.pointerType === "pen" ? e.pressure : 0.6) : 0,
            tiltX: hand === "left" ? -28 : 28,
            tiltY: 24,
            color: this.canvasEngine.color,
          });
        }
      }
    });

    // Barra derecha toggle y pestañas
    document.getElementById("studio-toggle-btn").addEventListener("click", () => {
      this.setSidebarCollapsed(!this.sidebarCollapsed);
    });
    document.querySelectorAll("[data-rsb-tab]").forEach((btn) => {
      btn.addEventListener("click", () => this.switchRightTab(btn.dataset.rsbTab));
    });

    // Rincón discreto inferior izquierdo
    document.getElementById("btn-open-popup-mini").addEventListener("click", (e) => {
      e.stopPropagation();
      this.quickPopup.toggleAt(
        Math.min(this.lastCursor.x || window.innerWidth * 0.42, window.innerWidth - 340),
        Math.min(this.lastCursor.y || window.innerHeight * 0.52, window.innerHeight - 140),
        "mini-button"
      );
    });
    document.getElementById("btn-blank-sheet-now").addEventListener("click", () => {
      this.canvasEngine.clearAll();
      this.canvasEngine.setPaper("paper-blank");
      this._renderPaperPicker();
      this.scheduleAutosave();
      this.showToast("📄 Hoja en blanco limpia lista");
    });
    document.getElementById("btn-undo").addEventListener("click", () => this.canvasEngine.undo());
    document.getElementById("btn-redo").addEventListener("click", () => this.canvasEngine.redo());
    document.getElementById("btn-zoom-in").addEventListener("click", () => this.canvasEngine.setZoom(this.canvasEngine.camera.zoom * 1.25));
    document.getElementById("btn-zoom-out").addEventListener("click", () => this.canvasEngine.setZoom(this.canvasEngine.camera.zoom / 1.25));
    document.getElementById("btn-zoom-reset").addEventListener("click", () => {
      if (Math.abs(this.canvasEngine.camera.zoom - 1) < 0.05 && this.canvasEngine.strokes.length > 0) {
        this.canvasEngine.fitContentToView();
      } else {
        this.canvasEngine.resetView();
      }
    });
    document.getElementById("btn-open-crop").addEventListener("click", () => this.enterCropMode());
    document.getElementById("btn-quick-ai-copy").addEventListener("click", async () => {
      const cap = this.captureForAI(null, "Apunte HD", { openDrawer: true });
      if (cap) {
        const res = await copyDataUrlToClipboard(cap.dataUrl);
        this.showToast(res.ok ? "📋 PNG HD copiado al portapapeles — pégalo con Ctrl+V" : "✓ Captura HD lista en pestaña Enviar IA");
      }
    });

    // Gomas y Lazo en barra derecha
    document.getElementById("btn-tool-eraser-stroke").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: "eraser-stroke" });
      this.showToast("Goma por Trazo activa");
    });
    document.getElementById("btn-tool-eraser-area").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: "eraser-area" });
      this.showToast("Goma de Precisión activa");
    });
    document.getElementById("btn-tool-lasso").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: "lasso" });
      this.showToast("Lazo: rodea trazos para mover o cambiar color");
    });

    // Líneas rápidas y Formas
    document.getElementById("btn-mode-draw").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: "draw" });
    });
    document.querySelectorAll("[data-quick-shape]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.canvasEngine.setPenConfig({ toolMode: "shape", shapeType: btn.dataset.quickShape });
      });
    });
    document.getElementById("btn-tool-ruler").addEventListener("click", () => this.togglePrecisionRuler());
    document.getElementById("btn-tool-pan").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: this.canvasEngine.toolMode === "pan" ? "draw" : "pan" });
    });

    // Sliders Mi Pluma Perfecta
    document.getElementById("sl-pen-size").addEventListener("input", (e) => {
      this.canvasEngine.setPenConfig({ size: Number(e.target.value) });
    });
    document.getElementById("sl-pen-pressure").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { pressureInfluence: val } });
      document.getElementById("val-pen-pressure").textContent = `${Math.round(val * 100)}%`;
    });
    document.getElementById("sl-pen-smooth").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { smoothing: val } });
      document.getElementById("val-pen-smooth").textContent = `${Math.round(val * 100)}%`;
    });
    document.getElementById("sl-pen-opacity").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { opacity: val } });
      document.getElementById("val-pen-opacity").textContent = `${Math.round(val * 100)}%`;
    });
    document.getElementById("sl-pen-grain").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { grain: val } });
      document.getElementById("val-pen-grain").textContent = `${Math.round(val * 100)}%`;
    });

    document.querySelectorAll("#seg-pressure-preset button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#seg-pressure-preset button").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        this.spenEngine.setPressurePreset(btn.dataset.preset);
        this.showToast(`Curva EMR 4096: ${btn.textContent}`);
      });
    });

    document.getElementById("btn-save-my-pen").addEventListener("click", () => {
      saveJson(MY_PEN_KEY, {
        penId: this.canvasEngine.penId,
        color: this.canvasEngine.color,
        size: Number(this.canvasEngine.size.toFixed(2)),
        customParams: this.canvasEngine.customParams,
        pressurePreset: this.spenEngine.inkPressureEngine.presetId,
      });
      this.showToast(`★ «Mi Pluma Perfecta» guardada (${getPenProfile(this.canvasEngine.penId).shortLabel} · ${this.canvasEngine.size.toFixed(1)}px)`);
    });

    // Toggles de escritura
    document.getElementById("chk-hold-snap").addEventListener("change", (e) => {
      this.canvasEngine.holdToSnap = e.target.checked;
    });
    document.getElementById("chk-pen-only").addEventListener("change", (e) => {
      this.canvasEngine.penOnlyDraw = e.target.checked;
      this.showToast(e.target.checked ? "Solo lápiz: el dedo mueve la hoja" : "Dedo + Lápiz habilitados");
    });
    document.getElementById("chk-palm-guard").addEventListener("change", (e) => {
      this.spenEngine.palmRejectionEnabled = e.target.checked;
    });

    // Personalización Ventana Emergente (Hover sin tocar)
    document.getElementById("chk-hover-popup").addEventListener("change", (e) => {
      this.popupPrefs.hoverEnabled = e.target.checked;
      this.canvasEngine.hoverPopupEnabled = e.target.checked;
      saveJson(POPUP_PREFS_KEY, this.popupPrefs);
    });
    document.querySelectorAll("#seg-hover-ms button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ms = Number(btn.dataset.ms) || 2000;
        this.popupPrefs.dwellMs = ms;
        this.canvasEngine.hoverDwellMs = ms;
        saveJson(POPUP_PREFS_KEY, this.popupPrefs);
        this._syncPopupCustomizationUi();
        this.showToast(`Hover sin tocar ajustado a ${(ms / 1000).toFixed(1)} s`);
      });
    });
    document.querySelectorAll("#seg-popup-variant button").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.popupPrefs.variant = btn.dataset.variant;
        this.quickPopup.setCustomization({ variant: this.popupPrefs.variant });
        saveJson(POPUP_PREFS_KEY, this.popupPrefs);
        this._syncPopupCustomizationUi();
      });
    });
    document.querySelectorAll("[data-pop-tab]").forEach((cb) => {
      cb.addEventListener("change", () => {
        this.popupPrefs.enabledTabs[cb.dataset.popTab] = cb.checked;
        this.quickPopup.setCustomization({ enabledTabs: this.popupPrefs.enabledTabs });
        saveJson(POPUP_PREFS_KEY, this.popupPrefs);
      });
    });
    document.getElementById("btn-test-popup-now").addEventListener("click", () => {
      this.quickPopup.openAt(Math.min(window.innerWidth * 0.42, window.innerWidth - 360), window.innerHeight * 0.52, "preview");
    });
    document.querySelectorAll("#seg-hand-mode button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#seg-hand-mode button").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const hand = btn.dataset.hand;
        this.spenEngine.setHandedness(hand);
        this.spenEngine.telemetry.tiltX = hand === "left" ? -28 : 28;
        this.showToast(`Modo ${hand === "left" ? "Mano Zurda" : "Mano Diestra"}`);
      });
    });

    document.getElementById("btn-clear-canvas").addEventListener("click", () => {
      this.canvasEngine.clearAll();
      this.scheduleAutosave();
      this.showToast("Hoja en blanco limpiada (↶ para deshacer)");
    });

    // Selection mini bar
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

    // AI Tab Actions
    document.getElementById("btn-ai-crop-area").addEventListener("click", () => this.enterCropMode());
    document.getElementById("btn-ai-capture-all").addEventListener("click", () => this.captureForAI(null, "Apunte HD", { openDrawer: true }));
    document.getElementById("btn-copy-png").addEventListener("click", async () => {
      if (!this.latestAICapture) return;
      const res = await copyDataUrlToClipboard(this.latestAICapture.dataUrl);
      this.showToast(res.ok ? "📋 PNG HD copiado al portapapeles (pega con Ctrl+V)" : `⚠ ${res.reason}`);
    });
    document.getElementById("btn-copy-md").addEventListener("click", async () => {
      if (!this.latestAICapture) return;
      const payload = `${this.latestAICapture.markdown}\n\n\`\`\`json\n${JSON.stringify(this.latestAICapture.packet, null, 2)}\n\`\`\``;
      const res = await copyTextToClipboard(payload);
      this.showToast(res.ok ? "⎘ Mapa estructural AI-Ready copiado" : `⚠ ${res.reason}`);
    });
    document.getElementById("btn-dl-png").addEventListener("click", () => {
      if (!this.latestAICapture) return;
      triggerDownload(`spen-ia-${Date.now()}.png`, this.latestAICapture.dataUrl, true);
    });
    document.getElementById("btn-dl-json").addEventListener("click", () => {
      if (!this.latestAICapture) return;
      triggerDownload(`spen-ia-${Date.now()}.json`, JSON.stringify(this.latestAICapture.packet, null, 2), false);
    });

    // Simulator Tab Actions
    document.querySelectorAll("#seg-sim-speed button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#seg-sim-speed button").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        this.simulator.speedMultiplier = Number(btn.dataset.speed) || 2;
      });
    });
    document.getElementById("chk-sim-rig").addEventListener("change", (e) => this.simulator.setVisualEnabled(e.target.checked));
    document.getElementById("chk-sim-shadow").addEventListener("change", (e) => (this.simulator.showHandShadow = e.target.checked));
    document.getElementById("btn-sim-audit-all").addEventListener("click", async () => {
      const report = await runFull10MechanicsAudit({
        simulator: this.simulator,
        canvasEngine: this.canvasEngine,
        spenEngine: this.spenEngine,
        quickPopup: this.quickPopup,
        onRunCropAI: (rect, opts) => this.captureForAI(rect, "Auditoría 10/10 AI-Ready", opts || { openDrawer: false }),
        onAuditLog: (msg, level) => this.appendAuditLog(msg, level),
      });
      if (report) this.renderAuditScorecard(report);
    });
    document.getElementById("btn-sim-showcase").addEventListener("click", () => this.simulator.runFullShowcase());
    document.getElementById("btn-sim-pressure").addEventListener("click", () => this.simulator.runPressure4096Benchmark());
    document.getElementById("btn-sim-penlab").addEventListener("click", () => this.simulator.runPenLabComparison());
    document.getElementById("btn-sim-palm").addEventListener("click", () => this.simulator.runPalmRejectionAudit());
    document.getElementById("btn-sim-stop").addEventListener("click", () => {
      this.simulator.stop();
      this.simulator.hideVisual();
      this.appendAuditLog("■ Simulación detenida", "info");
    });

    // Atajos de teclado rápidos
    document.addEventListener("keydown", (e) => {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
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
      } else if (e.key.toLowerCase() === "r") {
        this.togglePrecisionRuler();
      }
    });
  }

  togglePrecisionRuler() {
    const active = this.canvasEngine.ruler.toggle(this.canvasEngine.camera.x, this.canvasEngine.camera.y);
    document.getElementById("btn-tool-ruler").classList.toggle("is-active", active);
    this.quickPopup.syncState({ rulerActive: active });
    this.canvasEngine.requestRender();
    this.showToast(active ? "📐 Regla Imantada activa" : "Regla oculta");
  }

  renderAuditScorecard(report) {
    const host = document.getElementById("audit-scorecard");
    if (!host) return;
    const ordered = [...report].sort((a, b) => Number(a.code.slice(1)) - Number(b.code.slice(1)));
    host.innerHTML = ordered
      .map(
        (r) => `
      <div class="score-pill ${r.pass ? "is-pass" : "is-warn"}" title="${r.detail}">
        <strong>${r.code} ${r.pass ? "✓" : "⚠"}</strong>
        <span>${r.name}</span>
      </div>`
      )
      .join("");
  }

  enterCropMode() {
    this.canvasEngine.setPenConfig({ toolMode: "crop" });
    this.showToast("✂ Arrastra sobre la hoja para recortar tu apunte HD");
  }

  captureForAI(worldRect = null, label = "Recorte", { openDrawer = true } = {}) {
    const title = document.getElementById("doc-title").value.trim() || "Mi Pluma & Apuntes";
    const analysis = analyzeInkForAI(this.canvasEngine.strokes, worldRect, `${title} · ${label}`);
    const rendered = renderVectorCropToDataUrl(this.canvasEngine.strokes, worldRect, { mode: "ai-clean", scale: 2.5 });

    this.latestAICapture = {
      id: `crop_${Date.now()}`,
      label,
      createdAt: new Date().toISOString(),
      dataUrl: rendered.dataUrl,
      widthPx: rendered.widthPx,
      heightPx: rendered.heightPx,
      packet: analysis.packet,
      markdown: analysis.markdown,
    };

    this.store.saveCrop({
      id: this.latestAICapture.id,
      label,
      createdAt: this.latestAICapture.createdAt,
      dataUrl: rendered.dataUrl,
      summary: `${analysis.packet.metrics.blocksDetected} bloq. · ${rendered.widthPx}×${rendered.heightPx}px`,
      markdown: analysis.markdown,
      packet: analysis.packet,
    });

    const img = document.getElementById("ai-preview-img");
    img.src = rendered.dataUrl;
    img.hidden = false;
    document.getElementById("ai-preview-empty").hidden = true;
    document.getElementById("ai-preview-meta").textContent = `${label} · ${rendered.widthPx}×${rendered.heightPx}px`;
    document.getElementById("ai-semantic-preview").textContent = analysis.markdown;

    ["btn-copy-png", "btn-copy-md", "btn-dl-png", "btn-dl-json"].forEach((id) => {
      document.getElementById(id).disabled = false;
    });

    this._renderSavedCrops();
    if (openDrawer) {
      this.simulator.hideVisual();
      this.switchRightTab("ai");
    }
    return this.latestAICapture;
  }

  refreshLiveAIAnalysis() {
    const title = document.getElementById("doc-title").value.trim() || "Mi Pluma & Apuntes";
    const analysis = analyzeInkForAI(this.canvasEngine.strokes, null, title);
    document.getElementById("ai-semantic-preview").textContent = analysis.markdown;
  }

  _renderPenLabCatalog() {
    const host = document.getElementById("penlab-catalog");
    if (!host) return;
    host.innerHTML = PEN_CATALOG.map((p) => {
      const active = this.canvasEngine.toolMode === "draw" && this.canvasEngine.penId === p.id;
      const svgCol = p.family === "highlighter" ? "#fde047" : this.canvasEngine.color;
      return `
        <button type="button" class="vpen-btn ${active ? "is-active" : ""}" data-pen-id="${p.id}" title="${p.label}">
          ${renderPenIllustrationSvg(p.id, svgCol, 42)}
          <span>${getPenShortTag(p.id)}</span>
        </button>`;
    }).join("");

    host.querySelectorAll("[data-pen-id]").forEach((btn) => {
      btn.addEventListener("click", () => this.selectPenById(btn.dataset.penId));
    });
  }

  _renderSemanticColors() {
    const host = document.getElementById("penlab-colors");
    if (!host) return;
    host.innerHTML = SEMANTIC_COLORS.map((c) => {
      const active = this.canvasEngine.color.toLowerCase() === c.hex.toLowerCase();
      return `<button type="button" class="rsb-swatch-btn ${active ? "is-active" : ""}" data-hex="${c.hex}" style="background:${c.hex};" title="${c.name}"></button>`;
    }).join("");

    host.querySelectorAll("[data-hex]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.canvasEngine.setPenConfig({
          color: btn.dataset.hex,
          toolMode: this.canvasEngine.toolMode === "shape" ? "shape" : "draw",
        });
      });
    });
  }

  _renderPaperPicker() {
    const host = document.getElementById("paper-picker");
    if (!host) return;
    host.innerHTML = PAPER_BACKGROUNDS.map(
      (p) => `<button type="button" class="paper-btn ${this.canvasEngine.paperId === p.id ? "is-active" : ""}" data-paper="${p.id}">${p.label}</button>`
    ).join("");
    host.querySelectorAll("[data-paper]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.canvasEngine.setPaper(btn.dataset.paper);
        this._renderPaperPicker();
        this.scheduleAutosave();
      });
    });
  }

  _renderSavedCrops() {
    const crops = this.store.listCrops();
    document.getElementById("saved-crops-count").textContent = String(crops.length);
    const host = document.getElementById("saved-crops-list");
    if (crops.length === 0) {
      host.innerHTML = `<div class="ai-empty-state">Todavía no hay recortes guardados.</div>`;
      return;
    }
    host.innerHTML = crops
      .map(
        (c) => `
      <div class="crop-item">
        <img src="${c.dataUrl}" alt="${c.label}" />
        <div class="crop-meta">
          <strong>${c.label}</strong>
          <small>${c.summary}</small>
          <div class="crop-item-actions">
            <button type="button" class="crop-mini-btn" data-crop-copy="${c.id}">📋 Copiar</button>
            <button type="button" class="crop-mini-btn" data-crop-view="${c.id}">Ver</button>
            <button type="button" class="crop-mini-btn" data-crop-del="${c.id}">✕</button>
          </div>
        </div>
      </div>`
      )
      .join("");

    host.querySelectorAll("[data-crop-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const found = crops.find((x) => x.id === btn.dataset.cropCopy);
        if (!found) return;
        const r = await copyDataUrlToClipboard(found.dataUrl);
        this.showToast(r.ok ? "📋 Recorte copiado al portapapeles" : `⚠ ${r.reason}`);
      });
    });
    host.querySelectorAll("[data-crop-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const found = crops.find((x) => x.id === btn.dataset.cropView);
        if (!found) return;
        this.latestAICapture = found;
        const img = document.getElementById("ai-preview-img");
        img.src = found.dataUrl;
        img.hidden = false;
        document.getElementById("ai-preview-empty").hidden = true;
        document.getElementById("ai-preview-meta").textContent = `${found.label} · ${found.summary}`;
        document.getElementById("ai-semantic-preview").textContent = found.markdown || "";
        ["btn-copy-png", "btn-copy-md", "btn-dl-png", "btn-dl-json"].forEach((id) => {
          document.getElementById(id).disabled = false;
        });
      });
    });
    host.querySelectorAll("[data-crop-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.store.deleteCrop(btn.dataset.cropDel);
        this._renderSavedCrops();
      });
    });
  }

  _syncPenLabSliders() {
    const prof = getPenProfile(this.canvasEngine.penId);
    const sz = this.canvasEngine.size;
    const op = this.canvasEngine.customParams.opacity ?? prof.opacity;
    const pr = this.canvasEngine.customParams.pressureInfluence ?? prof.pressureInfluence;
    const gr = this.canvasEngine.customParams.grain ?? prof.grain;
    const sm = this.canvasEngine.customParams.smoothing ?? prof.smoothing;

    document.getElementById("rsb-pen-name").textContent = prof.label;
    document.getElementById("sl-pen-size").value = String(sz);
    document.getElementById("val-pen-size").textContent = `${sz.toFixed(1)} px`;
    document.getElementById("sl-pen-opacity").value = String(Math.round(op * 100));
    document.getElementById("val-pen-opacity").textContent = `${Math.round(op * 100)}%`;
    document.getElementById("sl-pen-pressure").value = String(Math.round(pr * 100));
    document.getElementById("val-pen-pressure").textContent = `${Math.round(pr * 100)}%`;
    document.getElementById("sl-pen-grain").value = String(Math.round(gr * 100));
    document.getElementById("val-pen-grain").textContent = `${Math.round(gr * 100)}%`;
    document.getElementById("sl-pen-smooth").value = String(Math.round(sm * 100));
    document.getElementById("val-pen-smooth").textContent = `${Math.round(sm * 100)}%`;

    const pv = document.getElementById("rsb-preview-path");
    if (pv) {
      pv.setAttribute("stroke", this.canvasEngine.color);
      pv.setAttribute("stroke-width", String(Math.min(18, Math.max(0.8, sz))));
      pv.setAttribute("opacity", String(op));
    }
  }

  syncUiFromCanvas(st) {
    document.getElementById("btn-zoom-reset").textContent = `${Math.round(st.zoom * 100)}%`;
    document.getElementById("btn-undo").disabled = !st.canUndo;
    document.getElementById("btn-redo").disabled = !st.canRedo;

    document.getElementById("btn-tool-eraser-stroke").classList.toggle("is-active", st.toolMode === "eraser-stroke");
    document.getElementById("btn-tool-eraser-area").classList.toggle("is-active", st.toolMode === "eraser-area");
    document.getElementById("btn-tool-lasso").classList.toggle("is-active", st.toolMode === "lasso");
    document.getElementById("btn-mode-draw").classList.toggle("is-active", st.toolMode === "draw");
    document.getElementById("btn-tool-ruler").classList.toggle("is-active", this.canvasEngine.ruler.active);
    document.getElementById("btn-tool-pan").classList.toggle("is-active", st.toolMode === "pan");
    document.getElementById("btn-open-crop").classList.toggle("is-active", st.toolMode === "crop");

    document.querySelectorAll("[data-quick-shape]").forEach((btn) => {
      btn.classList.toggle("is-active", st.toolMode === "shape" && this.canvasEngine.shapeType === btn.dataset.quickShape);
    });

    const canvasEl = document.getElementById("infinite-canvas");
    canvasEl.classList.toggle("cursor-pan", st.toolMode === "pan");
    canvasEl.classList.toggle("cursor-crop", st.toolMode === "crop");

    const selBar = document.getElementById("selection-bar");
    selBar.hidden = st.selectedCount === 0;
    document.getElementById("selection-count").textContent = `${st.selectedCount} trazo${st.selectedCount === 1 ? "" : "s"}`;

    this.quickPopup.syncState({
      penId: st.penId,
      color: st.color,
      size: st.size,
      toolMode: st.toolMode,
      shapeType: this.canvasEngine.shapeType,
      rulerActive: this.canvasEngine.ruler.active,
    });

    const uiKey = `${st.penId}|${st.color}|${st.size.toFixed(2)}|${st.toolMode}`;
    if (this._lastUiKey !== uiKey) {
      this._lastUiKey = uiKey;
      this._renderPenLabCatalog();
      this._renderSemanticColors();
      this._syncPenLabSliders();
    }
    this.updateStatusDock();
  }

  updateStatusDock() {
    const prof = getPenProfile(this.canvasEngine.penId);
    const modeNames = {
      "eraser-stroke": "Goma Trazo",
      "eraser-area": "Goma Precisión",
      lasso: "Lazo",
      pan: "Mover hoja",
      crop: "Recorte IA",
    };
    const shapeNames = { arrow: "Flecha", rect: "Caja", ellipse: "Óvalo", line: "Línea" };
    const modeTag =
      this.canvasEngine.toolMode === "draw"
        ? `${prof.shortLabel} · ${this.canvasEngine.size.toFixed(1)}px`
        : this.canvasEngine.toolMode === "shape"
          ? `Forma: ${shapeNames[this.canvasEngine.shapeType] || this.canvasEngine.shapeType}`
          : modeNames[this.canvasEngine.toolMode] || this.canvasEngine.toolMode;
    document.getElementById("status-pen-pill").textContent = modeTag;
    document.getElementById("status-strokes").textContent = `${this.canvasEngine.strokes.length} trazos`;
    document.getElementById("status-palm").textContent = `Palmas bloq.: ${this.spenEngine.palmGuard.rejectedCount}`;
  }

  updateSimTelemetry(v) {
    document.getElementById("tel-xy").textContent = `${v.clientX}, ${v.clientY}`;
    document.getElementById("tel-press").textContent = v.level4096 ? `${v.level4096}` : `${v.pressurePct}%`;
    document.getElementById("tel-tilt").textContent = `${v.tiltX > 0 ? "+" : ""}${Math.round(v.tiltX)}°, +${Math.round(v.tiltY)}°`;
    document.getElementById("tel-fps").textContent = String(this.canvasEngine.fps || 60);
    if (typeof v.rawPressure === "number") {
      const meter = document.getElementById("pc-live-level");
      if (meter) meter.textContent = `${v.level4096 ?? Math.round(v.rawPressure * 4096)} / 4096`;
    }
  }

  appendAuditLog(text, level = "info") {
    const log = document.getElementById("audit-log");
    const row = document.createElement("div");
    row.className = `audit-entry ${level === "pass" ? "is-pass" : level === "warn" ? "is-warn" : ""}`;
    row.textContent = `[${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}] ${text}`;
    log.prepend(row);
  }

  showToast(msg) {
    const el = document.getElementById("toast-banner");
    el.textContent = msg;
    el.hidden = false;
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2400);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new SPenNotesLabApp();
});
