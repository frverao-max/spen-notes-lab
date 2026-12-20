/**
 * Mecánica 04 — Menú Desplegable Unificado (Fijo Arriba + Ventana Emergente por 3 Toques Rápidos)
 *
 * - Ilustraciones SVG realistas de los 9 lápices/tintas y de la goma bicapa
 * - Reutiliza los mismos desplegables limpios tanto en el menú fijo superior como en la ventana emergente
 * - Disparador por defecto: 3 toques rápidos con el lápiz (0 aperturas fantasma, 0 puntos de tinta)
 * - Modo Hover 2s opcional desde Hoja ▾
 */

import { CORE_PEN_IDS, PEN_CATALOG, SEMANTIC_COLORS, getPenProfile } from "../03-motor-lapices/pen-engine.mjs?v=16";

const VISUAL_META = {
  "graphite-fine": { kind: "pencil", body: "#d6b27c", tip: "#8b929e", tag: "2H" },
  "graphite-mid": { kind: "pencil", body: "#c49a62", tip: "#4b5563", tag: "Mina" },
  "graphite-thick": { kind: "pencil-wide", body: "#4b5563", tip: "#1f2937", tag: "6B" },
  fineliner: { kind: "fineliner", body: "#334155", tip: null, tag: "P. Fina" },
  ballpoint: { kind: "ballpoint", body: "#1e3a5f", tip: null, tag: "Boli" },
  fountain: { kind: "fountain", body: "#1e293b", tip: null, tag: "Pluma" },
  calligraphy: { kind: "chisel", body: "#374151", tip: null, tag: "Bisel" },
  "brush-ink": { kind: "brush", body: "#27272a", tip: null, tag: "Pincel" },
  highlighter: { kind: "highlighter", body: "#fde047", tip: "#facc15", tag: "Destac." },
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
  { id: "ecg", label: "ECG" },
  { id: "dark-board", label: "Pizarra" },
];

/**
 * Update numeric slider labels & SVG preview stroke in-place WITHOUT tearing down DOM mid-drag!
 */
export function syncLiveSliderReadouts(container, st) {
  if (!container) return;
  const setTxt = (sel, txt) => {
    const el = container.querySelector(sel);
    if (el) el.textContent = txt;
  };
  setTxt('[data-val="size"]', `${st.size.toFixed(1)} px`);
  setTxt('[data-val="press"]', `${Math.round((st.pressureInfluence ?? 0.8) * 100)}%`);
  setTxt('[data-val="smooth"]', `${Math.round((st.smoothing ?? 0.55) * 100)}%`);
  setTxt('[data-val="taper"]', `${Math.round((st.taper ?? 0.5) * 100)}%`);
  setTxt('[data-val="grain"]', `${Math.round((st.grain ?? 0) * 100)}%`);
  setTxt('[data-val="opacity"]', `${Math.round((st.opacity ?? 0.98) * 100)}%`);
  if (st.eraserSize != null) setTxt('[data-val="eraser-sz"]', `${Math.round(st.eraserSize)} px`);

  container.querySelectorAll('[data-preview-path]').forEach((path) => {
    path.setAttribute("stroke", st.color);
    path.setAttribute("stroke-width", String(Math.min(18, Math.max(0.35, st.size))));
    path.setAttribute("stroke-opacity", String(st.opacity ?? 0.98));
  });
}

/**
 * Shared dropdown panel HTML used by BOTH the Fixed Top Menu and the Floating 3-Tap Popup.
 */
export function buildDropdownPanelHtml(tab, st) {
  if (!tab) return "";

  if (tab === "pens") {
    const activeProf = getPenProfile(st.penId);
    const pressPct = Math.round((st.pressureInfluence ?? activeProf.pressureInfluence) * 100);
    const smoothPct = Math.round((st.smoothing ?? activeProf.smoothing) * 100);
    const taperPct = Math.round((st.taper ?? activeProf.taperEnd ?? 0.4) * 100);
    const grainPct = Math.round((st.grain ?? activeProf.grain ?? 0) * 100);
    const opPct = Math.round((st.opacity ?? activeProf.opacity ?? 0.98) * 100);
    const favs = st.favorites || [];
    const showAll = Boolean(st.showAllPens);
    const visiblePens = showAll
      ? PEN_CATALOG
      : CORE_PEN_IDS.map((id) => PEN_CATALOG.find((p) => p.id === id)).filter(Boolean);
    const svgH = showAll ? 42 : 48;
    const isHl = activeProf.family === "highlighter";
    const hlColors = [
      { hex: "#fde047", title: "Amarillo" },
      { hex: "#6ee7b7", title: "Menta" },
      { hex: "#fda4af", title: "Coral" },
      { hex: "#93c5fd", title: "Celeste" },
    ];

    return `
      <div class="qp2-dropdown qp2-dropdown-pens">
        <div class="qp2-dd-head">
          <strong>${activeProf.label}</strong>
          <div class="qp2-head-actions">
            <button type="button" class="qp2-mini-pill ${showAll ? "is-all-open" : ""}" data-act="toggle-all-pens" title="${showAll ? "Volver a tus 4 lápices clave" : "Ver los otros 5 lápices adicionales"}">${showAll ? "Solo mis 4" : "Ver todos (9)"}</button>
            <button type="button" class="qp2-mini-pill is-save" data-act="save-fav" title="Guardar este lápiz personalizado en tus favoritos">💾 Guardar</button>
            <button type="button" class="qp2-mini-pill" data-act="reset-pen" title="Restaurar este lápiz a sus valores base">↺</button>
            <button type="button" class="qp2-mini-pill is-done" data-act="close-dd" title="Cerrar y escribir">✓ Listo</button>
          </div>
        </div>

        <div class="qp2-fav-strip" aria-label="Lápices guardados">
          <span class="qp2-fav-tag">⭐</span>
          ${favs
            .map((f) => {
              const active = st.activeFavId === f.id;
              return `<div class="qp2-fav-chip ${active ? "is-selected" : ""}">
                <button type="button" class="qp2-fav-main" data-load-fav="${f.id}" title="${f.name} (${f.size.toFixed(1)}px)">
                  <span class="qp2-fav-dot" style="background:${f.color};"></span>
                  <span>${f.name}</span>
                </button>
                <button type="button" class="qp2-fav-del" data-del-fav="${f.id}" title="Quitar guardado">×</button>
              </div>`;
            })
            .join("")}
        </div>

        <div class="qp2-pen-tray ${showAll ? "" : "is-core-4"}">
          ${visiblePens.map((p) => {
            const sel = st.toolMode === "draw" && st.penId === p.id;
            const mem = st.penProfiles?.[p.id];
            const penColor = p.family === "highlighter" ? (mem?.color || "#fde047") : (mem?.color || st.color);
            const penSize = mem?.size ?? p.baseSize;
            return `<button type="button" class="qp2-pen-item ${sel ? "is-selected" : ""}" data-pick-pen="${p.id}" title="${p.label} (${penSize.toFixed(1)} px)">
              ${renderPenIllustrationSvg(p.id, penColor, svgH)}
              <span>${getPenShortTag(p.id)}</span>
              <small class="qp2-pen-sz">${penSize.toFixed(1)}</small>
            </button>`;
          }).join("")}
        </div>

        ${
          isHl
            ? `<div class="qp2-hl-strip">
                <label class="qp2-inline-chk"><input data-chk="hl-straight" type="checkbox" ${st.straightLock ? "checked" : ""} /> 📏 Línea recta automática</label>
                <div class="qp2-hl-swatches">
                  ${hlColors
                    .map(
                      (c) => `<button type="button" class="qp2-hl-dot ${st.color.toLowerCase() === c.hex ? "is-selected" : ""}" data-pick-hl-col="${c.hex}" style="background:${c.hex};" title="${c.title}"></button>`
                    )
                    .join("")}
                </div>
              </div>`
            : ""
        }

        <div class="qp2-preview-strip qp2-preview-compact">
          <svg width="280" height="22" viewBox="0 0 280 22">
            <path data-preview-path="1" d="M12 15 Q 72 2, 140 12 T 268 10" stroke="${st.color}" stroke-width="${Math.min(18, Math.max(0.35, st.size))}" stroke-opacity="${st.opacity ?? activeProf.opacity}" fill="none" stroke-linecap="round"/>
          </svg>
        </div>

        <div class="qp2-tune-grid">
          <label>
            <span>Grosor <b data-val="size">${st.size.toFixed(1)} px</b></span>
            <input data-sl="size" type="range" min="${activeProf.minSize || 0.2}" max="${Math.min(32, activeProf.maxSize || 12)}" step="0.1" value="${st.size}" />
          </label>
          <label>
            <span>Fluidez <b data-val="smooth">${smoothPct}%</b></span>
            <input data-sl="smooth" type="range" min="0" max="90" step="1" value="${smoothPct}" />
          </label>
          <label>
            <span>Presión <b data-val="press">${pressPct}%</b></span>
            <input data-sl="press" type="range" min="0" max="100" step="1" value="${pressPct}" />
          </label>
          <label>
            <span>Punta afilada <b data-val="taper">${taperPct}%</b></span>
            <input data-sl="taper" type="range" min="0" max="100" step="1" value="${taperPct}" />
          </label>
          <label>
            <span>Textura / Mina <b data-val="grain">${grainPct}%</b></span>
            <input data-sl="grain" type="range" min="0" max="90" step="1" value="${grainPct}" />
          </label>
          <label>
            <span>Opacidad tinta <b data-val="opacity">${opPct}%</b></span>
            <input data-sl="opacity" type="range" min="25" max="100" step="1" value="${opPct}" />
          </label>
        </div>
      </div>`;
  }

  if (tab === "eraser") {
    const isStroke = st.toolMode === "eraser-stroke";
    const isArea = st.toolMode === "eraser-area";
    const erSz = Math.round(st.eraserSize ?? 14);
    const erPresets = [6, 12, 20, 32];
    return `
      <div class="qp2-dropdown">
        <div class="qp2-dd-head">
          <strong>Goma quirúrgica</strong>
          <span class="qp2-mono" data-val="eraser-sz">${erSz} px</span>
        </div>
        <div class="qp2-eraser-grid">
          <button type="button" class="qp2-er-card ${isStroke ? "is-selected" : ""}" data-er-mode="eraser-stroke">
            ${renderEraserIllustrationSvg(30)}
            <div><strong>Goma por Trazo</strong><small>Toca una línea y la borra entera</small></div>
          </button>
          <button type="button" class="qp2-er-card ${isArea ? "is-selected" : ""}" data-er-mode="eraser-area">
            <span class="qp2-er-prec-icon"><span></span></span>
            <div><strong>Goma Precisión</strong><small>Recorta solo la zona exacta</small></div>
          </button>
        </div>
        <div class="qp2-er-tune">
          <div class="qp2-er-sz-row">
            <span class="qp2-trigger-lbl">Tamaño:</span>
            <div class="qp2-seg">
              ${erPresets
                .map((v) => `<button type="button" class="${Math.abs(erSz - v) <= 2 ? "is-selected" : ""}" data-er-sz="${v}">${v}</button>`)
                .join("")}
            </div>
            <input data-sl="eraser-sz" type="range" min="5" max="44" step="1" value="${erSz}" />
          </div>
          <div class="qp2-hover-row">
            <label class="qp2-inline-chk" title="Borra solo resaltador amarillo/color sin tocar jamás tu texto escrito debajo">
              <input data-chk="erase-hl-only" type="checkbox" ${st.eraseHighlighterOnly ? "checked" : ""} /> 🖍️ Solo borra destacador (protege tu letra)
            </label>
            <button type="button" class="qp2-mini-pill is-done" data-act="close-dd">✓ Listo</button>
          </div>
        </div>
      </div>`;
  }

  if (tab === "size") {
    const presets = [0.3, 0.4, 0.6, 0.9, 1.4, 2.2];
    return `
      <div class="qp2-dropdown">
        <div class="qp2-dd-head">
          <strong>Grosor del lápiz actual</strong>
          <div class="qp2-step-ctrl">
            <button type="button" class="qp2-step-btn" data-sz-step="-0.1" title="Más fino (−0.1 px)">−</button>
            <span class="qp2-mono" data-val="size">${st.size.toFixed(1)} px</span>
            <button type="button" class="qp2-step-btn" data-sz-step="0.1" title="Más grueso (+0.1 px)">+</button>
          </div>
        </div>
        <div class="qp2-size-row">
          <div class="qp2-size-dots">
            ${presets
              .map((v) => {
                const dot = Math.min(18, Math.max(3, Math.round(v * 4.5)));
                const sel = Math.abs(st.size - v) < 0.08;
                return `<button type="button" class="qp2-dot-btn ${sel ? "is-selected" : ""}" data-pick-sz="${v}" title="${v} px">
                  <span style="width:${dot}px;height:${dot}px;background:${st.color};"></span>
                </button>`;
              })
              .join("")}
          </div>
          <input data-sl="size" type="range" min="0.2" max="12" step="0.1" value="${st.size}" />
        </div>
        <div class="qp2-preview-strip">
          <svg width="260" height="22" viewBox="0 0 260 22">
            <path data-preview-path="1" d="M10 15 Q 72 2, 130 12 T 250 10" stroke="${st.color}" stroke-width="${Math.min(18, Math.max(0.35, st.size))}" stroke-opacity="${st.opacity ?? 0.98}" fill="none" stroke-linecap="round"/>
          </svg>
        </div>
      </div>`;
  }

  if (tab === "colors") {
    return `
      <div class="qp2-dropdown">
        <div class="qp2-dd-head">
          <strong>Colores y Destacadores</strong>
          <span>Se guarda en tu lápiz actual</span>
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

  if (tab === "shapes") {
    return `
      <div class="qp2-dropdown">
        <div class="qp2-dd-head">
          <strong>Líneas, Formas y Regla</strong>
          <label class="qp2-inline-chk"><input data-chk="hold-snap" type="checkbox" ${st.holdToSnap ? "checked" : ""} /> Sostener 0.4s → Recta</label>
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

  if (tab === "sheet") {
    const mode = st.popupTriggerMode || "off";
    const barrel = st.barrelAction || "popup";
    const sp = st.paperSpacing || 28;
    const op = st.paperOpacity || 1.0;
    const zPct = Math.round((st.zoom || 1) * 100);
    const spacings = [
      { v: 20, l: "20" },
      { v: 28, l: "28" },
      { v: 38, l: "38" },
      { v: 50, l: "50" },
    ];
    const intensities = [
      { v: 0.55, l: "Suave" },
      { v: 1.0, l: "Normal" },
      { v: 1.65, l: "Nítida" },
    ];
    const zoomPresets = [
      { z: 1.0, l: "100%" },
      { z: 1.5, l: "150%" },
      { z: 2.0, l: "200%" },
      { z: 3.0, l: "300%" },
    ];

    return `
      <div class="qp2-dropdown qp2-dropdown-sheet">
        <div class="qp2-dd-head">
          <strong>Hoja Infinita (→ ∞ · ↓ ∞) <small class="qp2-ver-tag">v16</small></strong>
          <label class="qp2-inline-chk"><input data-chk="tap-debug" type="checkbox" ${st.tapDebugEnabled ? "checked" : ""} /> 🔬 Ver toques</label>
        </div>
        <div class="qp2-paper-grid qp2-paper-grid-7">
          ${PAPER_ITEMS.map((p) => `<button type="button" class="qp2-paper-pill ${st.paperId === p.id ? "is-selected" : ""}" data-pick-paper="${p.id}">${p.label}</button>`).join("")}
        </div>

        <div class="qp2-sheet-tune">
          <div class="qp2-hover-row">
            <span class="qp2-trigger-lbl">Espaciado:</span>
            <div class="qp2-seg">
              ${spacings.map((s) => `<button type="button" class="${sp === s.v ? "is-selected" : ""}" data-paper-sp="${s.v}">${s.l}</button>`).join("")}
            </div>
            <label class="qp2-inline-chk"><input data-chk="margin-line" type="checkbox" ${st.showMarginLine ? "checked" : ""} /> Margen</label>
          </div>
          <div class="qp2-hover-row">
            <span class="qp2-trigger-lbl">Guías:</span>
            <div class="qp2-seg">
              ${intensities.map((it) => `<button type="button" class="${Math.abs(op - it.v) < 0.15 ? "is-selected" : ""}" data-paper-op="${it.v}">${it.l}</button>`).join("")}
            </div>
            <button type="button" class="qp2-mini-pill" data-act="zoom-origin" title="Volver al inicio arriba-izquierda (100%)">↖ Inicio</button>
          </div>
          <div class="qp2-hover-row">
            <span class="qp2-trigger-lbl">Zoom:</span>
            <div class="qp2-seg">
              ${zoomPresets.map((zp) => `<button type="button" class="${Math.abs(zPct - zp.z * 100) < 12 ? "is-selected" : ""}" data-zoom-preset="${zp.z}">${zp.l}</button>`).join("")}
            </div>
            <label class="qp2-inline-chk" title="Bloquea el zoom accidental por pellizco (sigues pudiendo mover la hoja con 2 dedos)"><input data-chk="zoom-lock" type="checkbox" ${st.zoomLocked ? "checked" : ""} /> 🔒 Fijar</label>
          </div>
        </div>

        <div class="qp2-hover-row">
          <span class="qp2-trigger-lbl">Emergente:</span>
          <div class="qp2-seg">
            <button type="button" class="${mode === "off" ? "is-selected" : ""}" data-trigger-mode="off">Off</button>
            <button type="button" class="${mode === "hover-2s" ? "is-selected" : ""}" data-trigger-mode="hover-2s">Hover 2s</button>
            <button type="button" class="${mode === "triple-tap" ? "is-selected" : ""}" data-trigger-mode="triple-tap">3 toques</button>
          </div>
          <div class="qp2-seg">
            <button type="button" class="${st.handedness !== "left" ? "is-selected" : ""}" data-hand="right">Diestro</button>
            <button type="button" class="${st.handedness === "left" ? "is-selected" : ""}" data-hand="left">Zurdo</button>
          </div>
        </div>
        <div class="qp2-hover-row">
          <span class="qp2-trigger-lbl">Botón S-Pen:</span>
          <div class="qp2-seg">
            <button type="button" class="${barrel === "popup" ? "is-selected" : ""}" data-barrel-act="popup">Ventana</button>
            <button type="button" class="${barrel === "eraser" ? "is-selected" : ""}" data-barrel-act="eraser">Goma</button>
            <button type="button" class="${barrel === "off" ? "is-selected" : ""}" data-barrel-act="off">Off</button>
          </div>
        </div>
        ${
          mode === "triple-tap"
            ? `<div class="qp2-hover-row">
                <span class="qp2-trigger-lbl">Ritmo 3x:</span>
                <div class="qp2-seg">
                  <button type="button" class="${(st.tripleTapPreset || "balanced") === "fast" ? "is-selected" : ""}" data-tap-preset="fast">Rápido</button>
                  <button type="button" class="${(st.tripleTapPreset || "balanced") === "balanced" ? "is-selected" : ""}" data-tap-preset="balanced">Balanceado</button>
                  <button type="button" class="${(st.tripleTapPreset || "balanced") === "relaxed" ? "is-selected" : ""}" data-tap-preset="relaxed">Relajado</button>
                </div>
                <div class="qp2-seg">
                  <button type="button" class="${(st.popupLayoutMode || "express") === "express" ? "is-selected" : ""}" data-pop-layout="express">Express</button>
                  <button type="button" class="${(st.popupLayoutMode || "express") === "compact" ? "is-selected" : ""}" data-pop-layout="compact">Compacto</button>
                </div>
              </div>`
            : ""
        }
        <div class="qp2-sheet-actions qp2-sheet-actions-4">
          <button type="button" class="qp2-act-btn is-teal" data-act="capture-annotate">📸 Anotar IA</button>
          <button type="button" class="qp2-act-btn" data-act="copy-ai">📋 Copiar</button>
          <button type="button" class="qp2-act-btn is-sim" data-act="run-3tap-sim" title="Probar automáticamente la mecánica con el S-Pen simulado">▶ Test S-Pen</button>
          <button type="button" class="qp2-act-btn is-danger" data-act="clear-sheet">Limpiar</button>
        </div>
      </div>`;
  }

  return "";
}

export function bindDropdownPanelEvents(container, cb = {}, onAutoClose = null, { autoCloseOnPen = false } = {}) {
  container.querySelectorAll("[data-pick-pen]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onSelectPen) cb.onSelectPen(btn.dataset.pickPen);
      if (autoCloseOnPen && onAutoClose) onAutoClose();
    });
  });

  container.querySelectorAll("[data-pick-hl-col]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onSelectColor) cb.onSelectColor(btn.dataset.pickHlCol);
    });
  });

  const hlStraightChk = container.querySelector('[data-chk="hl-straight"]');
  if (hlStraightChk) {
    hlStraightChk.addEventListener("change", (e) => {
      if (cb.onUpdatePenParams) cb.onUpdatePenParams({ straightLock: Boolean(e.target.checked) }, false);
    });
  }

  container.querySelectorAll("[data-load-fav]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onLoadFavorite) cb.onLoadFavorite(btn.dataset.loadFav);
      if (onAutoClose) onAutoClose();
    });
  });

  container.querySelectorAll("[data-del-fav]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onDeleteFavorite) cb.onDeleteFavorite(btn.dataset.delFav);
    });
  });

  const bindRange = (sel, handler) => {
    const el = container.querySelector(sel);
    if (!el) return;
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    el.addEventListener("input", (e) => {
      e.stopPropagation();
      handler(Number(e.target.value), true);
    });
    el.addEventListener("change", (e) => {
      e.stopPropagation();
      handler(Number(e.target.value), false);
    });
  };

  bindRange('[data-sl="size"]', (val, live) => {
    if (cb.onSelectSize) cb.onSelectSize(val, live);
  });
  bindRange('[data-sl="press"]', (val, live) => {
    if (cb.onUpdatePenParams) cb.onUpdatePenParams({ pressureInfluence: val / 100 }, live);
  });
  bindRange('[data-sl="smooth"]', (val, live) => {
    if (cb.onUpdatePenParams) cb.onUpdatePenParams({ smoothing: val / 100 }, live);
  });
  bindRange('[data-sl="taper"]', (val, live) => {
    if (cb.onUpdatePenParams) cb.onUpdatePenParams({ taper: val / 100 }, live);
  });
  bindRange('[data-sl="grain"]', (val, live) => {
    if (cb.onUpdatePenParams) cb.onUpdatePenParams({ grain: val / 100 }, live);
  });
  bindRange('[data-sl="opacity"]', (val, live) => {
    if (cb.onUpdatePenParams) cb.onUpdatePenParams({ opacity: val / 100 }, live);
  });
  bindRange('[data-sl="eraser-sz"]', (val, live) => {
    if (cb.onUpdateEraser) cb.onUpdateEraser({ eraserSize: val }, live);
  });

  container.querySelectorAll("[data-er-sz]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdateEraser) cb.onUpdateEraser({ eraserSize: Number(btn.dataset.erSz) }, false);
    });
  });

  const eraseHlChk = container.querySelector('[data-chk="erase-hl-only"]');
  if (eraseHlChk) {
    eraseHlChk.addEventListener("change", (e) => {
      if (cb.onUpdateEraser) cb.onUpdateEraser({ eraseHighlighterOnly: Boolean(e.target.checked) }, false);
    });
  }

  container.querySelectorAll("[data-sz-step]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onStepSize) cb.onStepSize(Number(btn.dataset.szStep));
    });
  });

  container.querySelectorAll("[data-er-mode]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onSelectTool) cb.onSelectTool(btn.dataset.erMode, null);
    });
  });

  container.querySelectorAll("[data-pick-sz]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onSelectSize) cb.onSelectSize(Number(btn.dataset.pickSz), false);
    });
  });

  container.querySelectorAll("[data-pick-col]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onSelectColor) cb.onSelectColor(btn.dataset.pickCol);
      if (onAutoClose) onAutoClose();
    });
  });

  container.querySelectorAll("[data-pick-sh]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const sh = btn.dataset.pickSh;
      if (sh === "ruler") {
        if (cb.onAction) cb.onAction("toggle-ruler");
      } else if (cb.onSelectTool) {
        cb.onSelectTool("shape", sh);
      }
      if (onAutoClose) onAutoClose();
    });
  });

  const holdChk = container.querySelector('[data-chk="hold-snap"]');
  if (holdChk) {
    holdChk.addEventListener("change", (e) => {
      if (cb.onAction) cb.onAction("hold-snap", e.target.checked);
    });
  }

  const marginChk = container.querySelector('[data-chk="margin-line"]');
  if (marginChk) {
    marginChk.addEventListener("change", (e) => {
      if (cb.onUpdatePaperConfig) cb.onUpdatePaperConfig({ showMarginLine: e.target.checked });
    });
  }

  const zoomLockChk = container.querySelector('[data-chk="zoom-lock"]');
  if (zoomLockChk) {
    zoomLockChk.addEventListener("change", (e) => {
      if (cb.onUpdatePaperConfig) cb.onUpdatePaperConfig({ zoomLocked: e.target.checked });
    });
  }

  container.querySelectorAll("[data-zoom-preset]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onSetZoomPreset) cb.onSetZoomPreset(Number(btn.dataset.zoomPreset));
    });
  });

  const tapDbgChk = container.querySelector('[data-chk="tap-debug"]');
  if (tapDbgChk) {
    tapDbgChk.addEventListener("change", (e) => {
      if (cb.onAction) cb.onAction("toggle-tap-debug", e.target.checked);
    });
  }

  container.querySelectorAll("[data-pick-paper]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onSelectPaper) cb.onSelectPaper(btn.dataset.pickPaper);
    });
  });

  container.querySelectorAll("[data-paper-sp]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdatePaperConfig) cb.onUpdatePaperConfig({ paperSpacing: Number(btn.dataset.paperSp) });
    });
  });

  container.querySelectorAll("[data-paper-op]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdatePaperConfig) cb.onUpdatePaperConfig({ paperOpacity: Number(btn.dataset.paperOp) });
    });
  });

  container.querySelectorAll("[data-trigger-mode]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdateTrigger) cb.onUpdateTrigger({ popupTriggerMode: btn.dataset.triggerMode });
    });
  });

  container.querySelectorAll("[data-barrel-act]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdateTrigger) cb.onUpdateTrigger({ barrelAction: btn.dataset.barrelAct });
    });
  });

  container.querySelectorAll("[data-hand]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdateTrigger) cb.onUpdateTrigger({ handedness: btn.dataset.hand });
    });
  });

  container.querySelectorAll("[data-tap-preset]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdateTrigger) cb.onUpdateTrigger({ tripleTapPreset: btn.dataset.tapPreset });
    });
  });

  container.querySelectorAll("[data-pop-layout]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (cb.onUpdateTrigger) cb.onUpdateTrigger({ popupLayoutMode: btn.dataset.popLayout });
    });
  });

  container.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const act = btn.dataset.act;
      if (cb.onAction) cb.onAction(act);
      if (
        onAutoClose &&
        act !== "save-fav" &&
        act !== "reset-pen" &&
        act !== "toggle-all-pens" &&
        act !== "zoom-in" &&
        act !== "zoom-out" &&
        act !== "zoom-origin"
      ) {
        onAutoClose();
      }
    });
  });
}

export class HandSafeQuickPopup {
  constructor(callbacks = {}) {
    this.spenEngine = callbacks.spenEngine;
    this.callbacks = callbacks;

    this.visible = false;
    this.lastAnchor = null;
    this.openTab = null;
    this.openBelow = false;

    this.activeState = {
      penId: "fountain",
      color: "#14181f",
      size: 1.8,
      toolMode: "draw",
      shapeType: "line",
      rulerActive: false,
      paperId: "paper-blank",
      paperSpacing: 28,
      paperOpacity: 1.0,
      showMarginLine: false,
      pressureInfluence: 0.82,
      smoothing: 0.6,
      taper: 0.68,
      opacity: 0.98,
      popupTriggerMode: "triple-tap",
      tripleTapPreset: "balanced",
      popupLayoutMode: "express",
      holdToSnap: true,
      handedness: "right",
      canUndo: false,
      favorites: [],
      penProfiles: {},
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

  syncState(state, { liveSlider = false } = {}) {
    this.activeState = { ...this.activeState, ...state };
    if (!this.visible) return;
    if (liveSlider) {
      syncLiveSliderReadouts(this.el, this.activeState);
      const dot = this.el.querySelector(".qp2-sz-dot");
      if (dot) {
        const dotPx = Math.max(5, Math.min(15, Math.round(this.activeState.size * 2.1)));
        dot.style.width = `${dotPx}px`;
        dot.style.height = `${dotPx}px`;
      }
      const exSz = this.el.querySelector("[data-express-sz]");
      if (exSz) exSz.textContent = this.activeState.size.toFixed(1);
      return;
    }
    this.render();
  }

  openAt(clientX, clientY, triggerSource = "triple-tap") {
    this.visible = true;
    this.openTab = null;
    this.openBelow = clientY < Math.max(300, window.innerHeight * 0.45);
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
    const boxW = Math.max(260, rect.width || 500);
    const boxH = Math.max(50, rect.height || 92);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let x = Math.max(12, Math.min(vw - boxW - 12, clientX - boxW * 0.5));
    let y;
    if (this.openBelow) {
      y = Math.max(66, Math.min(vh - boxH - 14, clientY + 14));
    } else {
      y = Math.max(66, Math.min(vh - boxH - 14, clientY - boxH - 16));
    }

    let anchor = {
      x,
      y,
      quadrant: this.openBelow ? "below-pen" : "above-pen",
      occluded: false,
      occlusionPx2: 0,
      hand: this.activeState.handedness || "right",
    };

    if (this.spenEngine && !this.openTab) {
      const safe = this.spenEngine.computeSafePopupPosition(clientX, clientY, boxW, boxH, vw, vh, {
        gap: 18,
        pad: 12,
      });
      anchor.x = Math.max(12, Math.min(vw - boxW - 12, safe.x));
      // Respetar el cuadrante hand-safe siempre que no choque con el menú fijo superior (y >= 66)
      const safeY = Math.max(66, Math.min(vh - boxH - 14, safe.y));
      anchor.y = safeY;
      anchor.quadrant = safe.quadrant;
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
      this.close();
    });
  }

  render() {
    const st = this.activeState;
    const dotPx = Math.max(4, Math.min(15, Math.round(st.size * 3.4)));
    const isDraw = st.toolMode === "draw";
    const isEraser = st.toolMode === "eraser-stroke" || st.toolMode === "eraser-area";
    const isExpress = (st.popupLayoutMode || "express") === "express";
    const topFavs = (st.favorites || []).slice(0, 3);
    const quickColors = ["#14181f", "#155e8a", "#0f766e", "#c82829"];

    const expressHtml = isExpress
      ? `<div class="qp2-express-strip" aria-label="Acciones rápidas en 1 toque">
          <div class="qp2-ex-pair" role="group" aria-label="Cambio rápido Goma y Lápiz">
            <button type="button" class="qp2-ex-btn ${isEraser ? "is-active" : ""}" data-ex-mode="eraser" title="Cambiar a goma en 1 toque">
              ${renderEraserIllustrationSvg(17)}<span>Goma</span>
            </button>
            <button type="button" class="qp2-ex-btn ${isDraw ? "is-active" : ""}" data-ex-mode="pen" title="Volver al lápiz (${getPenShortTag(st.penId)}) en 1 toque">
              ${renderPenIllustrationSvg(st.penId, st.penId === "highlighter" ? "#fde047" : st.color, 18)}<span>${getPenShortTag(st.penId)}</span>
            </button>
          </div>
          <span class="top-dd-sep"></span>
          <div class="qp2-ex-favs">
            ${topFavs
              .map(
                (f) => `<button type="button" class="qp2-ex-fav ${st.activeFavId === f.id && isDraw ? "is-selected" : ""}" data-ex-fav="${f.id}" title="Cargar ${f.name} en 1 toque">
                  <span class="qp2-fav-dot" style="background:${f.color};"></span><span>${f.name}</span>
                </button>`
              )
              .join("")}
          </div>
          <span class="top-dd-sep"></span>
          <div class="qp2-ex-colors">
            ${quickColors
              .map(
                (hex) => `<button type="button" class="qp2-ex-col ${st.color.toLowerCase() === hex ? "is-selected" : ""}" data-ex-col="${hex}" style="background:${hex};" title="Color rápido"></button>`
              )
              .join("")}
          </div>
          <span class="top-dd-sep"></span>
          <div class="qp2-ex-size">
            <button type="button" class="qp2-ex-step" data-ex-step="-0.1" title="Más fino (−0.1 px)">−</button>
            <span data-express-sz>${st.size.toFixed(1)}</span>
            <button type="button" class="qp2-ex-step" data-ex-step="0.1" title="Más grueso (+0.1 px)">+</button>
          </div>
        </div>`
      : "";

    const barHtml = `
      <div class="qp2-shell-card">
        ${expressHtml}
        <div class="qp2-bar qp2-bar-a">
          <button type="button" class="qp2-tab ${isDraw ? "is-tool-active" : ""} ${this.openTab === "pens" ? "is-open" : ""}" data-tab="pens">
            ${renderPenIllustrationSvg(st.penId, st.penId === "highlighter" ? "#fde047" : st.color, 20)}
            <span>Lápices</span><em>▾</em>
          </button>
          <button type="button" class="qp2-tab ${isEraser ? "is-tool-active" : ""} ${this.openTab === "eraser" ? "is-open" : ""}" data-tab="eraser">
            ${renderEraserIllustrationSvg(18)}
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
          <button type="button" class="qp2-tab ${st.toolMode === "shape" ? "is-tool-active" : ""} ${this.openTab === "shapes" ? "is-open" : ""}" data-tab="shapes">
            <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="9" width="7" height="7" rx="1.2"/><circle cx="13.5" cy="6.5" r="3.5"/><path d="M11.5 16L17 10.5" stroke-linecap="round"/></svg>
            <span>Formas</span><em>▾</em>
          </button>
          <button type="button" class="qp2-tab ${this.openTab === "sheet" ? "is-open" : ""}" data-tab="sheet">
            <span>Hoja</span><em>▾</em>
          </button>
          <span class="top-dd-sep"></span>
          <button type="button" class="mini-icon-btn" data-pop-act="undo" ${st.canUndo ? "" : "disabled"} title="Deshacer">↶</button>
          <button type="button" class="mini-icon-btn" data-pop-act="close" title="Cerrar ventana">✕</button>
        </div>
      </div>`;

    const ddHtml = buildDropdownPanelHtml(this.openTab, st);
    this.el.classList.toggle("is-below", this.openBelow);
    this.el.innerHTML = this.openBelow ? `${barHtml}${ddHtml}` : `${ddHtml}${barHtml}`;

    // Bind Express 1-tap dual [Goma] + [Lápiz] buttons (auto-close immediately for fluid writing!)
    this.el.querySelectorAll("[data-ex-mode]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const mode = btn.dataset.exMode;
        if (this.callbacks.onSelectTool) {
          this.callbacks.onSelectTool(mode === "eraser" ? "eraser-stroke" : "draw", null);
        }
        this.close();
      });
    });

    this.el.querySelectorAll("[data-ex-fav]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.callbacks.onLoadFavorite) this.callbacks.onLoadFavorite(btn.dataset.exFav);
        this.close();
      });
    });

    this.el.querySelectorAll("[data-ex-col]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.callbacks.onSelectColor) this.callbacks.onSelectColor(btn.dataset.exCol);
        this.close();
      });
    });

    this.el.querySelectorAll("[data-ex-step]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.callbacks.onStepSize) this.callbacks.onStepSize(Number(btn.dataset.exStep));
      });
    });

    this.el.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const t = btn.dataset.tab;
        this.openTab = this.openTab === t ? null : t;
        this.render();
        if (this.lastAnchor) this._positionNear(this.lastAnchor.tipX, this.lastAnchor.tipY);
      });
    });

    this.el.querySelectorAll("[data-pop-act]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (btn.dataset.popAct === "undo" && this.callbacks.onAction) this.callbacks.onAction("undo");
        else if (btn.dataset.popAct === "close") this.close();
      });
    });

    bindDropdownPanelEvents(this.el, this.callbacks, () => this.close(), { autoCloseOnPen: true });
  }
}
