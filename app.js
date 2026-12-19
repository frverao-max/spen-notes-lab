/**
 * S-Pen Notes Lab — Orquestador Principal Modular
 * Conecta las 6 mecánicas independientes:
 *   01 · Física S-Pen (OneEuroFilter2D, PalmRejectionGuard, HandOcclusionModel)
 *   02 · Hoja Infinita Vectorial (sin pérdida de calidad al hacer zoom)
 *   03 · Motor de Lápices (Grafito 2H/HB/6B, Punta Fina, Pluma Fuente, Caligrafía, Pincel, Destacador)
 *   04 · Ventana Emergente Rápida Hand-Safe (junto a la punta, lado opuesto a la mano)
 *   05 · Infraestructura AI-Ready (Recorte HD limpio + Portapapeles + Grafo Bloques/Flechas + IndexedDB)
 *   06 · Simulador Vivo de Escritura S-Pen + Auto-Auditor
 */

import { StylusPhysicsEngine } from "./mecanicas/01-spen-fisica/spen-physics-engine.mjs";
import { InfiniteVectorCanvas, PAPER_BACKGROUNDS } from "./mecanicas/02-hoja-infinita/infinite-canvas.mjs";
import {
  DEFAULT_FAVORITE_PRESETS,
  PEN_CATALOG,
  SEMANTIC_COLORS,
  getPenProfile,
  getSemanticRoleForColor,
} from "./mecanicas/03-motor-lapices/pen-engine.mjs";
import { HandSafeQuickPopup } from "./mecanicas/04-popup-rapido-spen/hand-safe-popup.mjs";
import {
  LabNotebookStore,
  analyzeInkForAI,
  copyDataUrlToClipboard,
  copyTextToClipboard,
  renderVectorCropToDataUrl,
  triggerDownload,
} from "./mecanicas/05-recorte-ia-export/ai-ink-bridge.mjs";
import { SPenWritingSimulator } from "./mecanicas/06-simulador-spen/spen-writing-simulator.mjs";
import { runFull10MechanicsAudit } from "./mecanicas/10-auditoria-integral/mechanics-audit.mjs";

const FAVORITES_KEY = "spen_notes_lab_favorites_v1";

function loadFavorites() {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return structuredClone(DEFAULT_FAVORITE_PRESETS);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length === 6 ? parsed : structuredClone(DEFAULT_FAVORITE_PRESETS);
  } catch {
    return structuredClone(DEFAULT_FAVORITE_PRESETS);
  }
}

function saveFavorites(list) {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list));
  } catch {}
}

class SPenNotesLabApp {
  constructor() {
    this.favorites = loadFavorites();
    this.activeFavoriteId = this.favorites[0].id;
    this.store = new LabNotebookStore();
    this.latestAICapture = null;
    this.lastCursor = { x: window.innerWidth * 0.52, y: window.innerHeight * 0.52 };
    this._saveTimer = null;

    // 1. Physics Engine (Mecánica 01 — 4096-Level Samsung EMR Handwriting Mode)
    this.spenEngine = new StylusPhysicsEngine({
      enabled: true,
      mode: "handwriting",
      pressurePreset: "samsung-natural",
      handedness: "right",
      palmRejectionEnabled: true,
      stabilizerEnabled: true,
    });

    // 2. Infinite Vector Canvas (Mecánica 02 + 03 + 07 + 08 + 09)
    const canvasEl = document.getElementById("infinite-canvas");
    this.canvasEngine = new InfiniteVectorCanvas(canvasEl, {
      spenEngine: this.spenEngine,
      onStrokeAdded: () => this.scheduleAutosave(),
      onStateChange: (st) => this.syncUiFromCanvas(st),
      onQuickPopupRequest: (cx, cy, src) => this.quickPopup.openAt(cx, cy, src),
      onScribbleErased: (sc) => {
        this.showToast(`⚡ Tachar para borrar (M07): ${sc.targetIds.length} trazo(s) eliminados`);
        this.scheduleAutosave();
      },
      onTapeToggled: (tape) => {
        this.showToast(tape.revealed ? "👁 Cinta revelada (M08)" : "▦ Cinta oculta para repaso (M08)");
      },
      onTelemetry: (t) => {
        if (t.palmRejected) {
          this.showToast(`✋ Palma rechazada (${t.reason})`);
          this.updateStatusDock();
        }
        if (typeof t.rawPressure === "number") {
          this.updatePressureCurveDot(t.rawPressure, t.inkPressure, t.level4096);
        }
      },
    });

    this.canvasEngine.onCropFinished = (worldRect) => {
      this.captureForAI(worldRect, "Recorte libre");
    };

    // 3. Hand-Safe Quick Popup (Mecánica 04)
    this.quickPopup = new HandSafeQuickPopup({
      spenEngine: this.spenEngine,
      favorites: this.favorites,
      onSelectFavorite: (fav) => this.applyFavorite(fav),
      onSelectColor: (hex) => {
        if (this.canvasEngine.selectedIds.size > 0) {
          this.canvasEngine.recolorSelection(hex);
          this.showToast("Color de selección actualizado");
        } else {
          this.canvasEngine.setPenConfig({ color: hex, toolMode: this.canvasEngine.toolMode === "shape" ? "shape" : "draw" });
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
        else if (act === "toggle-ruler") {
          this.togglePrecisionRuler();
          this.quickPopup.close();
        }
      },
    });

    // 4. Live S-Pen Simulator & Auditor (Mecánica 06 + 10)
    this.simulator = new SPenWritingSimulator({
      canvasEngine: this.canvasEngine,
      spenEngine: this.spenEngine,
      quickPopup: this.quickPopup,
      onRunCropAI: (rect, opts) => this.captureForAI(rect, "Demo S-Pen AI-Ready", opts || { openDrawer: true }),
      onAuditLog: (msg, level) => this.appendAuditLog(msg, level),
      onVisualUpdate: (v) => this.updateSimTelemetry(v),
      onPalmAudit: () => this.updateStatusDock(),
    });
    this.simulator.speedMultiplier = 2;

    this._bindDomControls();
    this._renderFavoritesBar();
    this._renderPenLabCatalog();
    this._renderSemanticColors();
    this._renderPaperPicker();
    this._renderSavedCrops();
    this.renderPressureCurveSvg();
    this.applyFavorite(this.favorites[0]);
    this._hydrateNotebook();

    // Expose clean API for automated browser verification & future extensions
    window.__SPEN_LAB__ = this;
  }

  async _hydrateNotebook() {
    const saved = await this.store.loadNotebook("main_notebook");
    if (saved && Array.isArray(saved.strokes) && saved.strokes.length > 0) {
      document.getElementById("doc-title").value = saved.title || "Cuaderno S-Pen Lab";
      this.canvasEngine.strokes = saved.strokes;
      if (saved.paperId) this.canvasEngine.setPaper(saved.paperId);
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
      const title = document.getElementById("doc-title").value.trim() || "Cuaderno S-Pen Lab";
      await this.store.saveNotebook({
        id: "main_notebook",
        title,
        paperId: this.canvasEngine.paperId,
        strokes: this.canvasEngine.strokes,
      });
      document.getElementById("status-save").textContent = `Guardado ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
      this.refreshLiveAIAnalysis();
    }, 450);
  }

  _bindDomControls() {
    // Track cursor for keyboard / thumb-button popup placement + live visual S-Pen follow when simulator rig is active
    document.addEventListener("pointermove", (e) => {
      if (e.target && e.target.id === "infinite-canvas") {
        this.lastCursor = { x: e.clientX, y: e.clientY };
        const simPanelOpen = !document.getElementById("spen-sim-panel").hidden;
        if (!this.simulator.running && simPanelOpen && this.simulator.showVisualRig) {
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

    // Top bar core tools
    document.getElementById("btn-tool-eraser").addEventListener("click", () => {
      const next = this.canvasEngine.toolMode === "eraser-stroke" ? "eraser-area" : "eraser-stroke";
      this.canvasEngine.setPenConfig({ toolMode: next });
      this.showToast(next === "eraser-stroke" ? "Borrador por Trazo completo" : "Borrador de Área (recorte parcial)");
    });
    document.getElementById("btn-tool-lasso").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: "lasso" });
      this.showToast("Lazo: rodea trazos para mover o cambiar color");
    });
    document.getElementById("btn-tool-shape").addEventListener("click", () => {
      const order = ["arrow", "rect", "ellipse", "line"];
      const nextShape =
        this.canvasEngine.toolMode === "shape"
          ? order[(order.indexOf(this.canvasEngine.shapeType) + 1) % order.length]
          : this.canvasEngine.shapeType;
      this.canvasEngine.setPenConfig({ toolMode: "shape", shapeType: nextShape });
      const names = { arrow: "Flecha", rect: "Caja", ellipse: "Óvalo", line: "Línea" };
      this.showToast(`Forma activa: ${names[nextShape]}`);
    });
    document.getElementById("btn-tool-tape").addEventListener("click", () => {
      const next = this.canvasEngine.toolMode === "tape" ? "draw" : "tape";
      this.canvasEngine.setPenConfig({ toolMode: next });
      if (next === "tape") this.showToast("▦ Cinta de Estudio (M08): arrastra para cubrir, 1 toque para revelar");
    });
    document.getElementById("btn-tool-laser").addEventListener("click", () => {
      const next = this.canvasEngine.toolMode === "laser" ? "draw" : "laser";
      this.canvasEngine.setPenConfig({ toolMode: next });
      if (next === "laser") this.showToast("✦ Puntero Láser (M08): trazo luminoso efímero 1.4 s");
    });
    document.getElementById("btn-tool-ruler").addEventListener("click", () => {
      this.togglePrecisionRuler();
    });
    document.getElementById("btn-tool-pan").addEventListener("click", () => {
      this.canvasEngine.setPenConfig({ toolMode: this.canvasEngine.toolMode === "pan" ? "draw" : "pan" });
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

    // Drawers
    document.getElementById("btn-open-penlab").addEventListener("click", () => this.toggleDrawer("drawer-penlab"));
    document.getElementById("btn-open-ai").addEventListener("click", () => {
      this.toggleDrawer("drawer-ai");
      this.refreshLiveAIAnalysis();
    });
    document.getElementById("btn-open-sim").addEventListener("click", () => this.toggleDrawer("spen-sim-panel"));
    document.getElementById("btn-open-crop").addEventListener("click", () => this.enterCropMode());

    document.querySelectorAll("[data-close-drawer]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = document.getElementById(btn.dataset.closeDrawer);
        if (target) target.hidden = true;
        this.syncDrawerButtons();
      });
    });

    // Thumb floating quick-popup trigger (for fast non-writing thumb access on tablet!)
    document.getElementById("thumb-popup-fab").addEventListener("click", () => {
      this.quickPopup.toggleAt(this.lastCursor.x, this.lastCursor.y, "thumb-fab");
    });

    // Pen Lab Sliders
    document.getElementById("sl-pen-size").addEventListener("input", (e) => {
      const val = Number(e.target.value);
      this.canvasEngine.setPenConfig({ size: val });
    });
    document.getElementById("sl-pen-opacity").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { opacity: val } });
      document.getElementById("val-pen-opacity").textContent = `${Math.round(val * 100)}%`;
    });
    document.getElementById("sl-pen-pressure").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { pressureInfluence: val } });
      document.getElementById("val-pen-pressure").textContent = `${Math.round(val * 100)}%`;
    });
    document.getElementById("sl-pen-grain").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { grain: val } });
      document.getElementById("val-pen-grain").textContent = `${Math.round(val * 100)}%`;
    });
    document.getElementById("sl-pen-smooth").addEventListener("input", (e) => {
      const val = Number(e.target.value) / 100;
      this.canvasEngine.setPenConfig({ customParams: { smoothing: val } });
      document.getElementById("val-pen-smooth").textContent = `${Math.round(val * 100)}%`;
    });

    // Samsung 4096 Pressure Curve Presets & Fine Gamma
    document.querySelectorAll("#seg-pressure-preset button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#seg-pressure-preset button").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        this.spenEngine.setPressurePreset(btn.dataset.preset);
        this.renderPressureCurveSvg();
        this.showToast(`Curva EMR 4096: ${btn.textContent}`);
      });
    });
    document.getElementById("sl-curve-gamma").addEventListener("input", (e) => {
      const offset = Number(e.target.value) / 100;
      this.spenEngine.setPressureGammaOffset(offset);
      document.getElementById("val-curve-gamma").textContent = `${offset > 0 ? "+" : ""}${offset.toFixed(2)}`;
      this.renderPressureCurveSvg();
    });

    document.getElementById("chk-hold-snap").addEventListener("change", (e) => {
      this.canvasEngine.holdToSnap = e.target.checked;
    });
    document.getElementById("chk-scribble-erase").addEventListener("change", (e) => {
      this.canvasEngine.scribbleToErase = e.target.checked;
      this.showToast(e.target.checked ? "⚡ Tachar para borrar (M07) activado" : "Tachar para borrar desactivado");
    });
    document.getElementById("chk-hl-straight").addEventListener("change", (e) => {
      this.canvasEngine.setPenConfig({ customParams: { straightLock: e.target.checked } });
    });
    document.getElementById("chk-pen-only").addEventListener("change", (e) => {
      this.canvasEngine.penOnlyDraw = e.target.checked;
      this.showToast(e.target.checked ? "Modo Solo S-Pen: el dedo desplaza la hoja" : "Táctil + S-Pen habilitados");
    });
    document.getElementById("chk-palm-guard").addEventListener("change", (e) => {
      this.spenEngine.palmRejectionEnabled = e.target.checked;
    });

    // M08 Study Tape batch controls & M09 Ruler quick angles
    document.getElementById("btn-tapes-hide").addEventListener("click", () => {
      this.canvasEngine.studyTape.setAllRevealed(false);
      this.canvasEngine.requestRender();
      this.showToast("▦ Todas las cintas ocultas para autoevaluación");
    });
    document.getElementById("btn-tapes-reveal").addEventListener("click", () => {
      this.canvasEngine.studyTape.setAllRevealed(true);
      this.canvasEngine.requestRender();
      this.showToast("👁 Todas las cintas reveladas");
    });
    document.getElementById("btn-tapes-clear").addEventListener("click", () => {
      this.canvasEngine.studyTape.clearAll();
      this.canvasEngine.requestRender();
      this.showToast("Cintas de estudio eliminadas");
    });
    document.querySelectorAll("#seg-ruler-angle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.dataset.angle;
        if (val === "off") {
          this.canvasEngine.ruler.setPose({ active: false });
        } else {
          this.canvasEngine.ruler.setPose({
            active: true,
            cx: this.canvasEngine.camera.x,
            cy: this.canvasEngine.camera.y + 24,
            angleDeg: Number(val),
          });
        }
        this._syncRulerUi();
        this.canvasEngine.requestRender();
      });
    });

    document.querySelectorAll("#seg-barrel-action button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#seg-barrel-action button").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        this.canvasEngine.barrelAction = btn.dataset.barrel;
      });
    });

    document.getElementById("btn-save-favorite").addEventListener("click", () => {
      const idx = this.favorites.findIndex((f) => f.id === this.activeFavoriteId);
      if (idx >= 0) {
        const prof = getPenProfile(this.canvasEngine.penId);
        this.favorites[idx] = {
          ...this.favorites[idx],
          name: `${prof.shortLabel}`,
          penId: this.canvasEngine.penId,
          color: this.canvasEngine.color,
          size: Number(this.canvasEngine.size.toFixed(2)),
          semanticRole: getSemanticRoleForColor(this.canvasEngine.color),
        };
        saveFavorites(this.favorites);
        this._renderFavoritesBar();
        this.quickPopup.setFavorites(this.favorites);
        this.showToast(`★ Receta guardada en Favorito #${idx + 1}`);
      }
    });

    document.getElementById("btn-clear-canvas").addEventListener("click", () => {
      this.canvasEngine.clearAll();
      this.scheduleAutosave();
      this.showToast("Hoja limpiada (puedes pulsar Deshacer ↶)");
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

    // AI Drawer Actions
    document.getElementById("btn-ai-crop-area").addEventListener("click", () => this.enterCropMode());
    document.getElementById("btn-ai-capture-all").addEventListener("click", () => this.captureForAI(null, "Hoja completa"));
    document.getElementById("btn-copy-png").addEventListener("click", async () => {
      if (!this.latestAICapture) return;
      const res = await copyDataUrlToClipboard(this.latestAICapture.dataUrl);
      this.showToast(res.ok ? "📋 PNG HD copiado al portapapeles (listo para pegar)" : `⚠ ${res.reason}`);
    });
    document.getElementById("btn-copy-md").addEventListener("click", async () => {
      if (!this.latestAICapture) return;
      const payload = `${this.latestAICapture.markdown}\n\n\`\`\`json\n${JSON.stringify(this.latestAICapture.packet, null, 2)}\n\`\`\``;
      const res = await copyTextToClipboard(payload);
      this.showToast(res.ok ? "⎘ Paquete estructurado AI-Ready copiado" : `⚠ ${res.reason}`);
    });
    document.getElementById("btn-dl-png").addEventListener("click", () => {
      if (!this.latestAICapture) return;
      triggerDownload(`spen-ia-${Date.now()}.png`, this.latestAICapture.dataUrl, true);
    });
    document.getElementById("btn-dl-json").addEventListener("click", () => {
      if (!this.latestAICapture) return;
      triggerDownload(`spen-ia-${Date.now()}.json`, JSON.stringify(this.latestAICapture.packet, null, 2), false);
    });

    // Simulator Drawer Actions
    document.querySelectorAll("#seg-sim-hand button").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#seg-sim-hand button").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const hand = btn.dataset.hand;
        this.spenEngine.setHandedness(hand);
        this.spenEngine.telemetry.tiltX = hand === "left" ? -28 : 28;
        // Move thumb FAB to the opposite non-writing side!
        document.getElementById("thumb-popup-fab").classList.toggle("is-right-edge", hand === "left");
        this.appendAuditLog(`Modo cambiado a Mano ${hand === "left" ? "Zurda" : "Diestra"} (botón pulgar reubicado al lado opuesto)`, "info");
      });
    });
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
      if (report) {
        this.renderAuditScorecard(report);
        this._syncRulerUi();
      }
    });
    document.getElementById("btn-sim-showcase").addEventListener("click", () => this.simulator.runFullShowcase());
    document.getElementById("btn-sim-pressure").addEventListener("click", () => this.simulator.runPressure4096Benchmark());
    document.getElementById("btn-sim-penlab").addEventListener("click", () => this.simulator.runPenLabComparison());
    document.getElementById("btn-sim-audit").addEventListener("click", () => this.simulator.runOcclusionAndZoomAudit());
    document.getElementById("btn-sim-palm").addEventListener("click", () => this.simulator.runPalmRejectionAudit());
    document.getElementById("btn-sim-stop").addEventListener("click", () => {
      this.simulator.stop();
      this.simulator.hideVisual();
      this.appendAuditLog("■ Simulación detenida", "info");
    });

    // Keyboard shortcuts (Space = Quick Popup, 1..6 = Favorites, Ctrl+Z/Y = Undo/Redo)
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
      } else if (e.key >= "1" && e.key <= "6") {
        const fav = this.favorites[Number(e.key) - 1];
        if (fav) this.applyFavorite(fav);
      } else if (e.key.toLowerCase() === "e") {
        this.canvasEngine.setPenConfig({ toolMode: "eraser-stroke" });
      } else if (e.key.toLowerCase() === "c") {
        this.enterCropMode();
      } else if (e.key.toLowerCase() === "r") {
        this.togglePrecisionRuler();
      } else if (e.key.toLowerCase() === "l") {
        this.canvasEngine.setPenConfig({ toolMode: this.canvasEngine.toolMode === "laser" ? "draw" : "laser" });
      }
    });
  }

  togglePrecisionRuler() {
    const active = this.canvasEngine.ruler.toggle(this.canvasEngine.camera.x, this.canvasEngine.camera.y);
    this._syncRulerUi();
    this.canvasEngine.requestRender();
    this.showToast(active ? "📐 Regla Imantada activa (M09): traza cerca del borde o rota con ↻" : "Regla Imantada oculta");
  }

  _syncRulerUi() {
    const active = this.canvasEngine.ruler.active;
    const deg = Math.round(this.canvasEngine.ruler.angleDeg);
    document.getElementById("btn-tool-ruler").classList.toggle("is-active", active);
    this.quickPopup.syncState({ rulerActive: active });
    document.querySelectorAll("#seg-ruler-angle button").forEach((b) => {
      const target = b.dataset.angle;
      const isMatch = (!active && target === "off") || (active && Number(target) === deg);
      b.classList.toggle("is-active", isMatch);
    });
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

  toggleDrawer(id) {
    const target = document.getElementById(id);
    if (!target) return;
    const willOpen = target.hidden;
    // Avoid overlapping right-side drawers
    if (willOpen && (id === "drawer-ai" || id === "spen-sim-panel")) {
      document.getElementById("drawer-ai").hidden = true;
      document.getElementById("spen-sim-panel").hidden = true;
    }
    target.hidden = !willOpen;
    this.syncDrawerButtons();
  }

  syncDrawerButtons() {
    document.getElementById("btn-open-penlab").classList.toggle("is-active", !document.getElementById("drawer-penlab").hidden);
    document.getElementById("btn-open-ai").classList.toggle("is-active", !document.getElementById("drawer-ai").hidden);
    document.getElementById("btn-open-sim").classList.toggle("is-active", !document.getElementById("spen-sim-panel").hidden);
  }

  applyFavorite(fav) {
    this.activeFavoriteId = fav.id;
    const prof = getPenProfile(fav.penId);
    this.canvasEngine.setPenConfig({
      penId: fav.penId,
      color: fav.color,
      size: fav.size,
      toolMode: "draw",
      customParams: {
        opacity: prof.opacity,
        pressureInfluence: prof.pressureInfluence,
        grain: prof.grain,
        smoothing: prof.smoothing,
      },
    });
    this._renderFavoritesBar();
    this._syncPenLabSliders();
  }

  enterCropMode() {
    this.canvasEngine.setPenConfig({ toolMode: "crop" });
    this.showToast("✂ Arrastra sobre la hoja para recortar y enviar a Vista IA + Portapapeles");
  }

  captureForAI(worldRect = null, label = "Recorte", { openDrawer = true } = {}) {
    const title = document.getElementById("doc-title").value.trim() || "Cuaderno S-Pen Lab";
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

    // Save to local device crops gallery
    this.store.saveCrop({
      id: this.latestAICapture.id,
      label,
      createdAt: this.latestAICapture.createdAt,
      dataUrl: rendered.dataUrl,
      summary: `${analysis.packet.metrics.blocksDetected} bloq. · ${analysis.packet.metrics.relationsDetected} flech. · ${rendered.widthPx}×${rendered.heightPx}px`,
      markdown: analysis.markdown,
      packet: analysis.packet,
    });

    // Update UI immediately
    const img = document.getElementById("ai-preview-img");
    img.src = rendered.dataUrl;
    img.hidden = false;
    document.getElementById("ai-preview-empty").hidden = true;
    document.getElementById("ai-preview-meta").textContent = `${label} · ${rendered.widthPx}×${rendered.heightPx}px (HD Vectorial)`;
    document.getElementById("ai-semantic-preview").textContent = analysis.markdown;

    ["btn-copy-png", "btn-copy-md", "btn-dl-png", "btn-dl-json"].forEach((id) => {
      document.getElementById(id).disabled = false;
    });

    this._renderSavedCrops();

    if (openDrawer) {
      this.simulator.hideVisual();
      document.getElementById("spen-sim-panel").hidden = true;
      document.getElementById("drawer-ai").hidden = false;
      this.syncDrawerButtons();
    }

    this.showToast(`✓ Recorte HD listo (${analysis.packet.metrics.blocksDetected} bloques para IA)`);
    return this.latestAICapture;
  }

  refreshLiveAIAnalysis() {
    const title = document.getElementById("doc-title").value.trim() || "Cuaderno S-Pen Lab";
    const analysis = analyzeInkForAI(this.canvasEngine.strokes, null, title);
    document.getElementById("ai-semantic-preview").textContent = analysis.markdown;
  }

  _renderFavoritesBar() {
    const host = document.getElementById("rail-favorites");
    host.innerHTML = this.favorites
      .map((fav) => {
        const prof = getPenProfile(fav.penId);
        const active = this.canvasEngine.toolMode === "draw" && this.activeFavoriteId === fav.id;
        return `
          <button type="button" class="fav-pill ${active ? "is-active" : ""}" data-fav-id="${fav.id}" title="${prof.label} · ${fav.size}px">
            <span class="fav-dot" style="background:${fav.color};"></span>
            <span>${prof.badge}</span>
          </button>
        `;
      })
      .join("");

    host.querySelectorAll("[data-fav-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fav = this.favorites.find((f) => f.id === btn.dataset.favId);
        if (fav) this.applyFavorite(fav);
      });
    });
  }

  _renderPenLabCatalog() {
    const host = document.getElementById("penlab-catalog");
    host.innerHTML = PEN_CATALOG.map((p) => {
      const active = this.canvasEngine.penId === p.id;
      return `
        <button type="button" class="pen-card ${active ? "is-active" : ""}" data-pen-id="${p.id}" title="${p.description}">
          <div class="pen-card-top">
            <span class="pen-badge">${p.badge}</span>
            <small>${p.category}</small>
          </div>
          <strong>${p.shortLabel}</strong>
        </button>
      `;
    }).join("");

    host.querySelectorAll("[data-pen-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prof = getPenProfile(btn.dataset.penId);
        this.canvasEngine.setPenConfig({
          penId: prof.id,
          size: prof.baseSize,
          color: prof.family === "highlighter" ? "#fde047" : this.canvasEngine.color,
          toolMode: "draw",
          customParams: {
            opacity: prof.opacity,
            pressureInfluence: prof.pressureInfluence,
            grain: prof.grain,
            smoothing: prof.smoothing,
          },
        });
        this._renderPenLabCatalog();
        this._syncPenLabSliders();
      });
    });
  }

  _renderSemanticColors() {
    const host = document.getElementById("penlab-colors");
    host.innerHTML = SEMANTIC_COLORS.map((c) => {
      const active = this.canvasEngine.color.toLowerCase() === c.hex.toLowerCase();
      return `
        <button type="button" class="sem-color-btn ${active ? "is-active" : ""}" data-hex="${c.hex}" title="${c.name} (${c.role})">
          <span class="sem-color-dot" style="background:${c.hex};"></span>
          <span>${c.shortRole}</span>
        </button>
      `;
    }).join("");

    host.querySelectorAll("[data-hex]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.canvasEngine.setPenConfig({ color: btn.dataset.hex, toolMode: this.canvasEngine.toolMode === "shape" ? "shape" : "draw" });
        this._renderSemanticColors();
      });
    });
  }

  _renderPaperPicker() {
    const host = document.getElementById("paper-picker");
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
            <button type="button" class="crop-mini-btn" data-crop-view="${c.id}">Ver IA</button>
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
  }

  syncUiFromCanvas(st) {
    document.getElementById("btn-zoom-reset").textContent = `${Math.round(st.zoom * 100)}%`;
    document.getElementById("btn-undo").disabled = !st.canUndo;
    document.getElementById("btn-redo").disabled = !st.canRedo;

    document.getElementById("btn-tool-eraser").classList.toggle("is-active", st.toolMode === "eraser-stroke" || st.toolMode === "eraser-area");
    document.getElementById("btn-tool-lasso").classList.toggle("is-active", st.toolMode === "lasso");
    document.getElementById("btn-tool-shape").classList.toggle("is-active", st.toolMode === "shape");
    document.getElementById("btn-tool-tape").classList.toggle("is-active", st.toolMode === "tape");
    document.getElementById("btn-tool-laser").classList.toggle("is-active", st.toolMode === "laser");
    document.getElementById("btn-tool-ruler").classList.toggle("is-active", this.canvasEngine.ruler.active);
    document.getElementById("btn-tool-pan").classList.toggle("is-active", st.toolMode === "pan");
    document.getElementById("btn-open-crop").classList.toggle("is-active", st.toolMode === "crop");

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

    const uiKey = `${st.penId}|${st.color}|${st.size.toFixed(2)}|${st.toolMode}|${this.activeFavoriteId}`;
    if (this._lastUiKey !== uiKey) {
      this._lastUiKey = uiKey;
      this._renderFavoritesBar();
      this._renderPenLabCatalog();
      this._renderSemanticColors();
      this._syncPenLabSliders();
    }
    this.updateStatusDock();
  }

  updateStatusDock() {
    const prof = getPenProfile(this.canvasEngine.penId);
    const modeNames = {
      "eraser-stroke": "Borrador trazo",
      "eraser-area": "Borrador área",
      lasso: "Lazo selección",
      tape: "Cinta Estudio (M08)",
      laser: "Puntero Láser (M08)",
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

  renderPressureCurveSvg() {
    const pathEl = document.getElementById("pc-curve-path");
    const fillEl = document.getElementById("pc-curve-fill");
    if (!pathEl || !fillEl || !this.spenEngine?.inkPressureEngine) return;
    const eng = this.spenEngine.inkPressureEngine;
    const x0 = 20, x1 = 208, y0 = 76, y1 = 12;
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const raw = i / 40;
      const out = eng.mapStatic(raw);
      const x = x0 + raw * (x1 - x0);
      const y = y0 - out * (y0 - y1);
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const lineD = `M ${pts[0]} L ${pts.slice(1).join(" L ")}`;
    pathEl.setAttribute("d", lineD);
    fillEl.setAttribute("d", `${lineD} L ${x1},${y0} L ${x0},${y0} Z`);
  }

  updatePressureCurveDot(rawPressure, inkPressure = null, level4096 = null) {
    const dot = document.getElementById("pc-live-dot");
    const meter = document.getElementById("pc-live-level");
    const eng = this.spenEngine?.inkPressureEngine;
    const raw = Math.max(0, Math.min(1, Number(rawPressure) || 0));
    const eff = inkPressure != null ? inkPressure : eng ? eng.mapStatic(raw) : raw;
    const lvl = level4096 != null ? level4096 : Math.round(raw * 4096);
    if (dot) {
      const x = 20 + raw * (208 - 20);
      const y = 76 - eff * (76 - 12);
      dot.setAttribute("cx", x.toFixed(1));
      dot.setAttribute("cy", y.toFixed(1));
    }
    if (meter) {
      meter.textContent = `${lvl} / 4096`;
    }
  }

  updateSimTelemetry(v) {
    document.getElementById("tel-xy").textContent = `${v.clientX}, ${v.clientY}`;
    document.getElementById("tel-press").textContent = v.level4096 ? `${v.level4096}` : `${v.pressurePct}%`;
    document.getElementById("tel-tilt").textContent = `${v.tiltX > 0 ? "+" : ""}${Math.round(v.tiltX)}°, +${Math.round(v.tiltY)}°`;
    document.getElementById("tel-fps").textContent = String(this.canvasEngine.fps || 60);
    if (typeof v.rawPressure === "number") {
      this.updatePressureCurveDot(v.rawPressure, null, v.level4096);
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

new SPenNotesLabApp();
