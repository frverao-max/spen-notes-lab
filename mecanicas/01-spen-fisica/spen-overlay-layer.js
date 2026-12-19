/**
 * Portable Visual Layer & Live S-Pen Simulator (`lapiz-spen-simulado`).
 * Zero project-specific dependencies — drop into Eco Corazón, Ventilator Simulator, or any ICU web app.
 *
 * Features:
 * - Toggleable layer (appear / disappear cleanly)
 * - Realistic visual S-Pen + translucent Right/Left Hand Occlusion Silhouette
 * - Live occlusion detection (highlights if any popup/tooltip falls under the user's hand)
 * - Two modes:
 *     1) "sim"  — Visual S-Pen Simulator: follows pointer/touch or runs Auto-Demo so you can
 *                 test right-handed / left-handed occlusion, pressure, barrel Pan, and palm rejection live!
 *     2) "real" — Physical Samsung S-Pen mode: subtle Air View reticle + full Palm Rejection + anti-hand popups
 * - Draggable, collapsible telemetry console showing X/Y, Pressure, Tilt, Phase, and Palm Rejection count.
 */

import { StylusPhysicsEngine, isStylusBarrelPressed } from "./spen-physics-engine.mjs?v=20261219v";

const STORAGE_KEY = "spen_layer_prefs_v1";

export class StylusOverlayLayer {
  constructor(options = {}) {
    this.stageEl = options.stageEl || document.body;
    this.toggleBtn = options.toggleBtn || null;
    this.popupSelector = options.popupSelector || "#edu-tooltip";
    this.onPressureChange = options.onPressureChange || null;
    this.onStateChange = options.onStateChange || null;
    this.onDemoStep = options.onDemoStep || null;

    this.engine = new StylusPhysicsEngine({
      enabled: false,
      handedness: options.handedness || "right",
      pressureToCompress: true,
      palmRejectionEnabled: true,
      stabilizerEnabled: true,
    });

    this.mode = "sim"; // "sim" | "real"
    this.showHandShadow = true;
    this.simPressurePct = 0;
    this.simBarrelPan = false;
    this.simPalmActive = false;
    this.demoRunning = false;
    this._demoRaf = null;
    this._demoStopRequested = false;

    this._loadPrefs();
    this._buildDom();
    this._bindEvents();
    this._syncConsoleUi();
  }

  _loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (["right", "left", "auto"].includes(p.handedness)) this.engine.setHandedness(p.handedness);
      if (["sim", "real"].includes(p.mode)) this.mode = p.mode;
      if (typeof p.showHandShadow === "boolean") this.showHandShadow = p.showHandShadow;
      if (typeof p.pressureToCompress === "boolean") this.engine.pressureToCompress = p.pressureToCompress;
      if (typeof p.palmRejectionEnabled === "boolean") this.engine.palmRejectionEnabled = p.palmRejectionEnabled;
    } catch {
      // ignore storage failures
    }
  }

  _savePrefs() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          handedness: this.engine.handedness,
          mode: this.mode,
          showHandShadow: this.showHandShadow,
          pressureToCompress: this.engine.pressureToCompress,
          palmRejectionEnabled: this.engine.palmRejectionEnabled,
        })
      );
    } catch {
      // ignore storage failures
    }
  }

  _buildDom() {
    // 1. Visual overlay container (S-Pen body + Air View reticle + Right/Left Hand Shadow + Palm Marker)
    const overlay = document.createElement("div");
    overlay.id = "spen-overlay-root";
    overlay.className = "spen-overlay-root";
    overlay.hidden = true;
    overlay.innerHTML = `
      <div id="spen-hand-shadow" class="spen-hand-shadow" aria-hidden="true">
        <span id="spen-hand-tag">MANO DIESTRA</span>
        <small id="spen-hand-sub">Zona tapada por tu mano</small>
      </div>
      <div id="spen-reticle" class="spen-reticle" aria-hidden="true"></div>
      <div id="spen-visual-rig" class="spen-visual-rig" aria-hidden="true">
        <svg id="spen-stylus-svg" class="spen-stylus-svg" viewBox="0 0 128 128">
          <defs>
            <linearGradient id="spenBodyGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#3f4654" />
              <stop offset="50%" stop-color="#222731" />
              <stop offset="100%" stop-color="#141820" />
            </linearGradient>
          </defs>
          <!-- Fine nib tip anchored at (4,4) -->
          <polygon points="4,4 16,11 11,16" fill="#0e1116" stroke="#94a3b8" stroke-width="0.9" />
          <circle cx="4" cy="4" r="2.2" fill="#49d8be" />
          <!-- Tapered cone -->
          <polygon points="11,16 16,11 32,24 24,32" fill="#2d3440" stroke="#64748b" stroke-width="0.8" />
          <!-- Main Samsung S-Pen cylindrical body -->
          <line x1="28" y1="28" x2="112" y2="112" stroke="url(#spenBodyGrad)" stroke-width="11" stroke-linecap="round" />
          <line x1="29" y1="27" x2="111" y2="109" stroke="rgba(255,255,255,0.22)" stroke-width="1.6" stroke-linecap="round" />
          <!-- Metallic collar ring -->
          <line x1="25" y1="31" x2="31" y2="25" stroke="#e2b54d" stroke-width="2.2" />
          <!-- Side Barrel Button -->
          <rect id="spen-barrel-rect" x="45" y="38" width="16" height="5" rx="2.5" transform="rotate(45 53 40)" fill="#64748b" stroke="#cbd5e1" stroke-width="0.8" />
        </svg>
      </div>
      <div id="spen-palm-marker" class="spen-palm-marker" hidden>PALMA<br/>BLOQ.</div>
    `;
    document.body.appendChild(overlay);

    // 2. Floating Draggable & Collapsible S-Pen Simulator Console
    const consoleEl = document.createElement("section");
    consoleEl.id = "spen-console";
    consoleEl.className = "spen-console";
    consoleEl.setAttribute("aria-label", "Consola Lápiz S-Pen Simulado");
    consoleEl.hidden = true;
    consoleEl.innerHTML = `
      <div id="spen-console-head" class="spen-console-head">
        <div class="spen-console-title">
          <span class="spen-dot"></span>
          <span>✎ Capa Lápiz S-Pen</span>
        </div>
        <div class="spen-console-actions">
          <button id="spen-btn-min" type="button" class="btn-icon" title="Minimizar consola">−</button>
          <button id="spen-btn-hide" type="button" class="btn-icon" title="Ocultar capa S-Pen">✕</button>
        </div>
      </div>
      <div class="spen-console-body">
        <div class="spen-seg" role="group" aria-label="Modo de Lápiz">
          <button id="spen-mode-sim" type="button" class="is-active">Simulador S-Pen</button>
          <button id="spen-mode-real" type="button">S-Pen Físico</button>
        </div>

        <div class="spen-seg" role="group" aria-label="Mano del usuario">
          <button id="spen-hand-right" type="button" class="is-active">Mano Diestra</button>
          <button id="spen-hand-left" type="button">Mano Zurda</button>
        </div>

        <div class="spen-row">
          <label class="check-pill spen-sim-only">
            <input id="spen-chk-shadow" type="checkbox" checked />
            <span>Sombra de mano</span>
          </label>
          <label class="check-pill">
            <input id="spen-chk-palm" type="checkbox" checked />
            <span>Rechazo palma</span>
          </label>
        </div>

        <div class="spen-row">
          <label class="check-pill">
            <input id="spen-chk-p2c" type="checkbox" checked />
            <span>Presión S-Pen → Compress</span>
          </label>
        </div>

        <div class="spen-slider-box spen-sim-only">
          <div class="spen-slider-head">
            <span>Presión simulada (4096 niv.)</span>
            <strong id="spen-val-press">0%</strong>
          </div>
          <input id="spen-sl-press" type="range" class="range-amber" min="0" max="100" step="1" value="0" />
        </div>

        <div class="spen-demo-row spen-sim-only">
          <button id="spen-btn-barrel" type="button" class="spen-btn">Botón Pan: OFF</button>
          <button id="spen-btn-palm" type="button" class="spen-btn">Test Palma</button>
        </div>

        <button id="spen-btn-demo" type="button" class="spen-btn is-primary spen-sim-only">▶ Simular recorrido S-Pen diestro</button>

        <div class="spen-telemetry">
          <span>Punta: <b id="spen-tel-xy">0, 0</b></span>
          <span>Estado: <b id="spen-tel-phase">Air View</b></span>
          <span>Tilt: <b id="spen-tel-tilt">+28°, +24°</b></span>
          <span>Palmas bloq.: <b id="spen-tel-palm">0</b></span>
        </div>

        <div id="spen-status-pill" class="spen-status-pill">
          Ventanas emergentes se proyectan <strong>arriba-izquierda</strong> (lejos de tu mano derecha).
        </div>
      </div>
    `;
    document.body.appendChild(consoleEl);

    this.els = {
      overlay,
      handShadow: overlay.querySelector("#spen-hand-shadow"),
      handTag: overlay.querySelector("#spen-hand-tag"),
      handSub: overlay.querySelector("#spen-hand-sub"),
      reticle: overlay.querySelector("#spen-reticle"),
      rig: overlay.querySelector("#spen-visual-rig"),
      stylusSvg: overlay.querySelector("#spen-stylus-svg"),
      barrelRect: overlay.querySelector("#spen-barrel-rect"),
      palmMarker: overlay.querySelector("#spen-palm-marker"),
      consoleEl,
      consoleHead: consoleEl.querySelector("#spen-console-head"),
      btnMin: consoleEl.querySelector("#spen-btn-min"),
      btnHide: consoleEl.querySelector("#spen-btn-hide"),
      modeSim: consoleEl.querySelector("#spen-mode-sim"),
      modeReal: consoleEl.querySelector("#spen-mode-real"),
      handRight: consoleEl.querySelector("#spen-hand-right"),
      handLeft: consoleEl.querySelector("#spen-hand-left"),
      chkShadow: consoleEl.querySelector("#spen-chk-shadow"),
      chkPalm: consoleEl.querySelector("#spen-chk-palm"),
      chkP2c: consoleEl.querySelector("#spen-chk-p2c"),
      slPress: consoleEl.querySelector("#spen-sl-press"),
      valPress: consoleEl.querySelector("#spen-val-press"),
      btnBarrel: consoleEl.querySelector("#spen-btn-barrel"),
      btnPalm: consoleEl.querySelector("#spen-btn-palm"),
      btnDemo: consoleEl.querySelector("#spen-btn-demo"),
      telXy: consoleEl.querySelector("#spen-tel-xy"),
      telPhase: consoleEl.querySelector("#spen-tel-phase"),
      telTilt: consoleEl.querySelector("#spen-tel-tilt"),
      telPalm: consoleEl.querySelector("#spen-tel-palm"),
      statusPill: consoleEl.querySelector("#spen-status-pill"),
    };
  }

  _bindEvents() {
    if (this.toggleBtn) {
      this.toggleBtn.addEventListener("click", () => this.setEnabled(!this.engine.enabled));
    }

    // Console controls
    this.els.btnHide.addEventListener("click", () => this.setEnabled(false));
    this.els.btnMin.addEventListener("click", () => {
      const min = this.els.consoleEl.classList.toggle("is-minimized");
      this.els.btnMin.textContent = min ? "+" : "−";
    });
    this.els.modeSim.addEventListener("click", () => {
      this.mode = "sim";
      this._savePrefs();
      this._syncConsoleUi();
      this._renderVisualAtCurrent();
    });
    this.els.modeReal.addEventListener("click", () => {
      this.stopDemo();
      this.mode = "real";
      this._savePrefs();
      this._syncConsoleUi();
      this._renderVisualAtCurrent();
    });
    this.els.handRight.addEventListener("click", () => {
      this.engine.setHandedness("right");
      this.engine.telemetry.tiltX = 28;
      this.engine.telemetry.tiltY = 24;
      this._savePrefs();
      this._syncConsoleUi();
      this._renderVisualAtCurrent();
    });
    this.els.handLeft.addEventListener("click", () => {
      this.engine.setHandedness("left");
      this.engine.telemetry.tiltX = -28;
      this.engine.telemetry.tiltY = 24;
      this._savePrefs();
      this._syncConsoleUi();
      this._renderVisualAtCurrent();
    });
    this.els.chkShadow.addEventListener("change", (e) => {
      this.showHandShadow = e.target.checked;
      this._savePrefs();
      this._renderVisualAtCurrent();
    });
    this.els.chkPalm.addEventListener("change", (e) => {
      this.engine.palmRejectionEnabled = e.target.checked;
      this._savePrefs();
    });
    this.els.chkP2c.addEventListener("change", (e) => {
      this.engine.pressureToCompress = e.target.checked;
      this._savePrefs();
    });
    this.els.slPress.addEventListener("input", (e) => {
      this.simPressurePct = Number(e.target.value);
      this.els.valPress.textContent = `${this.simPressurePct}%`;
      if (this.engine.pressureToCompress && this.onPressureChange) {
        this.onPressureChange(this.simPressurePct);
      }
      this._renderVisualAtCurrent();
    });
    this.els.btnBarrel.addEventListener("click", () => {
      this.simBarrelPan = !this.simBarrelPan;
      this._syncConsoleUi();
      this._renderVisualAtCurrent();
    });
    this.els.btnPalm.addEventListener("click", () => this.runPalmRejectionTest());
    this.els.btnDemo.addEventListener("click", () => {
      if (this.demoRunning) this.stopDemo();
      else this.runAutoDemo();
    });

    // Make console draggable without interfering with stage
    let dragCon = null;
    this.els.consoleHead.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      const r = this.els.consoleEl.getBoundingClientRect();
      dragCon = { sx: e.clientX, sy: e.clientY, left: r.left, top: r.top };
      try { this.els.consoleHead.setPointerCapture(e.pointerId); } catch {}
    });
    this.els.consoleHead.addEventListener("pointermove", (e) => {
      if (!dragCon) return;
      const r = this.els.consoleEl.getBoundingClientRect();
      const nx = Math.max(8, Math.min(window.innerWidth - r.width - 8, dragCon.left + (e.clientX - dragCon.sx)));
      const ny = Math.max(48, Math.min(window.innerHeight - r.height - 8, dragCon.top + (e.clientY - dragCon.sy)));
      this.els.consoleEl.style.left = `${Math.round(nx)}px`;
      this.els.consoleEl.style.top = `${Math.round(ny)}px`;
    });
    const endConDrag = () => { dragCon = null; };
    this.els.consoleHead.addEventListener("pointerup", endConDrag);
    this.els.consoleHead.addEventListener("pointercancel", endConDrag);

    // Block native Android/browser contextmenu across the app while S-Pen layer is enabled
    document.addEventListener("contextmenu", (e) => {
      if (this.engine.enabled) e.preventDefault();
    });

    // Track real hardware S-Pen OR mirror pointer in Simulator mode!
    document.addEventListener("pointermove", (e) => {
      if (this.demoRunning) return;
      const isRealPen = e.pointerType === "pen";
      if (!isRealPen && (!this.engine.enabled || this.mode !== "sim")) return;
      if (e.target && e.target.closest("#spen-console")) return;

      const tiltX = isRealPen ? (e.tiltX || (this.engine.handedness === "left" ? -28 : 28)) : (this.engine.handedness === "left" ? -28 : 28);
      const tiltY = isRealPen ? (e.tiltY || 24) : 24;
      const isDown = (e.buttons & 1) !== 0;
      const rawPress = isRealPen ? e.pressure : (isDown ? Math.max(0.45, this.simPressurePct / 100) : 0);
      const barrel = isRealPen ? isStylusBarrelPressed(e) : this.simBarrelPan;

      const tel = this.engine.ingestPenSample({
        pointerId: e.pointerId,
        phase: isDown ? "contact" : "air-view",
        x: e.clientX,
        y: e.clientY,
        pressure: rawPress,
        tiltX,
        tiltY,
        barrelPressed: barrel,
        source: isRealPen ? "real" : "simulated",
      });

      if (isRealPen && isDown && this.engine.enabled && this.engine.pressureToCompress && this.onPressureChange) {
        if (tel.pressurePct > 0) this.onPressureChange(tel.pressurePct);
      }

      if (this.engine.enabled) {
        this._renderVisual(tel);
      }
    });

    document.addEventListener("pointerdown", (e) => {
      if (this.demoRunning) return;
      const isRealPen = e.pointerType === "pen";
      if (!isRealPen && (!this.engine.enabled || this.mode !== "sim")) return;
      if (e.target && e.target.closest("#spen-console")) return;

      const tiltX = isRealPen ? (e.tiltX || (this.engine.handedness === "left" ? -28 : 28)) : (this.engine.handedness === "left" ? -28 : 28);
      const tiltY = isRealPen ? (e.tiltY || 24) : 24;
      const barrel = isRealPen ? isStylusBarrelPressed(e, e.button) : this.simBarrelPan;
      const tel = this.engine.ingestPenSample({
        pointerId: e.pointerId,
        phase: "down",
        x: e.clientX,
        y: e.clientY,
        pressure: isRealPen ? e.pressure : Math.max(0.45, this.simPressurePct / 100),
        tiltX,
        tiltY,
        barrelPressed: barrel,
        source: isRealPen ? "real" : "simulated",
      });
      if (this.engine.enabled) this._renderVisual(tel);
    });

    document.addEventListener("pointerup", (e) => {
      if (e.pointerType === "touch") {
        this.engine.releaseTouch(e.pointerId);
        return;
      }
      if (this.demoRunning) return;
      const isRealPen = e.pointerType === "pen";
      if (!isRealPen && (!this.engine.enabled || this.mode !== "sim")) return;
      const tel = this.engine.ingestPenSample({
        pointerId: e.pointerId,
        phase: "up",
        x: e.clientX,
        y: e.clientY,
        pressure: 0,
        tiltX: this.engine.telemetry.tiltX,
        tiltY: this.engine.telemetry.tiltY,
        barrelPressed: false,
        source: isRealPen ? "real" : "simulated",
      });
      if (this.engine.enabled) this._renderVisual(tel);
    });
  }

  isEnabled() {
    return this.engine.enabled;
  }

  /**
   * Show or hide the S-Pen layer cleanly.
   */
  setEnabled(enabled) {
    this.engine.enabled = Boolean(enabled);
    if (!this.engine.enabled) this.stopDemo();

    this.els.overlay.hidden = !this.engine.enabled;
    this.els.consoleEl.hidden = !this.engine.enabled;
    if (this.toggleBtn) {
      this.toggleBtn.classList.toggle("is-active", this.engine.enabled);
    }

    if (this.engine.enabled) {
      // Position console cleanly inside the free stage area (never burying an open sidebar!)
      const rect = this.stageEl.getBoundingClientRect();
      const hudTop = this.stageEl.querySelector(".stage-hud-top");
      const safeTop = hudTop ? Math.ceil(hudTop.getBoundingClientRect().bottom) + 8 : Math.round(rect.top + 104);
      const safeLeft = Math.round(rect.left + 12);
      this.els.consoleEl.style.left = `${safeLeft}px`;
      this.els.consoleEl.style.top = `${Math.min(safeTop, Math.max(52, window.innerHeight - 406))}px`;

      // Position initial simulated pen cleanly at center of stage so user sees it immediately
      const cx = Math.round(rect.left + rect.width * 0.50);
      const cy = Math.round(rect.top + rect.height * 0.48);
      const tel = this.engine.ingestPenSample({
        pointerId: 900,
        phase: "air-view",
        x: cx,
        y: cy,
        pressure: 0,
        tiltX: this.engine.handedness === "left" ? -28 : 28,
        tiltY: 24,
        barrelPressed: this.simBarrelPan,
        source: this.mode === "sim" ? "simulated" : "real",
      });
      this._renderVisual(tel);
    }

    this._syncConsoleUi();
    this.onStateChange?.({ enabled: this.engine.enabled, mode: this.mode, handedness: this.engine.handedness });
  }

  /**
   * Check whether a touch event on the primary canvas should be rejected as palm.
   */
  shouldRejectCanvasTouch(e) {
    // Active both when S-Pen layer is enabled OR whenever a real physical S-Pen was recently detected!
    const recentRealPen = performance.now() - this.engine.palmGuard.lastPenActivityTs <= 450;
    if (!this.engine.enabled && !recentRealPen) return { reject: false, reason: null };
    const res = this.engine.checkPalmRejection(e, { simulatedPalmActive: this.simPalmActive });
    if (res.reject && this.engine.enabled) {
      this.els.telPalm.textContent = String(this.engine.telemetry.palmRejectedCount);
      this.els.statusPill.innerHTML = `<strong>Palma rechazada ✓</strong> (${res.reason}) · trazo del S-Pen protegido.`;
    }
    return res;
  }

  /**
   * Should pan mode engage via S-Pen barrel button (real OR simulated)?
   */
  isBarrelPanActive(e, downButton = 0) {
    if (this.engine.enabled && this.mode === "sim" && this.simBarrelPan) return true;
    return isStylusBarrelPressed(e, downButton);
  }

  /**
   * Compute anti-hand-occlusion coordinates for ANY floating tooltip / scrub pill / popup.
   */
  computeSafePopupPosition(tipX, tipY, boxW, boxH, opts = {}) {
    return this.engine.computeSafePopupPosition(
      tipX,
      tipY,
      boxW,
      boxH,
      window.innerWidth,
      window.innerHeight,
      opts
    );
  }

  /**
   * Should popups use hand-safe positioning right now?
   */
  shouldUseHandSafePopups(pointerType = "mouse") {
    return this.engine.enabled || pointerType === "pen";
  }

  _syncConsoleUi() {
    const hand = this.engine.handedness;
    this.els.consoleEl.classList.toggle("is-real-mode", this.mode === "real");
    this.els.modeSim.classList.toggle("is-active", this.mode === "sim");
    this.els.modeReal.classList.toggle("is-active", this.mode === "real");
    this.els.handRight.classList.toggle("is-active", hand === "right");
    this.els.handLeft.classList.toggle("is-active", hand === "left");
    this.els.chkShadow.checked = this.showHandShadow;
    this.els.chkPalm.checked = this.engine.palmRejectionEnabled;
    this.els.chkP2c.checked = this.engine.pressureToCompress;
    this.els.btnBarrel.textContent = `Botón Pan: ${this.simBarrelPan ? "ON" : "OFF"}`;
    this.els.btnBarrel.classList.toggle("is-amber", this.simBarrelPan);
    this.els.btnDemo.textContent = this.demoRunning
      ? "■ Detener Demo S-Pen"
      : (hand === "left" ? "▶ Simular recorrido S-Pen zurdo" : "▶ Simular recorrido S-Pen diestro");
    this.els.btnDemo.classList.toggle("is-amber", this.demoRunning);
    this.els.btnDemo.classList.toggle("is-primary", !this.demoRunning);

    if (!this.demoRunning) {
      this.els.statusPill.innerHTML =
        this.mode === "real"
          ? `Modo S-Pen Físico (${hand === "right" ? "Diestro" : "Zurdo"}): acerca tu S-Pen a la pantalla.`
          : hand === "right"
            ? "Mano diestra: ventanas emergentes salen <strong>arriba-izquierda</strong> (fuera de tu mano)."
            : "Mano zurda: ventanas emergentes salen <strong>arriba-derecha</strong> (fuera de tu mano).";
    }
  }

  _renderVisualAtCurrent() {
    if (!this.engine.enabled) return;
    this._renderVisual(this.engine.telemetry);
  }

  _renderVisual(tel) {
    const showBody = this.mode === "sim";
    const hand = this.engine.occlusion.resolveHand(tel.tiltX);

    // 1. Air View Reticle: in physical S-Pen mode, only show when a real hardware pen is actively sensed!
    const showReticle = showBody || (tel.source === "real" && tel.active);
    this.els.reticle.style.display = showReticle ? "block" : "none";
    if (showReticle) {
      const pScale = 1 + (tel.pressurePct / 100) * 0.42;
      this.els.reticle.style.transform = `translate3d(${Math.round(tel.x)}px, ${Math.round(tel.y)}px, 0) scale(${pScale.toFixed(2)})`;
      this.els.reticle.classList.toggle("is-contact", tel.phase === "contact");
      this.els.reticle.classList.toggle("is-barrel", tel.phase === "barrel-pan" || this.simBarrelPan);
    }

    // 2. Visual S-Pen body (mirrors cleanly for Left vs Right hand!)
    this.els.rig.style.display = showBody ? "block" : "none";
    if (showBody) {
      this.els.rig.style.transform = `translate3d(${Math.round(tel.x)}px, ${Math.round(tel.y)}px, 0)`;
      const flipX = hand === "left" ? -1 : 1;
      const pressDrop = tel.phase === "contact" ? 2 : -4;
      this.els.stylusSvg.style.transform = `translate(0px, ${pressDrop}px) scaleX(${flipX})`;
      this.els.barrelRect.setAttribute("fill", tel.barrelPressed || this.simBarrelPan ? "#38bdf8" : "#64748b");
    }

    // 3. Hand Occlusion Shadow (shows EXACT real-world area hidden by user's writing hand!)
    const showShadow = showBody && this.showHandShadow;
    this.els.handShadow.style.display = showShadow ? "flex" : "none";
    if (showShadow) {
      const hr = this.engine.occlusion.getHandRect(tel.x, tel.y, tel.tiltX, tel.tiltY);
      this.els.handShadow.style.width = `${hr.width}px`;
      this.els.handShadow.style.height = `${hr.height}px`;
      this.els.handShadow.style.transform = `translate3d(${Math.round(hr.left)}px, ${Math.round(hr.top)}px, 0)`;
      this.els.handShadow.classList.toggle("is-left-hand", hand === "left");
      this.els.handTag.textContent = hand === "right" ? "MANO DIESTRA" : "MANO ZURDA";

      // Real-time collision check against any visible popup/tooltip!
      const popupEl = document.querySelector(this.popupSelector);
      let isOccluding = false;
      if (popupEl && popupEl.classList.contains("is-visible")) {
        const pr = popupEl.getBoundingClientRect();
        const occ = this.engine.measurePopupOcclusion(pr, tel.x, tel.y);
        isOccluding = occ.occluded;
      }
      this.els.handShadow.classList.toggle("is-occluding", isOccluding);
      this.els.handSub.textContent = isOccluding
        ? "⚠ ¡TAPANDO VENTANA!"
        : "Zona libre ✓";
    }

    // 4. Telemetry readouts
    this.els.telXy.textContent = `${Math.round(tel.x)}, ${Math.round(tel.y)}`;
    this.els.telPhase.textContent =
      tel.phase === "contact"
        ? `Contacto (${tel.pressurePct || this.simPressurePct}%)`
        : tel.phase === "barrel-pan"
          ? "Botón Pan"
          : "Air View";
    const sgnX = tel.tiltX >= 0 ? "+" : "";
    const sgnY = tel.tiltY >= 0 ? "+" : "";
    this.els.telTilt.textContent = `${sgnX}${Math.round(tel.tiltX)}°, ${sgnY}${Math.round(tel.tiltY)}°`;
    this.els.telPalm.textContent = String(tel.palmRejectedCount);
  }

  /**
   * Dispatch a realistic resting-palm touch event on the stage to visibly demonstrate Palm Rejection.
   */
  runPalmRejectionTest() {
    const rect = this.stageEl.getBoundingClientRect();
    const hr = this.engine.occlusion.getHandRect(this.engine.telemetry.x || rect.left + rect.width * 0.45, this.engine.telemetry.y || rect.top + rect.height * 0.5);
    const px = Math.round(Math.max(rect.left + 40, Math.min(rect.right - 40, hr.left + hr.width * 0.45)));
    const py = Math.round(Math.max(rect.top + 40, Math.min(rect.bottom - 40, hr.top + hr.height * 0.45)));

    this.els.palmMarker.style.left = `${px}px`;
    this.els.palmMarker.style.top = `${py}px`;
    this.els.palmMarker.hidden = false;
    this.simPalmActive = true;

    const canvas = this.stageEl.querySelector("canvas") || this.stageEl;
    const ev = new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      pointerId: 991,
      pointerType: "touch",
      clientX: px,
      clientY: py,
      width: 48,
      height: 48,
      isPrimary: false,
    });
    canvas.dispatchEvent(ev);
    canvas.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        pointerId: 991,
        pointerType: "touch",
        clientX: px,
        clientY: py,
        width: 48,
        height: 48,
      })
    );

    setTimeout(() => {
      this.simPalmActive = false;
      this.els.palmMarker.hidden = true;
    }, 1100);
  }

  /**
   * Automated real-time S-Pen demonstration showing:
   * 1) Air View hover over the probe (tooltip appears TOP-LEFT, completely outside right-hand shadow!)
   * 2) S-Pen pressure curve smoothly applying Compress 0% -> 85% -> 0%
   * 3) Resting palm rejected cleanly while S-Pen stays in control
   */
  runAutoDemo() {
    this.stopDemo();
    this.mode = "sim";
    this.showHandShadow = true;
    this.demoRunning = true;
    this._demoStopRequested = false;
    this._syncConsoleUi();

    const rect = this.stageEl.getBoundingClientRect();
    const canvas = this.stageEl.querySelector("canvas") || this.stageEl;
    const startTs = performance.now();
    let palmTested = false;

    const step = (now) => {
      if (this._demoStopRequested || !this.engine.enabled) {
        this.demoRunning = false;
        this._syncConsoleUi();
        return;
      }

      const t = (now - startTs) / 1000;
      const handSign = this.engine.handedness === "left" ? -1 : 1;

      if (t < 2.4) {
        // Phase 1: Glide S-Pen in Air View over center of 3D stage (triggers anti-hand tooltip!)
        const u = Math.min(1, t / 1.4);
        const x = rect.left + rect.width * (0.34 + 0.16 * u);
        const y = rect.top + rect.height * (0.56 - 0.06 * Math.sin(u * Math.PI));
        const tel = this.engine.ingestPenSample({
          pointerId: 901,
          phase: "air-view",
          x,
          y,
          pressure: 0,
          tiltX: 28 * handSign,
          tiltY: 24,
          source: "simulated",
          now,
        });
        this._renderVisual(tel);
        canvas.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            pointerId: 901,
            pointerType: "pen",
            clientX: x,
            clientY: y,
            pressure: 0,
            tiltX: 28 * handSign,
            tiltY: 24,
          })
        );
        this.els.statusPill.innerHTML = "<strong>Demo 1/3 · Air View:</strong> ventana emergente aparece lejos de tu mano.";
      } else if (t < 5.0) {
        // Phase 2: Press S-Pen smoothly 0% -> 88% -> 0% to demonstrate Pressure -> Compress!
        const u = (t - 2.4) / 2.6;
        const rawP = Math.sin(u * Math.PI) * 0.92;
        const x = rect.left + rect.width * 0.50;
        const y = rect.top + rect.height * 0.50;
        const tel = this.engine.ingestPenSample({
          pointerId: 901,
          phase: "contact",
          x,
          y,
          pressure: rawP,
          tiltX: 26 * handSign,
          tiltY: 22,
          source: "simulated",
          now,
        });
        this.simPressurePct = tel.pressurePct;
        this.els.slPress.value = String(tel.pressurePct);
        this.els.valPress.textContent = `${tel.pressurePct}%`;
        if (this.engine.pressureToCompress && this.onPressureChange) {
          this.onPressureChange(tel.pressurePct);
        }
        this._renderVisual(tel);
        this.els.statusPill.innerHTML = `<strong>Demo 2/3 · Presión S-Pen:</strong> ${tel.pressurePct}% → compresión directa.`;
      } else if (t < 6.6) {
        // Phase 3: Palm Rejection live test while S-Pen holds steady!
        if (!palmTested) {
          palmTested = true;
          this.runPalmRejectionTest();
        }
      } else {
        this.simPressurePct = 0;
        this.els.slPress.value = "0";
        this.els.valPress.textContent = "0%";
        if (this.engine.pressureToCompress && this.onPressureChange) {
          this.onPressureChange(0);
        }
        const endTel = this.engine.ingestPenSample({
          pointerId: 901,
          phase: "air-view",
          x: this.engine.telemetry.x,
          y: this.engine.telemetry.y,
          pressure: 0,
          tiltX: 28 * handSign,
          tiltY: 24,
          source: "simulated",
          now,
        });
        this.demoRunning = false;
        this._syncConsoleUi();
        this._renderVisual(endTel);
        this.els.statusPill.innerHTML = "<strong>Demo completa ✓</strong> Mueve tu S-Pen o cursor para probar.";
        return;
      }

      this._demoRaf = requestAnimationFrame(step);
    };

    this._demoRaf = requestAnimationFrame(step);
  }

  stopDemo() {
    this._demoStopRequested = true;
    this.demoRunning = false;
    if (this._demoRaf) {
      cancelAnimationFrame(this._demoRaf);
      this._demoRaf = null;
    }
    this._syncConsoleUi();
  }
}
