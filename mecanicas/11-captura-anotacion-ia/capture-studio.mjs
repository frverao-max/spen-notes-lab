/**
 * Mecánica 11 — Estudio de Captura, Recorte y Anotación Visual para IA
 *
 * Flujo en 3 pasos ultra-rápido con S-Pen / Dedo / Mouse:
 * 1. Capturar hoja actual, elegir captura de galería (tablet) / pegar (Ctrl+V) o capturar pantalla.
 * 2. Seleccionar y recortar exactamente la zona que quieres comentar.
 * 3. Escribir, señalar y dibujar esquemas sobre el recorte con 3 marcadores semánticos:
 *      🟢 Bueno (verde) · 🔴 Error (rojo) · 🔵 Idea / Esquema (azul)
 *    + Espacio blanco opcional al pie para dibujar esquemas/bocetos de cómo te gustaría.
 * 4. 1 toque: compone PNG HD con cabecera semántica, copia al portapapeles y guarda en Galería IA local.
 */

import {
  copyDataUrlToClipboard,
  copyTextToClipboard,
  triggerDownload,
} from "../05-recorte-ia-export/ai-ink-bridge.mjs?v=13";

const SEMANTIC_TAGS = [
  { id: "good", label: "Bueno", emoji: "🟢", color: "#16a34a" },
  { id: "error", label: "Error", emoji: "🔴", color: "#dc2626" },
  { id: "idea", label: "Idea", emoji: "🔵", color: "#2563eb" },
  { id: "note", label: "Nota", emoji: "⚫", color: "#0f172a" },
];

const SIZE_PRESETS = [
  { id: "fine", label: "Fino", px: 2.0 },
  { id: "med", label: "Medio", px: 3.6 },
  { id: "bold", label: "Grueso", px: 6.0 },
];

export class CaptureAnnotateStudio {
  constructor({ canvasEngine, store, onToast } = {}) {
    this.canvasEngine = canvasEngine;
    this.store = store;
    this.onToast = onToast || (() => {});

    this.visible = false;
    this.phase = "crop"; // "crop" | "annotate" | "gallery"
    this.sourceCanvas = null; // HTMLCanvasElement holding full source image
    this.sourceLabel = "Hoja actual";
    this.cropRect = null; // { x, y, w, h } in sourceCanvas coordinates

    // Working cropped image & annotation state
    this.croppedCanvas = null; // HTMLCanvasElement of cropped base image
    this.extraPad = true; // Clean white sketching space below crop for drawing UI ideas/esquemas!
    this.extraPadHeight = 230;
    this.annotations = []; // [{ id, kind: "free"|"arrow"|"rect", tagId, color, width, points: [{x,y,p}] }]
    this.activeAnnot = null;
    this.undoStack = [];

    this.activeTagId = "error";
    this.activeTool = "free"; // "free" | "arrow" | "rect" | "eraser"
    this.activeSizeId = "med";

    // Display viewport mapping
    this._stageEl = null;
    this._workCanvas = null;
    this._workCtx = null;
    this._viewFit = { scale: 1, offX: 0, offY: 0, boardW: 800, boardH: 600 };
    this._cropDrag = null;
    this._activePointerId = null;
    this._lastPenTs = 0;

    this._buildDom();
    this._bindGlobalPaste();
  }

  _buildDom() {
    this.overlay = document.createElement("section");
    this.overlay.id = "capture-studio-overlay";
    this.overlay.className = "cap-studio-overlay";
    this.overlay.setAttribute("role", "dialog");
    this.overlay.setAttribute("aria-modal", "true");
    this.overlay.setAttribute("aria-label", "Estudio de Captura, Recorte y Anotación IA");
    this.overlay.hidden = true;
    document.body.appendChild(this.overlay);

    this.fileInput = document.createElement("input");
    this.fileInput.type = "file";
    this.fileInput.accept = "image/*";
    this.fileInput.hidden = true;
    this.fileInput.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) this.loadImageFromBlob(file, file.name || "Captura subida");
      this.fileInput.value = "";
    });
    document.body.appendChild(this.fileInput);
  }

  _bindGlobalPaste() {
    window.addEventListener("paste", (e) => {
      if (!this.visible) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            this.loadImageFromBlob(blob, "Captura pegada");
            return;
          }
        }
      }
    });
  }

  open({ autoCaptureSheet = true } = {}) {
    this.visible = true;
    this.overlay.hidden = false;
    this.phase = "crop";
    this.annotations = [];
    this.undoStack = [];
    this.cropRect = null;
    if (autoCaptureSheet) {
      this.captureCurrentSheet();
    } else {
      this.render();
    }
  }

  close() {
    this.visible = false;
    this.overlay.hidden = true;
    this.activeAnnot = null;
    this._cropDrag = null;
    this._activePointerId = null;
  }

  captureCurrentSheet() {
    const srcEl = this.canvasEngine?.canvas;
    if (!srcEl || srcEl.width < 10 || srcEl.height < 10) {
      this.onToast("No se pudo capturar la hoja actual");
      return;
    }
    const copy = document.createElement("canvas");
    copy.width = srcEl.width;
    copy.height = srcEl.height;
    const ctx = copy.getContext("2d");
    ctx.drawImage(srcEl, 0, 0);
    this._setSourceCanvas(copy, "Hoja actual");
  }

  async captureScreenDisplay() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      this.onToast("Tu navegador móvil no soporta captura directa; usa '🖼 Elegir captura' o '📋 Pegar foto'");
      return;
    }
    try {
      this.overlay.hidden = true;
      await new Promise((r) => setTimeout(r, 120));
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: "never" },
        audio: false,
      });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 140));
      const c = document.createElement("canvas");
      c.width = video.videoWidth || 1280;
      c.height = video.videoHeight || 720;
      c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
      stream.getTracks().forEach((t) => t.stop());
      this.overlay.hidden = false;
      this._setSourceCanvas(c, "Captura de pantalla");
      this.onToast("📸 Pantalla capturada — arrastra para recortar la zona");
    } catch {
      this.overlay.hidden = false;
      this.onToast("Captura de pantalla cancelada");
    }
  }

  async pasteFromClipboardButton() {
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith("image/"));
          if (imgType) {
            const blob = await item.getType(imgType);
            await this.loadImageFromBlob(blob, "Captura del portapapeles");
            return;
          }
        }
      }
      this.onToast("No hay imagen en el portapapeles (puedes pegar con Ctrl+V o usar '🖼 Elegir captura')");
    } catch {
      this.onToast("Usa Ctrl+V para pegar o toca '🖼 Elegir captura' de tu galería");
    }
  }

  async loadImageFromBlob(blob, label = "Captura") {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        const maxSide = 2200;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        this._setSourceCanvas(c, label);
        this.onToast(`🖼 ${label} cargada — recorta o anota directo`);
        resolve(true);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        this.onToast("No se pudo leer la imagen");
        resolve(false);
      };
      img.src = url;
    });
  }

  _setSourceCanvas(canvas, label) {
    this.sourceCanvas = canvas;
    this.sourceLabel = label;
    this.cropRect = null;
    this.annotations = [];
    this.undoStack = [];
    this.phase = "crop";
    this.render();
  }

  confirmCrop({ useFull = false } = {}) {
    if (!this.sourceCanvas) return;
    const sw = this.sourceCanvas.width;
    const sh = this.sourceCanvas.height;
    let r = this.cropRect;
    if (useFull || !r || r.w < 20 || r.h < 20) {
      r = { x: 0, y: 0, w: sw, h: sh };
    }
    const sx = Math.max(0, Math.min(sw - 1, Math.round(r.x)));
    const sy = Math.max(0, Math.min(sh - 1, Math.round(r.y)));
    const cw = Math.max(24, Math.min(sw - sx, Math.round(r.w)));
    const ch = Math.max(24, Math.min(sh - sy, Math.round(r.h)));

    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    out.getContext("2d").drawImage(this.sourceCanvas, sx, sy, cw, ch, 0, 0, cw, ch);

    this.croppedCanvas = out;
    this.extraPadHeight = Math.max(180, Math.min(340, Math.round(ch * 0.42)));
    this.annotations = [];
    this.undoStack = [];
    this.phase = "annotate";
    this.render();
  }

  _getActiveTag() {
    return SEMANTIC_TAGS.find((t) => t.id === this.activeTagId) || SEMANTIC_TAGS[1];
  }

  _getActiveSizePx() {
    return (SIZE_PRESETS.find((s) => s.id === this.activeSizeId) || SIZE_PRESETS[1]).px;
  }

  _getBoardSize() {
    if (this.phase === "crop") {
      return {
        w: this.sourceCanvas?.width || 800,
        h: this.sourceCanvas?.height || 600,
      };
    }
    const baseW = this.croppedCanvas?.width || 800;
    const baseH = this.croppedCanvas?.height || 600;
    return {
      w: baseW,
      h: baseH + (this.extraPad ? this.extraPadHeight : 0),
    };
  }

  _computeSemanticSummary() {
    const counts = { good: 0, error: 0, idea: 0, note: 0 };
    const items = [];
    const { w: bw, h: bh } = this._getBoardSize();
    const baseH = this.croppedCanvas?.height || bh;
    for (const a of this.annotations) {
      counts[a.tagId] = (counts[a.tagId] || 0) + 1;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of a.points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const inSketchZone = minY >= baseH - 8;
      items.push({
        id: a.id,
        tag: a.tagId,
        kind: a.kind,
        zone: inSketchZone ? "espacio_esquema" : "sobre_captura",
        normCenter: {
          x: Number((((minX + maxX) * 0.5) / Math.max(1, bw)).toFixed(3)),
          y: Number((((minY + maxY) * 0.5) / Math.max(1, bh)).toFixed(3)),
        },
      });
    }
    return {
      schema: "spen-feedback-capture/v1",
      generatedAt: new Date().toISOString(),
      source: this.sourceLabel,
      cropSizePx: { w: this.croppedCanvas?.width || 0, h: this.croppedCanvas?.height || 0 },
      extraSketchSpace: this.extraPad,
      counts,
      totalMarks: this.annotations.length,
      annotations: items,
    };
  }

  _buildAnnotatedExportDataUrl() {
    if (!this.croppedCanvas) return null;
    const { w: boardW, h: boardH } = this._getBoardSize();
    const headerH = 52;
    const scale = Math.min(2, Math.max(1, 1440 / Math.max(boardW, 600)));

    const out = document.createElement("canvas");
    out.width = Math.round(boardW * scale);
    out.height = Math.round((boardH + headerH) * scale);
    const ctx = out.getContext("2d");
    ctx.scale(scale, scale);

    // 1. White crisp base
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, boardW, boardH + headerH);

    // 2. Clean AI-readable semantic header strip
    const summary = this._computeSemanticSummary();
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, boardW, headerH);
    ctx.fillStyle = "#f8fafc";
    ctx.font = "700 15px system-ui, -apple-system, sans-serif";
    ctx.fillText("FEEDBACK VISUAL S-PEN LAB", 16, 23);

    const legend = `🟢 Bueno: ${summary.counts.good}   🔴 Error: ${summary.counts.error}   🔵 Idea/Esquema: ${summary.counts.idea}${summary.counts.note ? `   ⚫ Nota: ${summary.counts.note}` : ""}`;
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 12.5px system-ui, -apple-system, sans-serif";
    ctx.fillText(legend, 16, 42);

    // 3. Cropped image + optional white sketch zone
    ctx.save();
    ctx.translate(0, headerH);
    ctx.drawImage(this.croppedCanvas, 0, 0);

    if (this.extraPad) {
      const y0 = this.croppedCanvas.height;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, y0, boardW, this.extraPadHeight);
      // Light subtle dot grid in sketch space so drawings look crisp
      ctx.fillStyle = "rgba(100,116,139,0.22)";
      for (let gx = 24; gx < boardW; gx += 26) {
        for (let gy = y0 + 24; gy < boardH; gy += 26) {
          ctx.fillRect(gx, gy, 1.5, 1.5);
        }
      }
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(0, y0 + 1);
      ctx.lineTo(boardW, y0 + 1);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = "#64748b";
      ctx.font = "600 11.5px system-ui, sans-serif";
      ctx.fillText("ESQUEMA / IDEA / NOTAS", 12, y0 + 17);
    }

    // 4. All vector annotations
    for (const a of this.annotations) {
      this._drawAnnotation(ctx, a, 1);
    }
    ctx.restore();

    return {
      dataUrl: out.toDataURL("image/png"),
      widthPx: out.width,
      heightPx: out.height,
      summary,
    };
  }

  async exportCopyAndSave({ downloadOnly = false } = {}) {
    const exp = this._buildAnnotatedExportDataUrl();
    if (!exp) return null;
    this.latestExport = exp;

    // 1. Always save persistently in local AI Gallery
    if (this.store && !downloadOnly) {
      this.store.saveCrop({
        id: `cap_${Date.now().toString(36)}`,
        createdAt: exp.summary.generatedAt,
        source: this.sourceLabel,
        widthPx: exp.widthPx,
        heightPx: exp.heightPx,
        counts: exp.summary.counts,
        summaryJson: JSON.stringify(exp.summary),
        dataUrl: exp.dataUrl,
      });
    }

    if (downloadOnly) {
      triggerDownload(`feedback-spen-${Date.now()}.png`, exp.dataUrl, true);
      this.onToast(`⬇ PNG HD descargado (${exp.widthPx}×${exp.heightPx}px)`);
      return exp;
    }

    // 2. Copy HD PNG straight to clipboard (Samsung Edge Clipboard / PC Ctrl+V)
    const clip = await copyDataUrlToClipboard(exp.dataUrl);
    this.render();
    if (clip.ok) {
      this.onToast(`🚀 Copiado al portapapeles y guardado en Galería IA (${exp.widthPx}×${exp.heightPx}px) — ¡pega directo en el chat!`);
    } else {
      triggerDownload(`feedback-spen-${Date.now()}.png`, exp.dataUrl, true);
      this.onToast("💾 Guardado en Galería IA y descargado PNG (el navegador bloqueó el portapapeles)");
    }
    return exp;
  }

  async copySummaryJson() {
    const summary = this._computeSemanticSummary();
    const md = [
      `# Feedback Visual S-Pen (${summary.source})`,
      `- 🟢 Bueno: **${summary.counts.good}** | 🔴 Error: **${summary.counts.error}** | 🔵 Idea/Esquema: **${summary.counts.idea}**`,
      "```json",
      JSON.stringify(summary, null, 2),
      "```",
    ].join("\n");
    const res = await copyTextToClipboard(md);
    this.onToast(res.ok ? "📝 Resumen JSON copiado al portapapeles" : "No se pudo copiar el JSON");
  }

  undoAnnotation() {
    if (this.undoStack.length === 0) return;
    this.annotations = this.undoStack.pop();
    this._renderWorkCanvas();
    this._updateCounterBadges();
  }

  clearAnnotations() {
    if (this.annotations.length === 0) return;
    this.undoStack.push(this.annotations.map((a) => ({ ...a, points: a.points.map((p) => ({ ...p })) })));
    this.annotations = [];
    this._renderWorkCanvas();
    this._updateCounterBadges();
  }

  _pushAnnotUndo() {
    this.undoStack.push(this.annotations.map((a) => ({ ...a, points: a.points.map((p) => ({ ...p })) })));
    if (this.undoStack.length > 40) this.undoStack.shift();
  }

  _updateCounterBadges() {
    const el = this.overlay.querySelector("[data-cap-counts]");
    if (!el) return;
    const s = this._computeSemanticSummary();
    el.textContent = `🟢 ${s.counts.good} · 🔴 ${s.counts.error} · 🔵 ${s.counts.idea}`;
    const undoBtn = this.overlay.querySelector('[data-cap-act="undo"]');
    if (undoBtn) undoBtn.disabled = this.undoStack.length === 0;
  }

  render() {
    if (!this.visible) return;
    const savedCount = this.store ? this.store.listCrops().length : 0;
    const canScreen = Boolean(navigator.mediaDevices?.getDisplayMedia);

    let toolbarHtml = "";
    let bodyHtml = "";

    if (this.phase === "crop") {
      const hasSel = Boolean(this.cropRect && this.cropRect.w >= 20 && this.cropRect.h >= 20);
      toolbarHtml = `
        <div class="cap-bar-group">
          <strong class="cap-title">📸 Paso 1 · Captura y Recorte</strong>
          <button type="button" class="cap-btn" data-cap-src="sheet" title="Capturar tu hoja actual">📄 Hoja actual</button>
          <button type="button" class="cap-btn" data-cap-src="file" title="Subir captura desde la tablet o PC">🖼 Elegir captura</button>
          <button type="button" class="cap-btn" data-cap-src="paste" title="Pegar imagen del portapapeles (Ctrl+V)">📋 Pegar foto</button>
          ${canScreen ? `<button type="button" class="cap-btn" data-cap-src="screen" title="Capturar pantalla o ventana completa">🖥️ Pantalla</button>` : ""}
        </div>
        <div class="cap-bar-group">
          <button type="button" class="cap-btn" data-cap-act="gallery">📚 Guardadas (${savedCount})</button>
          <button type="button" class="cap-btn" data-cap-act="use-full">Usar completa →</button>
          <button type="button" class="cap-btn is-primary" data-cap-act="confirm-crop">${hasSel ? "✂ Recortar y Anotar →" : "✓ Anotar →"}</button>
          <button type="button" class="cap-close-btn" data-cap-act="close" title="Cerrar estudio">✕</button>
        </div>`;

      bodyHtml = `
        <div class="cap-hint-bar">
          Arrastra con el S-Pen o dedo sobre la imagen para <b>seleccionar el recorte</b>, o toca <b>Usar completa →</b>. También puedes pegar cualquier captura con <b>Ctrl+V</b>.
        </div>
        <div class="cap-stage" id="cap-stage">
          <canvas id="cap-work-canvas" class="cap-work-canvas"></canvas>
        </div>`;
    } else if (this.phase === "annotate") {
      const summary = this._computeSemanticSummary();
      toolbarHtml = `
        <div class="cap-bar-group">
          <button type="button" class="cap-btn" data-cap-act="back-crop" title="Volver a recortar">← Recorte</button>
          <div class="cap-seg" role="group" aria-label="Marcadores semánticos">
            ${SEMANTIC_TAGS.map(
              (t) => `<button type="button" class="cap-tag-btn ${this.activeTagId === t.id && this.activeTool !== "eraser" ? "is-active" : ""}" data-cap-tag="${t.id}" style="--tag-col:${t.color};">
                <span>${t.emoji}</span><span>${t.label}</span>
              </button>`
            ).join("")}
          </div>
          <div class="cap-seg" role="group" aria-label="Herramienta de anotación">
            <button type="button" class="cap-tool-btn ${this.activeTool === "free" ? "is-active" : ""}" data-cap-tool="free" title="Escribir o dibujar libre con S-Pen">✏️ Libre</button>
            <button type="button" class="cap-tool-btn ${this.activeTool === "arrow" ? "is-active" : ""}" data-cap-tool="arrow" title="Señalar con flecha">↗ Flecha</button>
            <button type="button" class="cap-tool-btn ${this.activeTool === "rect" ? "is-active" : ""}" data-cap-tool="rect" title="Encerrar con caja">▭ Caja</button>
            <button type="button" class="cap-tool-btn ${this.activeTool === "eraser" ? "is-active" : ""}" data-cap-tool="eraser" title="Borrar marcas sin tocar la foto">🧽 Goma</button>
          </div>
          <div class="cap-seg" role="group" aria-label="Grosor">
            ${SIZE_PRESETS.map(
              (s) => `<button type="button" class="cap-sz-btn ${this.activeSizeId === s.id ? "is-active" : ""}" data-cap-sz="${s.id}">${s.label}</button>`
            ).join("")}
          </div>
          <label class="cap-pad-toggle" title="Agrega espacio en blanco abajo para dibujar tu esquema o idea">
            <input type="checkbox" data-cap-pad="1" ${this.extraPad ? "checked" : ""} />
            <span>+ Espacio esquema</span>
          </label>
        </div>
        <div class="cap-bar-group">
          <span class="cap-counts" data-cap-counts="1">🟢 ${summary.counts.good} · 🔴 ${summary.counts.error} · 🔵 ${summary.counts.idea}</span>
          <button type="button" class="cap-btn" data-cap-act="undo" ${this.undoStack.length === 0 ? "disabled" : ""} title="Deshacer">↶</button>
          <button type="button" class="cap-btn" data-cap-act="clear-marks" title="Limpiar todas las marcas">🗑</button>
          <button type="button" class="cap-btn" data-cap-act="download-png" title="Descargar PNG HD">⬇ PNG</button>
          <button type="button" class="cap-btn" data-cap-act="copy-json" title="Copiar análisis JSON para IA">{ } IA</button>
          <button type="button" class="cap-btn is-primary" data-cap-act="export-ai">🚀 Copiar y Guardar IA</button>
          <button type="button" class="cap-btn" data-cap-act="gallery">📚 (${savedCount})</button>
          <button type="button" class="cap-close-btn" data-cap-act="close" title="Cerrar estudio">✕</button>
        </div>`;

      bodyHtml = `
        <div class="cap-stage" id="cap-stage">
          <canvas id="cap-work-canvas" class="cap-work-canvas"></canvas>
        </div>`;
    } else if (this.phase === "gallery") {
      const crops = this.store ? this.store.listCrops() : [];
      toolbarHtml = `
        <div class="cap-bar-group">
          <strong class="cap-title">📚 Capturas Guardadas para IA (${crops.length})</strong>
          <button type="button" class="cap-btn" data-cap-act="back-from-gallery">← Volver al estudio</button>
        </div>
        <div class="cap-bar-group">
          <button type="button" class="cap-close-btn" data-cap-act="close" title="Cerrar">✕</button>
        </div>`;

      bodyHtml = `
        <div class="cap-gallery-wrap">
          ${
            crops.length === 0
              ? `<div class="cap-gallery-empty">Todavía no has guardado capturas anotadas. Usa <b>🚀 Copiar y Guardar IA</b> para guardarlas aquí.</div>`
              : `<div class="cap-gallery-grid">
                  ${crops
                    .map((c) => {
                      const dt = c.createdAt ? new Date(c.createdAt).toLocaleString("es-CL", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }) : "";
                      const cnt = c.counts || { good: 0, error: 0, idea: 0 };
                      return `<article class="cap-gal-card">
                        <img src="${c.dataUrl}" alt="Captura anotada ${dt}" />
                        <div class="cap-gal-meta">
                          <strong>${c.source || "Captura"} · ${dt}</strong>
                          <small>🟢 ${cnt.good || 0} · 🔴 ${cnt.error || 0} · 🔵 ${cnt.idea || 0} · ${c.widthPx || 0}×${c.heightPx || 0}px</small>
                        </div>
                        <div class="cap-gal-actions">
                          <button type="button" class="cap-btn is-primary" data-gal-copy="${c.id}">📋 Copiar foto</button>
                          <button type="button" class="cap-btn" data-gal-dl="${c.id}">⬇ PNG</button>
                          <button type="button" class="cap-btn is-danger" data-gal-del="${c.id}" title="Eliminar">🗑</button>
                        </div>
                      </article>`;
                    })
                    .join("")}
                </div>`
          }
        </div>`;
    }

    this.overlay.innerHTML = `
      <div class="cap-studio-shell">
        <header class="cap-toolbar">${toolbarHtml}</header>
        ${bodyHtml}
      </div>`;

    this._bindToolbarEvents();
    if (this.phase === "crop" || this.phase === "annotate") {
      this._mountWorkCanvas();
    }
  }

  _bindToolbarEvents() {
    this.overlay.querySelectorAll("[data-cap-src]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const src = btn.dataset.capSrc;
        if (src === "sheet") this.captureCurrentSheet();
        else if (src === "file") this.fileInput.click();
        else if (src === "paste") this.pasteFromClipboardButton();
        else if (src === "screen") this.captureScreenDisplay();
      });
    });

    this.overlay.querySelectorAll("[data-cap-tag]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeTagId = btn.dataset.capTag;
        if (this.activeTool === "eraser") this.activeTool = "free";
        this.render();
      });
    });

    this.overlay.querySelectorAll("[data-cap-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeTool = btn.dataset.capTool;
        this.render();
      });
    });

    this.overlay.querySelectorAll("[data-cap-sz]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.activeSizeId = btn.dataset.capSz;
        this.render();
      });
    });

    const padChk = this.overlay.querySelector("[data-cap-pad]");
    if (padChk) {
      padChk.addEventListener("change", (e) => {
        this.extraPad = Boolean(e.target.checked);
        this._mountWorkCanvas();
      });
    }

    this.overlay.querySelectorAll("[data-cap-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.capAct;
        if (act === "close") this.close();
        else if (act === "confirm-crop") this.confirmCrop({ useFull: false });
        else if (act === "use-full") this.confirmCrop({ useFull: true });
        else if (act === "back-crop") {
          this.phase = "crop";
          this.render();
        } else if (act === "undo") this.undoAnnotation();
        else if (act === "clear-marks") this.clearAnnotations();
        else if (act === "export-ai") await this.exportCopyAndSave({ downloadOnly: false });
        else if (act === "download-png") await this.exportCopyAndSave({ downloadOnly: true });
        else if (act === "copy-json") await this.copySummaryJson();
        else if (act === "gallery") {
          this._prevPhase = this.phase;
          this.phase = "gallery";
          this.render();
        } else if (act === "back-from-gallery") {
          this.phase = this.croppedCanvas ? (this._prevPhase || "annotate") : "crop";
          this.render();
        }
      });
    });

    // Gallery actions
    this.overlay.querySelectorAll("[data-gal-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const rec = this.store?.listCrops().find((c) => c.id === btn.dataset.galCopy);
        if (!rec) return;
        const res = await copyDataUrlToClipboard(rec.dataUrl);
        this.onToast(res.ok ? "📋 Captura anotada copiada al portapapeles" : "No se pudo copiar (usa ⬇ PNG)");
      });
    });
    this.overlay.querySelectorAll("[data-gal-dl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rec = this.store?.listCrops().find((c) => c.id === btn.dataset.galDl);
        if (!rec) return;
        triggerDownload(`feedback-spen-${rec.id}.png`, rec.dataUrl, true);
      });
    });
    this.overlay.querySelectorAll("[data-gal-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.store?.deleteCrop(btn.dataset.galDel);
        this.render();
      });
    });
  }

  _mountWorkCanvas() {
    this._stageEl = this.overlay.querySelector("#cap-stage");
    this._workCanvas = this.overlay.querySelector("#cap-work-canvas");
    if (!this._stageEl || !this._workCanvas) return;
    this._workCtx = this._workCanvas.getContext("2d");

    const fitAndDraw = () => {
      if (!this._stageEl || !this._workCanvas) return;
      const rect = this._stageEl.getBoundingClientRect();
      const vw = Math.max(240, rect.width - 28);
      const vh = Math.max(200, rect.height - 28);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const { w: boardW, h: boardH } = this._getBoardSize();

      const scale = Math.min(vw / Math.max(1, boardW), vh / Math.max(1, boardH));
      const drawW = Math.max(1, Math.round(boardW * scale));
      const drawH = Math.max(1, Math.round(boardH * scale));

      this._workCanvas.style.width = `${drawW}px`;
      this._workCanvas.style.height = `${drawH}px`;
      this._workCanvas.width = Math.round(drawW * dpr);
      this._workCanvas.height = Math.round(drawH * dpr);
      this._viewFit = { scale, dpr, drawW, drawH, boardW, boardH };
      this._renderWorkCanvas();
    };

    requestAnimationFrame(fitAndDraw);
    this._bindWorkCanvasPointers();
  }

  _clientToBoard(clientX, clientY) {
    const rect = this._workCanvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const sc = this._viewFit.scale || 1;
    return {
      x: Math.max(0, Math.min(this._viewFit.boardW, sx / sc)),
      y: Math.max(0, Math.min(this._viewFit.boardH, sy / sc)),
    };
  }

  _bindWorkCanvasPointers() {
    const canvas = this._workCanvas;
    if (!canvas) return;

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (e.pointerType === "pen") this._lastPenTs = performance.now();
      // Basic palm guard when S-Pen was just used
      if (e.pointerType === "touch" && (performance.now() - this._lastPenTs < 900 || (e.width > 32 && e.height > 32))) {
        return;
      }

      e.preventDefault();
      this._activePointerId = e.pointerId;
      try {
        if (e.pointerType !== "touch") canvas.setPointerCapture(e.pointerId);
      } catch {}

      const pt = this._clientToBoard(e.clientX, e.clientY);
      const p = e.pointerType === "pen" ? Math.max(0.12, Math.min(1, e.pressure || 0.5)) : 0.55;

      if (this.phase === "crop") {
        this._cropDrag = { x0: pt.x, y0: pt.y };
        this.cropRect = { x: pt.x, y: pt.y, w: 0, h: 0 };
        this._renderWorkCanvas();
        return;
      }

      // Annotate phase
      if (this.activeTool === "eraser") {
        this._eraseAtBoardPoint(pt.x, pt.y);
        return;
      }

      const tag = this._getActiveTag();
      const width = this._getActiveSizePx() / Math.max(0.35, Math.min(1.2, this._viewFit.scale));
      this.activeAnnot = {
        id: `a_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        kind: this.activeTool,
        tagId: tag.id,
        color: tag.color,
        width: Math.max(1.5, Math.min(16, width)),
        points: [{ x: pt.x, y: pt.y, p }],
      };
      this._renderWorkCanvas();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (this._activePointerId !== e.pointerId) return;
      e.preventDefault();
      const pt = this._clientToBoard(e.clientX, e.clientY);

      if (this.phase === "crop" && this._cropDrag) {
        const x = Math.min(this._cropDrag.x0, pt.x);
        const y = Math.min(this._cropDrag.y0, pt.y);
        const w = Math.abs(pt.x - this._cropDrag.x0);
        const h = Math.abs(pt.y - this._cropDrag.y0);
        this.cropRect = { x, y, w, h };
        this._renderWorkCanvas();
        return;
      }

      if (this.activeTool === "eraser") {
        this._eraseAtBoardPoint(pt.x, pt.y);
        return;
      }

      if (!this.activeAnnot) return;
      const coalesced = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [e];
      for (const ce of coalesced) {
        const cpt = this._clientToBoard(ce.clientX, ce.clientY);
        const p = ce.pointerType === "pen" ? Math.max(0.12, Math.min(1, ce.pressure || 0.5)) : 0.55;
        if (this.activeAnnot.kind === "free") {
          const last = this.activeAnnot.points[this.activeAnnot.points.length - 1];
          if (!last || Math.hypot(cpt.x - last.x, cpt.y - last.y) >= 1.5) {
            this.activeAnnot.points.push({ x: cpt.x, y: cpt.y, p });
          }
        } else {
          // arrow or rect: keep [start, end]
          this.activeAnnot.points = [this.activeAnnot.points[0], { x: cpt.x, y: cpt.y, p }];
        }
      }
      this._renderWorkCanvas();
    });

    const finishPointer = (e) => {
      if (this._activePointerId !== e.pointerId) return;
      this._activePointerId = null;

      if (this.phase === "crop") {
        this._cropDrag = null;
        const confirmBtn = this.overlay.querySelector('[data-cap-act="confirm-crop"]');
        if (confirmBtn && this.cropRect && this.cropRect.w >= 20 && this.cropRect.h >= 20) {
          confirmBtn.textContent = "✂ Recortar y Anotar →";
        }
        this._renderWorkCanvas();
        return;
      }

      if (this.activeAnnot) {
        this._pushAnnotUndo();
        this.annotations.push(this.activeAnnot);
        this.activeAnnot = null;
        this._renderWorkCanvas();
        this._updateCounterBadges();
      }
    };

    canvas.addEventListener("pointerup", finishPointer);
    canvas.addEventListener("pointercancel", finishPointer);
  }

  _eraseAtBoardPoint(bx, by) {
    const hitR = 16 / Math.max(0.35, this._viewFit.scale);
    let erased = false;
    const kept = [];
    for (const a of this.annotations) {
      let hit = false;
      if (a.kind === "rect" && a.points.length >= 2) {
        const [p0, p1] = a.points;
        const minX = Math.min(p0.x, p1.x), maxX = Math.max(p0.x, p1.x);
        const minY = Math.min(p0.y, p1.y), maxY = Math.max(p0.y, p1.y);
        const nearX = (Math.abs(bx - minX) <= hitR || Math.abs(bx - maxX) <= hitR) && by >= minY - hitR && by <= maxY + hitR;
        const nearY = (Math.abs(by - minY) <= hitR || Math.abs(by - maxY) <= hitR) && bx >= minX - hitR && bx <= maxX + hitR;
        hit = nearX || nearY;
      } else {
        for (let i = 0; i < a.points.length; i++) {
          const p = a.points[i];
          if (Math.hypot(p.x - bx, p.y - by) <= hitR + a.width * 0.6) {
            hit = true;
            break;
          }
        }
      }
      if (hit) erased = true;
      else kept.push(a);
    }
    if (erased) {
      this._pushAnnotUndo();
      this.annotations = kept;
      this._renderWorkCanvas();
      this._updateCounterBadges();
    }
  }

  _drawAnnotation(ctx, a, scale = 1) {
    if (!a || !a.points || a.points.length === 0) return;
    ctx.save();
    ctx.strokeStyle = a.color;
    ctx.fillStyle = a.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.2, a.width * scale);

    if (a.kind === "rect" && a.points.length >= 2) {
      const p0 = a.points[0];
      const p1 = a.points[a.points.length - 1];
      const x = Math.min(p0.x, p1.x) * scale;
      const y = Math.min(p0.y, p1.y) * scale;
      const w = Math.abs(p1.x - p0.x) * scale;
      const h = Math.abs(p1.y - p0.y) * scale;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x, y, w, h, 8 * scale) : ctx.rect(x, y, w, h);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (a.kind === "arrow" && a.points.length >= 2) {
      const p0 = a.points[0];
      const p1 = a.points[a.points.length - 1];
      const x0 = p0.x * scale, y0 = p0.y * scale;
      const x1 = p1.x * scale, y1 = p1.y * scale;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      const ang = Math.atan2(y1 - y0, x1 - x0);
      const headLen = Math.max(12 * scale, ctx.lineWidth * 4.2);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - headLen * Math.cos(ang - 0.48), y1 - headLen * Math.sin(ang - 0.48));
      ctx.lineTo(x1 - headLen * Math.cos(ang + 0.48), y1 - headLen * Math.sin(ang + 0.48));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    // Freehand smooth quadratic stroke with subtle pressure taper
    const pts = a.points;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x * scale, pts[0].y * scale, Math.max(1.2, a.width * scale * 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const mx1 = ((prev.x + curr.x) * 0.5) * scale;
      const my1 = ((prev.y + curr.y) * 0.5) * scale;
      const mx2 = ((curr.x + next.x) * 0.5) * scale;
      const my2 = ((curr.y + next.y) * 0.5) * scale;
      const pFactor = 0.68 + 0.55 * (curr.p ?? 0.55);
      ctx.lineWidth = Math.max(1.0, a.width * scale * pFactor);
      ctx.beginPath();
      if (i === 1) {
        ctx.moveTo(prev.x * scale, prev.y * scale);
        ctx.lineTo(mx1, my1);
      } else {
        ctx.moveTo(mx1, my1);
      }
      ctx.quadraticCurveTo(curr.x * scale, curr.y * scale, mx2, my2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderWorkCanvas() {
    const ctx = this._workCtx;
    if (!ctx || !this._workCanvas) return;
    const { scale, dpr, drawW, drawH, boardW, boardH } = this._viewFit;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, drawW, drawH);

    if (this.phase === "crop") {
      if (this.sourceCanvas) {
        ctx.drawImage(this.sourceCanvas, 0, 0, drawW, drawH);
      }
      if (this.cropRect && this.cropRect.w > 4 && this.cropRect.h > 4) {
        const rx = this.cropRect.x * scale;
        const ry = this.cropRect.y * scale;
        const rw = this.cropRect.w * scale;
        const rh = this.cropRect.h * scale;
        // Dim exterior
        ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
        ctx.fillRect(0, 0, drawW, ry);
        ctx.fillRect(0, ry + rh, drawW, drawH - (ry + rh));
        ctx.fillRect(0, ry, rx, rh);
        ctx.fillRect(rx + rw, ry, drawW - (rx + rw), rh);
        // Teal crisp crop frame
        ctx.strokeStyle = "#14b8a6";
        ctx.lineWidth = 2;
        ctx.strokeRect(rx, ry, rw, rh);
        // Dimension pill
        const lbl = `${Math.round(this.cropRect.w)} × ${Math.round(this.cropRect.h)} px`;
        ctx.fillStyle = "#0f766e";
        ctx.fillRect(rx, Math.max(0, ry - 22), 112, 20);
        ctx.fillStyle = "#ffffff";
        ctx.font = "600 11px ui-monospace, monospace";
        ctx.fillText(lbl, rx + 7, Math.max(14, ry - 8));
      }
      ctx.restore();
      return;
    }

    // Annotate phase
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, drawW, drawH);
    if (this.croppedCanvas) {
      const imgH = this.croppedCanvas.height * scale;
      ctx.drawImage(this.croppedCanvas, 0, 0, drawW, imgH);
      if (this.extraPad) {
        // Subtle dot grid in extra sketch zone
        ctx.fillStyle = "rgba(100,116,139,0.22)";
        const step = Math.max(12, 26 * scale);
        for (let gx = step; gx < drawW; gx += step) {
          for (let gy = imgH + step; gy < drawH; gy += step) {
            ctx.fillRect(gx, gy, 1.4, 1.4);
          }
        }
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(0, imgH + 1);
        ctx.lineTo(drawW, imgH + 1);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = "#64748b";
        ctx.font = "600 11px system-ui, sans-serif";
        ctx.fillText("Espacio para esquema / idea ✏️", 10, imgH + 16);
      }
    }

    for (const a of this.annotations) {
      this._drawAnnotation(ctx, a, scale);
    }
    if (this.activeAnnot) {
      this._drawAnnotation(ctx, this.activeAnnot, scale);
    }
    ctx.restore();
  }
}
