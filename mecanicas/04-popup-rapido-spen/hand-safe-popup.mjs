/**
 * Mecánica 04 — Ventana Emergente Rectangular Hover 2s (Air View) + Lápices y Goma Visuales Reales
 *
 * - Activada dejando el S-Pen (o cursor) quieto 2s en el aire SIN tocar pantalla (o botón ⚡ Ventana / clic derecho / Espacio)
 * - Rectángulo horizontal limpio con desplegables: Lápices ▾ | Goma ▾ | Grosor ▾ | Colores ▾ | Formas ▾ | Hoja ▾
 * - Sin ninguna barra lateral: toda la personalización de tu Pluma Perfecta, Plantilla Infinita y Hover vive aquí dentro
 * - Ilustraciones SVG realistas de los 9 lápices/tintas y de la goma bicapa
 * - Posicionamiento anti-oclusión de mano (0 px² bajo la mano diestra o zurda)
 */

import { PEN_CATALOG, SEMANTIC_COLORS, getPenProfile } from "../03-motor-lapices/pen-engine.mjs?v=4";

const VISUAL_META = {
  "graphite-fine": { kind: "pencil", body: "#d6b27c", tip: "#8b929e", tag: "2H" },
  "graphite-mid": { kind: "pencil", body: "#c49a62", tip: "#4b5563", tag: "HB" },
  "graphite-thick": { kind: "pencil-wide", body: "#4b5563", tip: "#1f2937", tag: "6B" },
  fineliner: { kind: "fineliner", body: "#334155", tip: null, tag: "0.4" },
  ballpoint: { kind: "ballpoint", body: "#1e3a5f", tip: null, tag: "Boli" },
  fountain: { kind: "fountain", body: "#1e293b", tip: null, tag: "Pluma" },
  calligraphy: { kind: "chisel", body: "#374151", tip: null, tag: "Bisel" },
  "brush-ink": { kind: "brush", body: "#27272a", tip: null, tag: "Pincel" },
  highlighter: { kind: "highlighter", body: "#fde047", tip: "#facc15", tag: "Dest." },
};

export function renderPenIllustrationSvg(penId, inkColor = "#155e8a", height = 52) {
  const meta = VISUAL_META[penId] || VISUAL_META.fountain;
  const col = meta.tip || inkColor || "#155e8a";
  const w = Math.max(12, Math.round(height * 0.46));

  if (meta.kind === "pencil" || meta.kind === "pencil-wide") {
    const tipW = meta.kind === "pencil-wide" ? 6 : 2.6;
    return `<svg width="${w}" height="${height}" viewBox="0 0 28 60" fill="none" aria-hidden="true">
      <polygon points="14,3 22,19 6,19" fill="#f3dfc1" stroke="#cbd5e1" stroke-width="0.6"/>
      <polygon points="14,3 ${14 + tipW},10 ${14 - tipW},10" fill="${col}"/>
      <rect x="6" y="19" width="16" height="41" rx="2" fill="${meta.body}"/>
      <rect x="11" y="19" width="6" height="41" fill="rgba(255,255,255,0.16)"/>
      <rect x="6" y="19" width="16" height="3" fill="rgba(0,0,0,0.12)"/>
    </svg>`;
  }
  if (meta.kind === "fineliner") {
    return `<svg width="${w}" height="${height}" viewBox="0 0 28 60" fill="none" aria-hidden="true">
      <rect x="13" y="3" width="2" height="7" rx="1" fill="${col}"/>
      <polygon points="11.5,10 16.5,10 20,21 8,21" fill="#cbd5e1"/>
      <rect x="7" y="21" width="14" height="39" rx="2" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="0.8"/>
      <rect x="7" y="24" width="14" height="6" fill="${col}"/>
      <rect x="12" y="32" width="4" height="24" rx="1.5" fill="${col}" opacity="0.22"/>
    </svg>`;
  }
  if (meta.kind === "ballpoint") {
    return `<svg width="${w}" height="${height}" viewBox="0 0 28 60" fill="none" aria-hidden="true">
      <circle cx="14" cy="4.5" r="1.6" fill="${col}"/>
      <polygon points="12.5,5.5 15.5,5.5 21,21 7,21" fill="#e2e8f0" stroke="#94a3b8" stroke-width="0.6"/>
      <rect x="7" y="21" width="14" height="39" rx="2.5" fill="${col}"/>
      <rect x="10" y="21" width="3" height="39" fill="rgba(255,255,255,0.22)"/>
      <rect x="7" y="27" width="14" height="10" fill="rgba(15,23,42,0.18)"/>
    </svg>`;
  }
  if (meta.kind === "fountain") {
    return `<svg width="${w}" height="${height}" viewBox="0 0 28 60" fill="none" aria-hidden="true">
      <path d="M14 2 L19 14 L17 21 L11 21 L9 14 Z" fill="#e2e8f0" stroke="#64748b" stroke-width="0.8"/>
      <line x1="14" y1="2.5" x2="14" y2="14" stroke="#334155" stroke-width="1"/>
      <circle cx="14" cy="14" r="1.3" fill="#334155"/>
      <rect x="7" y="21" width="14" height="3.5" rx="1" fill="#d97706"/>
      <rect x="6.5" y="24.5" width="15" height="35.5" rx="2.5" fill="#1e293b"/>
      <rect x="6.5" y="29" width="15" height="4" fill="${col}"/>
    </svg>`;
  }
  if (meta.kind === "chisel") {
    return `<svg width="${w}" height="${height}" viewBox="0 0 28 60" fill="none" aria-hidden="true">
      <polygon points="9,8 19,4 19,14 9,14" fill="${col}"/>
      <polygon points="8,14 20,14 22,23 6,23" fill="#cbd5e1"/>
      <rect x="6" y="23" width="16" height="37" rx="2" fill="#334155"/>
      <rect x="6" y="28" width="16" height="5" fill="${col}"/>
    </svg>`;
  }
  if (meta.kind === "brush") {
    return `<svg width="${w}" height="${height}" viewBox="0 0 28 60" fill="none" aria-hidden="true">
      <path d="M14 2 C17 7 19 13 18 19 L10 19 C9 13 11 7 14 2 Z" fill="${col}"/>
      <rect x="8.5" y="19" width="11" height="6" rx="1" fill="#cbd5e1"/>
      <rect x="7.5" y="25" width="13" height="35" rx="2.5" fill="#27272a"/>
      <rect x="7.5" y="30" width="13" height="4" fill="${col}" opacity="0.85"/>
    </svg>`;
  }
  return `<svg width="${w}" height="${height}" viewBox="0 0 28 60" fill="none" aria-hidden="true">
    <polygon points="8,9 20,4 20,15 8,15" fill="${col}" opacity="0.9"/>
    <polygon points="6,15 22,15 23,23 5,23" fill="#e2e8f0"/>
    <rect x="5" y="23" width="18" height="37" rx="2.5" fill="${col}" stroke="rgba(0,0,0,0.12)" stroke-width="0.8"/>
    <rect x="5" y="28" width="18" height="7" fill="rgba(255,255,255,0.45)"/>
  </svg>`;
}

export function renderEraserIllustrationSvg(size = 22) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 28 28" fill="none" aria-hidden="true">
    <g transform="rotate(-18 14 14)">
      <rect x="5" y="5" width="18" height="19" rx="3.5" fill="#fda4af" stroke="#e11d48" stroke-width="1"/>
      <rect x="5" y="15" width="18" height="9" rx="2" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.9"/>
      <line x1="5" y1="15" x2="23" y2="15" stroke="#94a3b8" stroke-width="1"/>
    </g>
  </svg>`;
}

export function getPenShortTag(penId) {
  return VISUAL_META[penId]?.tag || getPenProfile(penId).badge;
}

const SHAPE_DEFS = [
  { id: "line", name: "Línea", svg: `<line x1="4" y1="20" x2="20" y2="4" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>` },
  { id: "arrow", name: "Flecha", svg: `<path d="M4 20L20 4M20 4H12M20 4V12" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>` },
  { id: "rect", name: "Caja", svg: `<rect x="4" y="6" width="16" height="12" rx="2" stroke="currentColor" stroke-width="2" fill="none"/>` },
  { id: "ellipse", name: "Óvalo", svg: `<ellipse cx="12" cy="12" rx="8" ry="6" stroke="currentColor" stroke-width="2" fill="none"/>` },
  { id: "ruler", name: "Regla", svg: `<rect x="3" y="8" width="18" height="8" rx="1.5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M7 8v3M11 8v4M15 8v3" stroke="currentColor" stroke-width="1.6"/>` },
];

const PAPER_ITEMS = [
  { id: "paper-blank", label: "Blanco" },
  { id: "paper-warm", label: "Cálido" },
  { id: "dotted", label: "Punteado" },
  { id: "lined", label: "Rayado" },
  { id: "grid", label: "Cuadrícula" },
  { id: "dark-board", label: "Pizarra" },
];

export class HandSafeQuickPopup {
  constructor({
    spenEngine,
    favorites = [],
    onSelectFavorite,
    onSelectPen,
    onSelectColor,
    onSelectSize,
    onSelectTool,
    onUpdatePenParams,
    onSelectPaper,
    onUpdateHover,
    onAction,
  } = {}) {
    this.spenEngine = spenEngine;
    this.favorites = favorites;
    this.onSelectFavorite = onSelectFavorite;
    this.onSelectPen = onSelectPen;
    this.onSelectColor = onSelectColor;
    this.onSelectSize = onSelectSize;
    this.onSelectTool = onSelectTool;
    this.onUpdatePenParams = onUpdatePenParams;
    this.onSelectPaper = onSelectPaper;
    this.onUpdateHover = onUpdateHover;
    this.onAction = onAction;

    this.visible = false;
    this.lastAnchor = null;
    this.openTab = null; // null | "pens" | "eraser" | "size" | "colors" | "shapes" | "sheet"
    this.variant = "A";

    this.activeState = {
      penId: "fountain",
      color: "#14181f",
      size: 2.6,
      toolMode: "draw",
      shapeType: "line",
      rulerActive: false,
      paperId: "paper-blank",
      pressureInfluence: 0.94,
      smoothing: 0.52,
      hoverEnabled: true,
      hoverDwellMs: 2000,
      holdToSnap: true,
      handedness: "right",
    };

    this.el = document.createElement("aside");
    this.el.id = "spen-quick-popup";
    this.el.className = "quick-popup-v2";
    this.el.setAttribute("role", "dialog");
    this.el.setAttribute("aria-label", "Ventana emergente rápida S-Pen");
    this.el.hidden = true;
    document.body.appendChild(this.el);

    this._bindOutsideClose();
  }

  setFavorites(favorites) {
    this.favorites = favorites;
    if (this.visible) this.render();
  }

  syncState(state) {
    this.activeState = { ...this.activeState, ...state };
    if (this.visible) this.render();
  }

  openAt(clientX, clientY, triggerSource = "hover-dwell") {
    this.visible = true;
    this.openTab = null;
    this.el.hidden = false;
    this.render();

    const anchor = this._positionNear(clientX, clientY);
    this.lastAnchor = { ...anchor, tipX: clientX, tipY: clientY, triggerSource };
    this.el.classList.remove("is-entering");
    void this.el.offsetWidth;
    this.el.classList.add("is-entering");
    return this.lastAnchor;
  }

  _positionNear(clientX, clientY) {
    const rect = this.el.getBoundingClientRect();
    const boxW = Math.max(260, rect.width || 460);
    const boxH = Math.max(52, rect.height || 60);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let anchor = {
      x: Math.max(12, Math.min(vw - boxW - 12, clientX - boxW * 0.5)),
      y: Math.max(14, Math.min(vh - boxH - 64, clientY - boxH - 18)),
      quadrant: "top-center",
      occluded: false,
      occlusionPx2: 0,
      hand: "right",
    };

    if (this.spenEngine) {
      anchor = this.spenEngine.computeSafePopupPosition(clientX, clientY, boxW, boxH, vw, vh, {
        gap: 18,
        pad: 12,
      });
      const check = this.spenEngine.measurePopupOcclusion(
        { left: anchor.x, top: anchor.y, right: anchor.x + boxW, bottom: anchor.y + boxH },
        clientX,
        clientY
      );
      anchor.occluded = check.occluded;
      anchor.occlusionPx2 = check.areaPx2;
    }

    this.el.style.left = `${anchor.x}px`;
    this.el.style.top = `${anchor.y}px`;
    this.el.dataset.quadrant = anchor.quadrant;
    return { ...anchor, boxW, boxH };
  }

  close() {
    this.visible = false;
    this.openTab = null;
    this.el.hidden = true;
  }

  toggleAt(clientX, clientY, source = "toggle") {
    if (this.visible) {
      this.close();
      return null;
    }
    return this.openAt(clientX, clientY, source);
  }

  _bindOutsideClose() {
    document.addEventListener("pointerdown", (e) => {
      if (!this.visible) return;
      if (e.target.closest("#spen-quick-popup")) return;
      if (e.target.closest("#btn-open-popup-mini")) return;
      this.close();
    });
  }

  _renderDropdownHtml() {
    if (!this.openTab) return "";
    const st = this.activeState;

    if (this.openTab === "pens") {
      const activeProf = getPenProfile(st.penId);
      const pressPct = Math.round((st.pressureInfluence ?? activeProf.pressureInfluence) * 100);
      const smoothPct = Math.round((st.smoothing ?? activeProf.smoothing) * 100);
      return `
        <div class="qp2-dropdown">
          <div class="qp2-dd-head">
            <strong>Lápices, Grafito y Pluma</strong>
            <span>${activeProf.label}</span>
          </div>
          <div class="qp2-pen-tray">
            ${PEN_CATALOG.map((p) => {
              const sel = st.toolMode === "draw" && st.penId === p.id;
              return `<button type="button" class="qp2-pen-item ${sel ? "is-selected" : ""}" data-pick-pen="${p.id}" title="${p.label}">
                ${renderPenIllustrationSvg(p.id, p.family === "highlighter" ? "#fde047" : st.color, 46)}
                <span>${getPenShortTag(p.id)}</span>
              </button>`;
            }).join("")}
          </div>
          <div class="qp2-mini-sliders">
            <label>
              <span>Presión <b>${pressPct}%</b></span>
              <input id="qp2-press-sl" type="range" min="0" max="100" value="${pressPct}" />
            </label>
            <label>
              <span>Fluidez <b>${smoothPct}%</b></span>
              <input id="qp2-smooth-sl" type="range" min="0" max="90" value="${smoothPct}" />
            </label>
          </div>
        </div>`;
    }

    if (this.openTab === "eraser") {
      const isStroke = st.toolMode === "eraser-stroke";
      const isArea = st.toolMode === "eraser-area";
      return `
        <div class="qp2-dropdown">
          <div class="qp2-dd-head">
            <strong>Goma de borrar</strong>
            <span>Sin «tachar para borrar»</span>
          </div>
          <div class="qp2-eraser-grid">
            <button type="button" class="qp2-er-card ${isStroke ? "is-selected" : ""}" data-er-mode="eraser-stroke">
              ${renderEraserIllustrationSvg(30)}
              <div><strong>Goma por Trazo</strong><small>Toca una línea y la borra entera</small></div>
            </button>
            <button type="button" class="qp2-er-card ${isArea ? "is-selected" : ""}" data-er-mode="eraser-area">
              <span class="qp2-er-prec-icon"><span></span></span>
              <div><strong>Goma Precisión</strong><small>Borra solo la zona tocada</small></div>
            </button>
          </div>
        </div>`;
    }

    if (this.openTab === "size") {
      const presets = [1.2, 2.2, 3.6, 6.2, 12];
      return `
        <div class="qp2-dropdown">
          <div class="qp2-dd-head">
            <strong>Grosor del trazo</strong>
            <span class="qp2-mono">${st.size.toFixed(1)} px</span>
          </div>
          <div class="qp2-size-row">
            <div class="qp2-size-dots">
              ${presets
                .map((v) => {
                  const dot = Math.min(18, Math.max(4, Math.round(v * 2.1)));
                  const sel = Math.abs(st.size - v) < 0.35;
                  return `<button type="button" class="qp2-dot-btn ${sel ? "is-selected" : ""}" data-pick-sz="${v}" title="${v} px">
                    <span style="width:${dot}px;height:${dot}px;background:${st.color};"></span>
                  </button>`;
                })
                .join("")}
            </div>
            <input id="qp2-size-slider" type="range" min="0.6" max="24" step="0.2" value="${st.size}" />
          </div>
          <div class="qp2-preview-strip">
            <svg width="240" height="22" viewBox="0 0 240 22">
              <path d="M10 15 Q 68 2, 120 12 T 230 10" stroke="${st.color}" stroke-width="${Math.min(18, st.size)}" fill="none" stroke-linecap="round"/>
            </svg>
          </div>
        </div>`;
    }

    if (this.openTab === "colors") {
      return `
        <div class="qp2-dropdown">
          <div class="qp2-dd-head">
            <strong>Colores y Destacadores</strong>
            <span>1 toque cambia tinta</span>
          </div>
          <div class="qp2-color-grid">
            ${SEMANTIC_COLORS.map((c) => {
              const sel = st.color.toLowerCase() === c.hex.toLowerCase();
              return `<button type="button" class="qp2-color-chip ${sel ? "is-selected" : ""}" data-pick-col="${c.hex}" title="${c.name}">
                <span class="qp2-swatch" style="background:${c.hex};"></span>
                <small>${c.shortRole}</small>
              </button>`;
            }).join("")}
          </div>
        </div>`;
    }

    if (this.openTab === "shapes") {
      return `
        <div class="qp2-dropdown">
          <div class="qp2-dd-head">
            <strong>Líneas, Formas y Regla</strong>
            <label class="qp2-inline-chk"><input id="qp2-hold-snap" type="checkbox" ${st.holdToSnap ? "checked" : ""} /> Sostener 0.4s → Recta</label>
          </div>
          <div class="qp2-shape-grid">
            ${SHAPE_DEFS.map((sh) => {
              const sel = sh.id === "ruler" ? st.rulerActive : (st.toolMode === "shape" && st.shapeType === sh.id);
              return `<button type="button" class="qp2-shape-btn ${sel ? "is-selected" : ""}" data-pick-sh="${sh.id}">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none">${sh.svg}</svg>
                <span>${sh.name}</span>
              </button>`;
            }).join("")}
          </div>
        </div>`;
    }

    if (this.openTab === "sheet") {
      return `
        <div class="qp2-dropdown">
          <div class="qp2-dd-head">
            <strong>Plantilla Infinita y Hover</strong>
            <span>Sin barras laterales</span>
          </div>
          <div class="qp2-paper-grid">
            ${PAPER_ITEMS.map((p) => `<button type="button" class="qp2-paper-pill ${st.paperId === p.id ? "is-selected" : ""}" data-pick-paper="${p.id}">${p.label}</button>`).join("")}
          </div>
          <div class="qp2-hover-row">
            <label class="qp2-inline-chk"><input id="qp2-hover-on" type="checkbox" ${st.hoverEnabled ? "checked" : ""} /> Hover sin tocar</label>
            <div class="qp2-seg">
              ${[1000, 1500, 2000]
                .map((ms) => `<button type="button" class="${Number(st.hoverDwellMs) === ms ? "is-selected" : ""}" data-hover-ms="${ms}">${(ms / 1000).toFixed(1)}s</button>`)
                .join("")}
            </div>
            <div class="qp2-seg">
              <button type="button" class="${st.handedness !== "left" ? "is-selected" : ""}" data-hand="right">Diestro</button>
              <button type="button" class="${st.handedness === "left" ? "is-selected" : ""}" data-hand="left">Zurdo</button>
            </div>
          </div>
          <div class="qp2-sheet-actions">
            <button type="button" class="qp2-act-btn is-teal" data-act="copy-ai">📋 Copiar PNG HD para IA</button>
            <button type="button" class="qp2-act-btn" data-act="crop-ai">✂ Recortar zona</button>
            <button type="button" class="qp2-act-btn is-danger" data-act="clear-sheet">Limpiar hoja</button>
          </div>
        </div>`;
    }

    return "";
  }

  render() {
    const st = this.activeState;
    const dotPx = Math.max(5, Math.min(15, Math.round(st.size * 2.1)));
    const isEraser = st.toolMode === "eraser-stroke" || st.toolMode === "eraser-area";

    const barHtml = `
      <div class="qp2-bar qp2-bar-a">
        <button type="button" class="qp2-tab ${this.openTab === "pens" ? "is-open" : ""}" data-tab="pens">
          ${renderPenIllustrationSvg(st.penId, st.penId === "highlighter" ? "#fde047" : st.color, 22)}
          <span>Lápices</span><em>▾</em>
        </button>
        <button type="button" class="qp2-tab ${this.openTab === "eraser" || isEraser ? "is-open" : ""}" data-tab="eraser">
          ${renderEraserIllustrationSvg(19)}
          <span>Goma</span><em>▾</em>
        </button>
        <button type="button" class="qp2-tab ${this.openTab === "size" ? "is-open" : ""}" data-tab="size">
          <span class="qp2-sz-dot" style="width:${dotPx}px;height:${dotPx}px;background:${st.color};"></span>
          <span>Grosor</span><em>▾</em>
        </button>
        <button type="button" class="qp2-tab ${this.openTab === "colors" ? "is-open" : ""}" data-tab="colors">
          <span class="qp2-col-dot" style="background:${st.color};"></span>
          <span>Colores</span><em>▾</em>
        </button>
        <button type="button" class="qp2-tab ${this.openTab === "shapes" || st.toolMode === "shape" ? "is-open" : ""}" data-tab="shapes">
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="9" width="7" height="7" rx="1.2"/><circle cx="13.5" cy="6.5" r="3.5"/><path d="M11.5 16L17 10.5" stroke-linecap="round"/></svg>
          <span>Formas</span><em>▾</em>
        </button>
        <button type="button" class="qp2-tab ${this.openTab === "sheet" ? "is-open" : ""}" data-tab="sheet">
          <span>Hoja</span><em>▾</em>
        </button>
      </div>`;

    this.el.innerHTML = `${this._renderDropdownHtml()}${barHtml}`;

    this.el.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const t = btn.dataset.tab;
        this.openTab = this.openTab === t ? null : t;
        this.render();
        if (this.lastAnchor) this._positionNear(this.lastAnchor.tipX, this.lastAnchor.tipY);
      });
    });

    this.el.querySelectorAll("[data-pick-pen]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onSelectPen) this.onSelectPen(btn.dataset.pickPen);
        this.close();
      });
    });

    const pressSl = this.el.querySelector("#qp2-press-sl");
    if (pressSl) {
      pressSl.addEventListener("input", (e) => {
        if (this.onUpdatePenParams) this.onUpdatePenParams({ pressureInfluence: Number(e.target.value) / 100 });
      });
    }
    const smoothSl = this.el.querySelector("#qp2-smooth-sl");
    if (smoothSl) {
      smoothSl.addEventListener("input", (e) => {
        if (this.onUpdatePenParams) this.onUpdatePenParams({ smoothing: Number(e.target.value) / 100 });
      });
    }

    this.el.querySelectorAll("[data-er-mode]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onSelectTool) this.onSelectTool(btn.dataset.erMode, null);
        this.close();
      });
    });

    this.el.querySelectorAll("[data-pick-sz]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onSelectSize) this.onSelectSize(Number(btn.dataset.pickSz));
      });
    });

    const slider = this.el.querySelector("#qp2-size-slider");
    if (slider) {
      slider.addEventListener("input", (e) => {
        if (this.onSelectSize) this.onSelectSize(Number(e.target.value));
      });
    }

    this.el.querySelectorAll("[data-pick-col]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onSelectColor) this.onSelectColor(btn.dataset.pickCol);
        this.close();
      });
    });

    this.el.querySelectorAll("[data-pick-sh]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const sh = btn.dataset.pickSh;
        if (sh === "ruler") {
          if (this.onAction) this.onAction("toggle-ruler");
        } else if (this.onSelectTool) {
          this.onSelectTool("shape", sh);
        }
        this.close();
      });
    });

    const holdChk = this.el.querySelector("#qp2-hold-snap");
    if (holdChk) {
      holdChk.addEventListener("change", (e) => {
        if (this.onAction) this.onAction("hold-snap", e.target.checked);
      });
    }

    this.el.querySelectorAll("[data-pick-paper]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onSelectPaper) this.onSelectPaper(btn.dataset.pickPaper);
      });
    });

    const hoverChk = this.el.querySelector("#qp2-hover-on");
    if (hoverChk) {
      hoverChk.addEventListener("change", (e) => {
        if (this.onUpdateHover) this.onUpdateHover({ hoverEnabled: e.target.checked });
      });
    }

    this.el.querySelectorAll("[data-hover-ms]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onUpdateHover) this.onUpdateHover({ hoverDwellMs: Number(btn.dataset.hoverMs) });
      });
    });

    this.el.querySelectorAll("[data-hand]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onUpdateHover) this.onUpdateHover({ handedness: btn.dataset.hand });
      });
    });

    this.el.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.onAction) this.onAction(btn.dataset.act);
        this.close();
      });
    });
  }
}
