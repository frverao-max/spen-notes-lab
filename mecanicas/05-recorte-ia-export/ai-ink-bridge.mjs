/**
 * Mecánica 05 — Infraestructura de Escritura "AI-Ready" + Recorte HD + Portapapeles + Persistencia Local
 *
 * LA GENIALIDAD:
 * Convierte trazos manuscritos libres en un paquete dual que una IA interpreta inmediatamente con máxima precisión:
 * 1. Imagen PNG "Modo Lectura IA" (2x–3x nitidez vectorial pura sobre blanco limpio sin ruido de cuadrícula)
 * 2. Grafo Semántico Estructurado (JSON + Markdown):
 *    - Agrupación espacial automática de trazos en Bloques lógicos (títulos, notas, esquemas)
 *    - Rol semántico por color (Base, Dato, Clave, Alerta, Duda, Prioridad)
 *    - Detección automática de Destacados (qué bloques fueron resaltados con destacador)
 *    - Detección automática de Cajas/Marcos y Flechas conectoras (Bloque A → Bloque B)
 * 3. Acciones 1-toque estilo Eco Corazón:
 *    - Copiar PNG HD al portapapeles del sistema (Samsung Edge Clipboard)
 *    - Copiar paquete Markdown+JSON para pegar directo a la IA
 *    - Guardar en IndexedDB local (galería de recortes/notas persistentes)
 *    - Descargar PNG / MD / JSON
 */

import { computeStrokeBounds, renderVectorStroke } from "../03-motor-lapices/pen-engine.mjs?v=10";

const CROPS_DB_KEY = "spen_notes_lab_ai_crops_v1";
const DOC_DB_NAME = "spen_notes_lab_db_v1";
const DOC_STORE = "notebooks";

function boxesOverlap(a, b, margin = 0) {
  return !(a.maxX + margin < b.minX || a.minX - margin > b.maxX || a.maxY + margin < b.minY || a.minY - margin > b.maxY);
}

/**
 * Spatial & semantic analyzer for handwritten vector strokes.
 * Clusters strokes into reading blocks, links arrows between blocks, and detects highlighted/boxed callouts.
 */
export function analyzeInkForAI(strokes, cropRect = null, noteTitle = "Apunte S-Pen") {
  // 1. Filter strokes inside cropRect (or use all strokes if full sheet)
  const targetStrokes = strokes.filter((s) => {
    const b = s.bounds || computeStrokeBounds(s);
    if (!cropRect) return true;
    const cBox = { minX: cropRect.x, minY: cropRect.y, maxX: cropRect.x + cropRect.w, maxY: cropRect.y + cropRect.h };
    return boxesOverlap(b, cBox, 4);
  });

  const textStrokes = [];
  const highlights = [];
  const connectors = [];
  const frames = [];

  for (const s of targetStrokes) {
    const b = s.bounds || computeStrokeBounds(s);
    if (s.family === "highlighter") {
      highlights.push({ stroke: s, bounds: b });
    } else if (s.shapeType === "arrow" || s.shapeType === "line") {
      connectors.push({ stroke: s, bounds: b });
    } else if (s.shapeType === "rect" || s.shapeType === "ellipse") {
      frames.push({ stroke: s, bounds: b });
    } else {
      textStrokes.push({ stroke: s, bounds: b });
    }
  }

  // 2. Cluster writing strokes into spatial blocks (union-find with proximity threshold)
  const n = textStrokes.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const bi = textStrokes[i].bounds;
      const bj = textStrokes[j].bounds;
      const timeGapMs = Math.abs((textStrokes[i].stroke.createdAt || 0) - (textStrokes[j].stroke.createdAt || 0));
      // Generous horizontal grouping for letters in the same word/line; tighter vertical grouping
      const dx = Math.max(0, Math.max(bi.minX - bj.maxX, bj.minX - bi.maxX));
      const dy = Math.max(0, Math.max(bi.minY - bj.maxY, bj.minY - bi.maxY));
      const sameLineCluster = dx < 46 && dy < 20;
      const sameParagraph = dx < 28 && dy < 32 && timeGapMs < 15000;
      if (sameLineCluster || sameParagraph) {
        union(i, j);
      }
    }
  }

  const groupsMap = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!groupsMap.has(r)) groupsMap.set(r, []);
    groupsMap.get(r).push(textStrokes[i]);
  }

  // Sort blocks in natural reading order (top-to-bottom, left-to-right)
  const rawBlocks = [...groupsMap.values()].map((items) => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const roleCounts = new Map();
    const penCounts = new Map();
    let avgSize = 0;

    for (const it of items) {
      const b = it.bounds;
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
      const role = it.stroke.semanticRole || "idea_base";
      roleCounts.set(role, (roleCounts.get(role) || 0) + 1);
      penCounts.set(it.stroke.penId, (penCounts.get(it.stroke.penId) || 0) + 1);
      avgSize += it.stroke.size || 2;
    }
    avgSize /= Math.max(1, items.length);

    const dominantRole = [...roleCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "idea_base";
    const dominantPen = [...penCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "fineliner";
    const bounds = { minX: Math.round(minX), minY: Math.round(minY), maxX: Math.round(maxX), maxY: Math.round(maxY) };

    const isHighlighted = highlights.some((h) => boxesOverlap(bounds, h.bounds, 6));
    const isFramed = frames.some((f) => boxesOverlap(bounds, f.bounds, 10));
    const hierarchy =
      items.length === 1 && (dominantPen.startsWith("graphite") || dominantPen === "brush-ink")
        ? "boceto_sombreado"
        : avgSize >= 3.4 || dominantPen === "calligraphy" || dominantPen === "brush-ink"
          ? "titulo_o_encabezado"
          : "contenido";

    return {
      strokeCount: items.length,
      dominantRole,
      dominantPen,
      hierarchy,
      highlighted: isHighlighted,
      framed: isFramed,
      bounds,
      center: { x: Math.round((minX + maxX) * 0.5), y: Math.round((minY + maxY) * 0.5) },
    };
  });

  rawBlocks.sort((a, b) => {
    if (Math.abs(a.bounds.minY - b.bounds.minY) > 36) return a.bounds.minY - b.bounds.minY;
    return a.bounds.minX - b.bounds.minX;
  });

  const blocks = rawBlocks.map((b, idx) => ({ id: `B${idx + 1}`, ...b }));

  // 3. Connect arrows to nearest start/end blocks
  const relations = connectors.map((c, idx) => {
    const pts = c.stroke.points;
    const start = pts[0];
    const end = pts[pts.length - 1];
    const nearestBlock = (pt) => {
      let best = null;
      let bestDist = 140;
      for (const blk of blocks) {
        const dx = Math.max(blk.bounds.minX - pt.x, 0, pt.x - blk.bounds.maxX);
        const dy = Math.max(blk.bounds.minY - pt.y, 0, pt.y - blk.bounds.maxY);
        const d = Math.hypot(dx, dy);
        if (d < bestDist) {
          bestDist = d;
          best = blk.id;
        }
      }
      return best;
    };
    return {
      id: `R${idx + 1}`,
      type: c.stroke.shapeType,
      from: nearestBlock(start) || "origen_libre",
      to: nearestBlock(end) || "destino_libre",
      semanticRole: c.stroke.semanticRole,
    };
  });

  // 4. Role summary
  const roleSummary = {};
  for (const s of targetStrokes) {
    const r = s.semanticRole || "nota_libre";
    roleSummary[r] = (roleSummary[r] || 0) + 1;
  }

  const packet = {
    schema: "spen-ai-note/v1",
    title: noteTitle,
    generatedAt: new Date().toISOString(),
    metrics: {
      totalStrokes: targetStrokes.length,
      blocksDetected: blocks.length,
      highlightsDetected: highlights.length,
      framesDetected: frames.length,
      relationsDetected: relations.length,
    },
    roleSummary,
    blocks,
    relations,
  };

  // 5. Generate clean Markdown summary ready for instant LLM ingestion
  const mdLines = [
    `# Paquete AI-Ready · ${noteTitle}`,
    `- **Trazos analizados:** ${packet.metrics.totalStrokes} | **Bloques:** ${blocks.length} | **Destacados:** ${highlights.length} | **Relaciones (flechas):** ${relations.length}`,
    "",
    "## Bloques detectados (orden de lectura)",
    ...(blocks.length === 0
      ? ["- *(Sin trazos en el área seleccionada)*"]
      : blocks.map((b) => {
          const kindLabel =
            b.hierarchy === "titulo_o_encabezado"
              ? "TÍTULO"
              : b.hierarchy === "boceto_sombreado"
                ? "BOCETO"
                : "NOTA";
          const flags = [
            kindLabel,
            `rol:${b.dominantRole}`,
            `lápiz:${b.dominantPen}`,
            b.highlighted ? "★ DESTACADO" : null,
            b.framed ? "▢ ENMARCADO" : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return `- **${b.id}** (${flags}) — ${b.strokeCount} trazos @ [${b.bounds.minX}, ${b.bounds.minY}]`;
        })),
  ];

  if (relations.length > 0) {
    mdLines.push("", "## Conexiones lógicas (flechas / líneas)");
    for (const r of relations) {
      mdLines.push(`- **${r.id}**: \`${r.from}\` ⟶ \`${r.to}\` (${r.type}, ${r.semanticRole})`);
    }
  }

  return {
    packet,
    markdown: mdLines.join("\n"),
    targetStrokes,
  };
}

/**
 * Render an ultra-sharp, AI-optimized HD PNG from vector world coordinates.
 * Mode "ai-clean" strips paper grid clutter and uses crisp pure-white high contrast
 * so vision LLMs transcribe small handwriting with near-100% fidelity.
 */
export function renderVectorCropToDataUrl(strokes, cropRect = null, { mode = "ai-clean", scale = 2.5, padding = 28 } = {}) {
  let relevant = strokes.filter((s) => {
    const b = s.bounds || computeStrokeBounds(s);
    if (!cropRect) return true;
    const cBox = { minX: cropRect.x, minY: cropRect.y, maxX: cropRect.x + cropRect.w, maxY: cropRect.y + cropRect.h };
    return boxesOverlap(b, cBox, 6);
  });

  // When capturing the full infinite sheet, automatically exclude isolated far-away stray dots/lines
  // (e.g. a single accidental stroke >700px outside the main note cluster) so handwriting stays large & crisp!
  if (!cropRect && relevant.length >= 8) {
    const centersX = relevant.map((s) => {
      const b = s.bounds || computeStrokeBounds(s);
      return (b.minX + b.maxX) * 0.5;
    }).sort((a, b) => a - b);
    const centersY = relevant.map((s) => {
      const b = s.bounds || computeStrokeBounds(s);
      return (b.minY + b.maxY) * 0.5;
    }).sort((a, b) => a - b);
    const q1x = centersX[Math.floor(centersX.length * 0.1)];
    const q3x = centersX[Math.floor(centersX.length * 0.9)];
    const q1y = centersY[Math.floor(centersY.length * 0.1)];
    const q3y = centersY[Math.floor(centersY.length * 0.9)];
    const spanX = Math.max(450, (q3x - q1x) * 1.4);
    const spanY = Math.max(350, (q3y - q1y) * 1.4);
    const core = relevant.filter((s) => {
      const b = s.bounds || computeStrokeBounds(s);
      const cx = (b.minX + b.maxX) * 0.5;
      const cy = (b.minY + b.maxY) * 0.5;
      return cx >= q1x - spanX && cx <= q3x + spanX && cy >= q1y - spanY && cy <= q3y + spanY;
    });
    if (core.length >= Math.max(4, Math.floor(relevant.length * 0.75))) {
      relevant = core;
    }
  }

  let x0, y0, w, h;
  if (cropRect && cropRect.w > 10 && cropRect.h > 10) {
    x0 = cropRect.x;
    y0 = cropRect.y;
    w = cropRect.w;
    h = cropRect.h;
  } else if (relevant.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of relevant) {
      const b = s.bounds || computeStrokeBounds(s);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    x0 = minX - padding;
    y0 = minY - padding;
    w = Math.max(120, maxX - minX + padding * 2);
    h = Math.max(80, maxY - minY + padding * 2);
  } else {
    x0 = -200;
    y0 = -120;
    w = 400;
    h = 240;
  }

  // Cap max canvas dimension safely at 3400px while keeping ultra-sharp resolution
  const maxDim = Math.max(w, h);
  const effScale = maxDim * scale > 3400 ? 3400 / maxDim : scale;

  const off = document.createElement("canvas");
  off.width = Math.max(1, Math.round(w * effScale));
  off.height = Math.max(1, Math.round(h * effScale));
  const ctx = off.getContext("2d");

  ctx.fillStyle = mode === "dark" ? "#141820" : "#ffffff";
  ctx.fillRect(0, 0, off.width, off.height);

  ctx.save();
  ctx.scale(effScale, effScale);
  ctx.translate(-x0, -y0);

  // Legibility boost in ai-clean mode so fine strokes survive chat/clipboard downscaling cleanly
  const minAiWorldSize = mode === "ai-clean" ? Math.max(1.8, maxDim / 520) : 0;
  for (const s of relevant) {
    if (mode === "ai-clean" && s.family !== "highlighter" && (s.size || 1.5) < minAiWorldSize) {
      renderVectorStroke(ctx, { ...s, size: minAiWorldSize }, { aiHighContrast: true, isLive: true });
    } else {
      renderVectorStroke(ctx, s, { aiHighContrast: mode === "ai-clean", isLive: true });
    }
  }
  ctx.restore();

  return {
    dataUrl: off.toDataURL("image/png"),
    widthPx: off.width,
    heightPx: off.height,
    worldRect: { x: Math.round(x0), y: Math.round(y0), w: Math.round(w), h: Math.round(h) },
  };
}

/**
 * Copy HD PNG to OS Clipboard (works on Samsung Galaxy Tab Edge Clipboard & desktop browsers).
 */
export async function copyDataUrlToClipboard(dataUrl) {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return { ok: true, method: "clipboard-image" };
    }
    return { ok: false, reason: "ClipboardItem no disponible en este contexto" };
  } catch (err) {
    return { ok: false, reason: err?.message || "Permiso de portapapeles denegado" };
  }
}

export async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    }
    return { ok: false, reason: "clipboard.writeText no disponible" };
  } catch (err) {
    return { ok: false, reason: err?.message || "Error al copiar texto" };
  }
}

export function triggerDownload(filename, contentOrDataUrl, isDataUrl = false) {
  const a = document.createElement("a");
  a.download = filename;
  if (isDataUrl) {
    a.href = contentOrDataUrl;
  } else {
    const blob = new Blob([contentOrDataUrl], { type: "text/plain;charset=utf-8" });
    a.href = URL.createObjectURL(blob);
  }
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Local persistent storage (IndexedDB + localStorage fallback) for notebooks & AI crops.
 */
export class LabNotebookStore {
  constructor() {
    this._dbPromise = this._openDb().catch(() => null);
  }

  _openDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(DOC_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DOC_STORE)) {
          db.createObjectStore(DOC_STORE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async saveNotebook(doc) {
    const payload = { ...doc, updatedAt: new Date().toISOString() };
    const db = await this._dbPromise;
    if (!db) {
      try {
        localStorage.setItem("spen_notes_lab_doc_main", JSON.stringify(payload));
      } catch {}
      return payload;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(DOC_STORE, "readwrite");
      tx.objectStore(DOC_STORE).put(payload);
      tx.oncomplete = () => resolve(payload);
      tx.onerror = () => reject(tx.error);
    });
  }

  async loadNotebook(id = "main_notebook") {
    const db = await this._dbPromise;
    if (!db) {
      try {
        const raw = localStorage.getItem("spen_notes_lab_doc_main");
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
    return new Promise((resolve) => {
      const tx = db.transaction(DOC_STORE, "readonly");
      const req = tx.objectStore(DOC_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  listCrops() {
    try {
      return JSON.parse(localStorage.getItem(CROPS_DB_KEY) || "[]");
    } catch {
      return [];
    }
  }

  saveCrop(cropRecord) {
    const list = this.listCrops();
    list.unshift(cropRecord);
    const trimmed = list.slice(0, 18);
    try {
      localStorage.setItem(CROPS_DB_KEY, JSON.stringify(trimmed));
    } catch {
      // If quota exceeded, keep latest 6
      try {
        localStorage.setItem(CROPS_DB_KEY, JSON.stringify(trimmed.slice(0, 6)));
      } catch {}
    }
    return trimmed;
  }

  deleteCrop(cropId) {
    const next = this.listCrops().filter((c) => c.id !== cropId);
    try {
      localStorage.setItem(CROPS_DB_KEY, JSON.stringify(next));
    } catch {}
    return next;
  }
}
