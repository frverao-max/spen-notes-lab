/**
 * Mecánica 04 — Ventana Emergente Rápida Hand-Safe junto a la punta del S-Pen
 *
 * Diseñada para velocidad máxima en tablet sin cruzar la pantalla:
 * - Consulta `HandOcclusionModel.computeHandSafeAnchor()` (Mecánica 01) para posicionarse
 *   SIEMPRE en el cuadrante abierto (arriba-izquierda si eres diestro, arriba-derecha si eres zurdo).
 * - Mide en vivo si existe cualquier solapamiento (px²) con la silueta de la mano y lo reporta al auditor.
 * - Permite en 1 toque:
 *     * Cambiar entre 6 lápices favoritos (presets personalizables tipo Samsung Notes / WiseNote)
 *     * Cambiar color semántico (Negro Base, Grafito, Azul Dato, Verde Clave, Rojo Alerta, Ámbar Duda, Destacadores)
 *     * Cambiar grosor rápido (XS / S / M / L / XL) o ajuste fino
 *     * Activar Borrador (trazo / área), Lazo, Formas rápidas (Línea, Flecha, Caja, Elipse) y Recorte IA
 */

import { SEMANTIC_COLORS, getPenProfile } from "../03-motor-lapices/pen-engine.mjs";

const QUICK_SIZES = [
  { label: "XS", value: 1.0, dot: 4 },
  { label: "S", value: 1.8, dot: 6 },
  { label: "M", value: 3.0, dot: 8 },
  { label: "L", value: 5.2, dot: 11 },
  { label: "XL", value: 12.0, dot: 14 },
];

export class HandSafeQuickPopup {
  constructor({ spenEngine, favorites, onSelectFavorite, onSelectColor, onSelectSize, onSelectTool, onAction } = {}) {
    this.spenEngine = spenEngine;
    this.favorites = favorites || [];
    this.onSelectFavorite = onSelectFavorite;
    this.onSelectColor = onSelectColor;
    this.onSelectSize = onSelectSize;
    this.onSelectTool = onSelectTool;
    this.onAction = onAction;

    this.visible = false;
    this.lastAnchor = null;
    this.activeState = {
      penId: "fineliner",
      color: "#14181f",
      size: 1.65,
      toolMode: "draw",
      shapeType: "arrow",
      favoriteId: "fav-1",
    };

    this._buildDom();
    this._bindOutsideClose();
  }

  _buildDom() {
    const el = document.createElement("aside");
    el.id = "spen-quick-popup";
    el.className = "quick-popup";
    el.hidden = true;
    el.setAttribute("aria-label", "Menú rápido S-Pen");
    document.body.appendChild(el);
    this.el = el;
    this.render();
  }

  setFavorites(favorites) {
    this.favorites = favorites;
    this.render();
  }

  syncState(state) {
    this.activeState = { ...this.activeState, ...state };
    if (this.visible) this.render();
  }

  openAt(clientX, clientY, triggerSource = "manual") {
    this.visible = true;
    this.el.hidden = false;
    this.render();

    // Measure actual box size once visible
    const rect = this.el.getBoundingClientRect();
    const boxW = Math.max(264, rect.width || 276);
    const boxH = Math.max(240, rect.height || 290);
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let anchor = {
      x: Math.max(12, Math.min(vw - boxW - 12, clientX - boxW - 20)),
      y: Math.max(54, Math.min(vh - boxH - 12, clientY - boxH - 18)),
      quadrant: "top-left",
      occluded: false,
      hand: "right",
    };

    if (this.spenEngine) {
      anchor = this.spenEngine.computeSafePopupPosition(clientX, clientY, boxW, boxH, vw, vh, {
        gap: 20,
        pad: 12,
      });
      // Keep clear of top compact toolbar (52px)
      if (anchor.y < 54) {
        anchor.y = Math.min(vh - boxH - 12, 54);
        const recheck = this.spenEngine.measurePopupOcclusion(
          { left: anchor.x, top: anchor.y, right: anchor.x + boxW, bottom: anchor.y + boxH },
          clientX,
          clientY
        );
        anchor.occluded = recheck.occluded;
        anchor.occlusionPx2 = recheck.areaPx2;
      } else {
        const check = this.spenEngine.measurePopupOcclusion(
          { left: anchor.x, top: anchor.y, right: anchor.x + boxW, bottom: anchor.y + boxH },
          clientX,
          clientY
        );
        anchor.occlusionPx2 = check.areaPx2;
      }
    }

    this.lastAnchor = { ...anchor, tipX: clientX, tipY: clientY, triggerSource, boxW, boxH };
    this.el.style.left = `${anchor.x}px`;
    this.el.style.top = `${anchor.y}px`;
    this.el.dataset.quadrant = anchor.quadrant;
    this.el.classList.remove("is-entering");
    void this.el.offsetWidth;
    this.el.classList.add("is-entering");

    const badge = this.el.querySelector("#qp-safe-badge");
    if (badge) {
      badge.textContent = `${anchor.hand === "left" ? "Zurdo" : "Diestro"} · ${anchor.quadrant} · Oclusión ${anchor.occlusionPx2 || 0}px²`;
      badge.classList.toggle("is-warn", Boolean(anchor.occluded));
    }

    return this.lastAnchor;
  }

  close() {
    this.visible = false;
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
      if (e.target.closest("#thumb-popup-fab")) return;
      if (e.target.closest("#spen-sim-panel")) return;
      this.close();
    });
  }

  render() {
    const st = this.activeState;
    const favHtml = this.favorites
      .map((fav) => {
        const prof = getPenProfile(fav.penId);
        const active = st.toolMode === "draw" && st.penId === fav.penId && st.color.toLowerCase() === fav.color.toLowerCase();
        return `
          <button type="button" class="qp-fav ${active ? "is-active" : ""}" data-fav-id="${fav.id}" title="${fav.name} (${prof.label})">
            <span class="qp-fav-dot" style="background:${fav.color};"></span>
            <span class="qp-fav-meta">
              <strong>${prof.shortLabel}</strong>
              <small>${fav.size.toFixed(1)}px</small>
            </span>
          </button>
        `;
      })
      .join("");

    const colorHtml = SEMANTIC_COLORS.slice(0, 8)
      .map((c) => {
        const active = st.color.toLowerCase() === c.hex.toLowerCase();
        return `
          <button type="button" class="qp-swatch ${active ? "is-active" : ""}" data-color="${c.hex}" title="${c.name} · ${c.shortRole}">
            <span style="background:${c.hex};"></span>
          </button>
        `;
      })
      .join("");

    const sizeHtml = QUICK_SIZES.map((sz) => {
      const active = Math.abs(st.size - sz.value) < 0.7;
      return `
        <button type="button" class="qp-size ${active ? "is-active" : ""}" data-size="${sz.value}" title="Grosor ${sz.label} (${sz.value}px)">
          <i style="width:${sz.dot}px;height:${sz.dot}px;"></i>
          <span>${sz.label}</span>
        </button>
      `;
    }).join("");

    this.el.innerHTML = `
      <div class="qp-head">
        <span class="qp-title">⚡ Paleta Rápida S-Pen</span>
        <button type="button" class="qp-close" data-action="close" aria-label="Cerrar">✕</button>
      </div>
      <div id="qp-safe-badge" class="qp-safe-badge">Posición anti-oclusión activa</div>

      <div class="qp-section-label">Favoritos (1 toque)</div>
      <div class="qp-fav-grid">${favHtml}</div>

      <div class="qp-section-label">Color semántico</div>
      <div class="qp-color-row">${colorHtml}</div>

      <div class="qp-section-label">Grosor rápido</div>
      <div class="qp-size-row">${sizeHtml}</div>

      <div class="qp-section-label">Borrador · Formas · Estudio · Regla</div>
      <div class="qp-tools-grid">
        <button type="button" class="qp-tool ${st.toolMode === "eraser-stroke" ? "is-active" : ""}" data-tool="eraser-stroke">Borr. Trazo</button>
        <button type="button" class="qp-tool ${st.toolMode === "eraser-area" ? "is-active" : ""}" data-tool="eraser-area">Borr. Área</button>
        <button type="button" class="qp-tool ${st.toolMode === "lasso" ? "is-active" : ""}" data-tool="lasso">Lazo</button>
        <button type="button" class="qp-tool ${st.toolMode === "shape" && st.shapeType === "arrow" ? "is-active" : ""}" data-tool="shape" data-shape="arrow">↗ Flecha</button>
        <button type="button" class="qp-tool ${st.toolMode === "shape" && st.shapeType === "rect" ? "is-active" : ""}" data-tool="shape" data-shape="rect">▢ Caja</button>
        <button type="button" class="qp-tool ${st.toolMode === "tape" ? "is-active" : ""}" data-tool="tape">▦ Cinta</button>
        <button type="button" class="qp-tool ${st.toolMode === "laser" ? "is-active" : ""}" data-tool="laser">✦ Láser</button>
        <button type="button" class="qp-tool ${st.rulerActive ? "is-active" : ""}" data-action="toggle-ruler">📐 Regla</button>
        <button type="button" class="qp-tool is-accent" data-tool="crop">✂ Recorte IA</button>
        <button type="button" class="qp-tool" data-action="undo">↶ Deshacer</button>
      </div>
    `;

    this.el.querySelectorAll("[data-fav-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const fav = this.favorites.find((f) => f.id === btn.dataset.favId);
        if (fav && this.onSelectFavorite) this.onSelectFavorite(fav);
        this.close();
      });
    });

    this.el.querySelectorAll("[data-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.onSelectColor) this.onSelectColor(btn.dataset.color);
        this.close();
      });
    });

    this.el.querySelectorAll("[data-size]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.onSelectSize) this.onSelectSize(Number(btn.dataset.size));
        this.close();
      });
    });

    this.el.querySelectorAll("[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (this.onSelectTool) this.onSelectTool(btn.dataset.tool, btn.dataset.shape || null);
        this.close();
      });
    });

    this.el.querySelectorAll("[data-action]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.dataset.action;
        if (act === "close") this.close();
        else if (this.onAction) this.onAction(act);
      });
    });
  }
}
