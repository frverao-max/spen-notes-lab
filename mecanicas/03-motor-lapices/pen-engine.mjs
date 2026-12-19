/**
 * Mecánica 03 — Motor de Lápices, Minas, Grafito, Tintas y Destacadores
 * 100% Vectorial (resolución infinita en coordenadas de mundo, sin pixelación al hacer zoom).
 *
 * Soporta:
 * - Grafito Fino (2H), Intermedio (HB/2B) y Grueso (6B) con grano orgánico y sombreado por inclinación (tilt)
 * - Lápiz Normal / Punta Fina (Fineliner técnico / Gel)
 * - Pluma Fuente (cinta poligonal variable con presión, velocidad y taper natural)
 * - Tinta Caligráfica (punta biselada sensible al ángulo/tilt)
 * - Bolígrafo Fluido & Pincel de Tinta
 * - Destacador (mezcla multiply que no tapa el texto + opción línea recta automática)
 * - Formas vectoriales y Auto-Forma (Hold-to-Snap)
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export const SEMANTIC_COLORS = [
  { id: "ink-black", hex: "#14181f", name: "Negro Tinta", role: "idea_base", shortRole: "Base" },
  { id: "ink-graphite", hex: "#3d4450", name: "Grafito", role: "borrador_esquema", shortRole: "Grafito" },
  { id: "ink-blue", hex: "#155e8a", name: "Azul Profundo", role: "dato_detalle", shortRole: "Dato" },
  { id: "ink-teal", hex: "#0f766e", name: "Verde Clínico", role: "concepto_clave", shortRole: "Clave" },
  { id: "ink-red", hex: "#c82829", name: "Rojo Alerta", role: "alerta_error", shortRole: "Alerta" },
  { id: "ink-amber", hex: "#b85d0b", name: "Ámbar Duda", role: "duda_revisar", shortRole: "Duda" },
  { id: "hl-yellow", hex: "#fde047", name: "Dest. Amarillo", role: "prioridad_alta", shortRole: "Prioridad" },
  { id: "hl-mint", hex: "#6ee7b7", name: "Dest. Menta", role: "confirmado", shortRole: "Confirmado" },
  { id: "hl-coral", hex: "#fda4af", name: "Dest. Coral", role: "critico", shortRole: "Crítico" },
  { id: "ink-white", hex: "#f8fafc", name: "Tiza Blanca", role: "pizarra_claro", shortRole: "Blanco" },
];

export const CORE_PEN_IDS = ["graphite-mid", "fineliner", "brush-ink", "highlighter"];

export const PEN_CATALOG = [
  {
    id: "graphite-fine",
    family: "graphite",
    label: "Grafito Fino 2H",
    shortLabel: "2H Fino",
    badge: "0.45",
    category: "Grafito",
    baseSize: 0.4,
    minSize: 0.2,
    maxSize: 5,
    opacity: 0.98,
    pressureInfluence: 0.62,
    pressureToOpacity: 0.62,
    minWidthRatio: 0.45,
    maxWidthRatio: 1.35,
    velocityThinning: 0.12,
    tiltSpread: 0.85,
    grain: 0.54,
    taperStart: 0.85,
    taperEnd: 0.98,
    smoothing: 0.6,
    defaultColor: "#3d4450",
    description: "Mina dura 2H ultra precisa (0.2–5 px) con punta afilada y fluidez natural.",
  },
  {
    id: "graphite-mid",
    family: "graphite",
    label: "Lápiz Mina HB",
    shortLabel: "Mina",
    badge: "HB",
    category: "Grafito",
    baseSize: 0.6,
    minSize: 0.2,
    maxSize: 6,
    opacity: 1.0,
    pressureInfluence: 0.78,
    pressureToOpacity: 0.72,
    minWidthRatio: 0.36,
    maxWidthRatio: 1.54,
    velocityThinning: 0.12,
    tiltSpread: 1.8,
    grain: 0.62,
    taperStart: 0.85,
    taperEnd: 1.0,
    smoothing: 0.6,
    defaultColor: "#333942",
    description: "Tu receta calibrada de Lápiz Mina HB (0.6 px · Fluidez 60% · Presión 78% · Punta 100% · Mina 62%).",
  },
  {
    id: "graphite-thick",
    family: "graphite",
    label: "Grafito Grueso 6B",
    shortLabel: "6B Grueso",
    badge: "2.6",
    category: "Grafito",
    baseSize: 2.0,
    minSize: 0.4,
    maxSize: 16,
    opacity: 0.92,
    pressureInfluence: 0.88,
    pressureToOpacity: 0.82,
    minWidthRatio: 0.36,
    maxWidthRatio: 1.75,
    velocityThinning: 0.08,
    tiltSpread: 3.0,
    grain: 0.76,
    taperStart: 0.35,
    taperEnd: 0.55,
    smoothing: 0.56,
    defaultColor: "#262b33",
    description: "Mina blanda 6B: sombreado y degradado expresivo por inclinación.",
  },
  {
    id: "fineliner",
    family: "fineliner",
    label: "Lápiz Punta Fina",
    shortLabel: "Punta Fina",
    badge: "0.4",
    category: "Lápiz / Tinta",
    baseSize: 0.4,
    minSize: 0.2,
    maxSize: 5,
    opacity: 1.0,
    pressureInfluence: 0.42,
    pressureToOpacity: 0.1,
    minWidthRatio: 0.64,
    maxWidthRatio: 1.32,
    velocityThinning: 0.1,
    tiltSpread: 0,
    grain: 0,
    taperStart: 0.85,
    taperEnd: 1.0,
    smoothing: 0.6,
    defaultColor: "#14181f",
    description: "Tinta líquida punta fina calibrada (0.4 px · Fluidez 60% · Punta afilada 100% · 0% grano).",
  },
  {
    id: "ballpoint",
    family: "ballpoint",
    label: "Bolígrafo Fluido",
    shortLabel: "Bolígrafo",
    badge: "0.7",
    category: "Lápiz / Tinta",
    baseSize: 0.8,
    minSize: 0.2,
    maxSize: 8,
    opacity: 0.98,
    pressureInfluence: 0.44,
    pressureToOpacity: 0.36,
    minWidthRatio: 0.66,
    maxWidthRatio: 1.28,
    velocityThinning: 0.16,
    tiltSpread: 0,
    grain: 0.04,
    taperStart: 0.5,
    taperEnd: 0.68,
    smoothing: 0.6,
    defaultColor: "#155e8a",
    description: "Bolígrafo fluido calibrado: grosor limpio y respuesta natural a la presión.",
  },
  {
    id: "fountain",
    family: "fountain",
    label: "Pluma Fuente",
    shortLabel: "Pluma",
    badge: "F",
    category: "Tintas",
    baseSize: 0.8,
    minSize: 0.2,
    maxSize: 10,
    opacity: 1.0,
    pressureInfluence: 0.68,
    pressureToOpacity: 0.12,
    minWidthRatio: 0.34,
    maxWidthRatio: 1.54,
    velocityThinning: 0.22,
    tiltSpread: 0.18,
    grain: 0,
    taperStart: 0.82,
    taperEnd: 0.96,
    smoothing: 0.62,
    defaultColor: "#14181f",
    description: "Pluma fuente ultra fluida con punta afilada y modulación fina por presión.",
  },
  {
    id: "calligraphy",
    family: "calligraphy",
    label: "Tinta Caligráfica",
    shortLabel: "Caligrafía",
    badge: "C",
    category: "Tintas",
    baseSize: 2.2,
    minSize: 0.6,
    maxSize: 16,
    opacity: 0.96,
    pressureInfluence: 0.64,
    pressureToOpacity: 0.12,
    minWidthRatio: 0.44,
    maxWidthRatio: 1.5,
    velocityThinning: 0.16,
    tiltSpread: 0.55,
    nibAngleDeg: 38,
    nibRatio: 0.26,
    grain: 0,
    taperStart: 0.26,
    taperEnd: 0.34,
    smoothing: 0.62,
    defaultColor: "#0f766e",
    description: "Plumilla plana biselada (38°): ascendentes finos y descendentes con carácter.",
  },
  {
    id: "brush-ink",
    family: "brush",
    label: "Pincel Fluido",
    shortLabel: "Pincel",
    badge: "B",
    category: "Tintas",
    baseSize: 1.4,
    minSize: 0.3,
    maxSize: 14,
    opacity: 0.98,
    pressureInfluence: 0.9,
    pressureToOpacity: 0.28,
    minWidthRatio: 0.22,
    maxWidthRatio: 2.05,
    velocityThinning: 0.3,
    tiltSpread: 0.65,
    grain: 0.08,
    taperStart: 0.82,
    taperEnd: 0.96,
    smoothing: 0.64,
    defaultColor: "#14181f",
    description: "Pincel expresivo calibrado para escritura fina-gruesa sedosa (1.4 px · Fluidez 64% · Punta 96%).",
  },
  {
    id: "highlighter",
    family: "highlighter",
    label: "Destacador",
    shortLabel: "Destacador",
    badge: "H",
    category: "Marcado",
    baseSize: 11,
    minSize: 4,
    maxSize: 32,
    opacity: 0.4,
    pressureInfluence: 0.08,
    pressureToOpacity: 0.08,
    minWidthRatio: 0.92,
    maxWidthRatio: 1.08,
    velocityThinning: 0,
    tiltSpread: 0,
    grain: 0,
    straightLock: false,
    taperStart: 0,
    taperEnd: 0,
    smoothing: 0.68,
    defaultColor: "#fde047",
    description: "Resaltador con mezcla multiply: destaca sin tapar jamás tu letra fina debajo.",
  },
];

export const DEFAULT_FAVORITE_PRESETS = [
  { id: "fav-1", name: "Mina 0.6", penId: "graphite-mid", color: "#333942", size: 0.6, pressureInfluence: 0.78, smoothing: 0.6, taper: 1.0, opacity: 1.0, grain: 0.62, velocityThinning: 0.12 },
  { id: "fav-2", name: "Punta Fina 0.4", penId: "fineliner", color: "#14181f", size: 0.4, pressureInfluence: 0.42, smoothing: 0.6, taper: 1.0, opacity: 1.0, grain: 0, velocityThinning: 0.1 },
  { id: "fav-3", name: "Pincel 1.4", penId: "brush-ink", color: "#155e8a", size: 1.4, pressureInfluence: 0.9, smoothing: 0.64, taper: 0.96, opacity: 0.98, grain: 0.08, velocityThinning: 0.3 },
  { id: "fav-4", name: "Destacador", penId: "highlighter", color: "#fde047", size: 11, pressureInfluence: 0.08, smoothing: 0.68, taper: 0, opacity: 0.4, grain: 0, velocityThinning: 0 },
];

export function getPenProfile(penId) {
  return PEN_CATALOG.find((p) => p.id === penId) || PEN_CATALOG[1];
}

export function getSemanticRoleForColor(hex) {
  const norm = (hex || "").toLowerCase();
  if (norm === "#333942" || norm === "#262b33" || norm === "#3d4450") return "borrador_esquema";
  const found = SEMANTIC_COLORS.find((c) => c.hex.toLowerCase() === norm);
  return found ? found.role : "nota_libre";
}

/**
 * Deterministic offscreen graphite paper grain pattern cache keyed by hex color + grain intensity.
 * Tiled in world space so zooming never blurs or swims!
 */
const graphitePatternCache = new Map();

function getGraphitePattern(ctx, color, grainAmount = 0.65) {
  const key = `${color}_${Math.round(grainAmount * 10)}`;
  if (graphitePatternCache.has(key)) return graphitePatternCache.get(key);

  const size = 64;
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext("2d");

  const clean = color.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 40;
  const g = parseInt(clean.slice(2, 4), 16) || 44;
  const b = parseInt(clean.slice(4, 6), 16) || 52;

  const img = tctx.createImageData(size, size);
  const data = img.data;

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const cell = 2;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const n1 = rand();
      const n2 = Math.sin(x * 0.45 + y * 0.35) * 0.5 + 0.5;
      const tooth = n1 * 0.8 + n2 * 0.2;
      const threshold = 0.28 + grainAmount * 0.4;
      const alphaFactor = tooth < threshold ? 0.03 : clamp(((tooth - threshold) / (1 - threshold)) * 0.88 + 0.14, 0.14, 0.94);
      const aByte = Math.round(alphaFactor * 255);
      for (let dy = 0; dy < cell; dy++) {
        for (let dx = 0; dx < cell; dx++) {
          const idx = ((y + dy) * size + (x + dx)) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = aByte;
        }
      }
    }
  }
  tctx.putImageData(img, 0, 0);

  const pattern = ctx.createPattern(tile, "repeat");
  if (graphitePatternCache.size > 40) graphitePatternCache.clear();
  graphitePatternCache.set(key, pattern);
  return pattern;
}

/**
 * Smooth a polyline using multi-pass endpoint-preserving Laplacian averaging
 * (silky cursive flow without shrinking small letters).
 */
export function smoothWorldPoints(points, strength = 0.5) {
  if (!points || points.length < 3 || strength <= 0.02) return points;

  // Densificación adaptativa suave en tramos largos/curvos para eliminar esquinas poligonales en letras (c, e, o) con zoom 300%
  const dense = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (d > 3.2) {
      const steps = Math.min(4, Math.ceil(d / 2.6));
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const t2 = t * t;
        const t3 = t2 * t;
        const x =
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const y =
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
        dense.push({
          ...p1,
          x,
          y,
          p: p1.p + (p2.p - p1.p) * t,
          tx: (p1.tx || 0) + ((p2.tx || 0) - (p1.tx || 0)) * t,
          ty: (p1.ty || 0) + ((p2.ty || 0) - (p1.ty || 0)) * t,
          t: (p1.t || 0) + ((p2.t || 0) - (p1.t || 0)) * t,
        });
      }
    }
    dense.push(p2);
  }

  const passes = strength > 0.65 ? 3 : strength > 0.35 ? 2 : 1;
  const w = clamp(strength * 0.28, 0.05, 0.22);
  let cur = dense;
  for (let pass = 0; pass < passes; pass++) {
    const out = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      const prev = cur[i - 1];
      const curr = cur[i];
      const next = cur[i + 1];
      out.push({
        ...curr,
        x: curr.x * (1 - 2 * w) + (prev.x + next.x) * w,
        y: curr.y * (1 - 2 * w) + (prev.y + next.y) * w,
        p: curr.p * 0.64 + (prev.p + next.p) * 0.18,
      });
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

/**
 * Build a liquid-smooth variable-width vector ribbon polygon (left edge + right edge)
 * with EMA-smoothed velocity, kink-free cursive normals, and true round start/end caps.
 */
function buildVariableWidthPolygon(points, stroke) {
  const n = points.length;
  if (n < 2) return null;

  const left = [];
  const right = [];
  const radii = new Float32Array(n);
  const alphas = new Float32Array(n);
  const baseRadius = Math.max(0.1, stroke.size * 0.5);
  const pInf = stroke.pressureInfluence ?? 0.7;
  const pOp = stroke.pressureToOpacity ?? 0;
  const minW = stroke.minWidthRatio ?? 0.3;
  const maxW = stroke.maxWidthRatio ?? 1.5;
  const vThin = stroke.velocityThinning ?? 0.2;
  const tiltSpread = stroke.tiltSpread ?? 0;
  const taperStart = stroke.taperStart ?? 0.3;
  const taperEnd = stroke.taperEnd ?? 0.4;
  const isCalligraphy = stroke.family === "calligraphy";
  const nibAngleRad = ((stroke.nibAngleDeg ?? 38) * Math.PI) / 180;
  const nibRatio = stroke.nibRatio ?? 0.26;

  // Precompute cumulative arc length for silky start/end taper
  const cumLen = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    cumLen[i] = cumLen[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  const totalLen = Math.max(0.001, cumLen[n - 1]);
  const taperStartLen = Math.min(totalLen * 0.28, Math.max(3.5, stroke.size * 3.2) * taperStart);
  const taperEndLen = Math.min(totalLen * 0.32, Math.max(4.5, stroke.size * 3.8) * taperEnd);

  let smoothTx = 1;
  let smoothTy = 0;
  let hasDir = false;
  let smoothSpeed = 0.35;
  let smoothR = baseRadius;

  for (let i = 0; i < n; i++) {
    const pt = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];

    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty);
    if (len > 0.001) {
      tx /= len;
      ty /= len;
      if (!hasDir) {
        smoothTx = tx;
        smoothTy = ty;
        hasDir = true;
      } else {
        // Blend tangent smoothly; if turning >110 deg (tight cursive apex), snap cleanly without collapsing normal to 0!
        const dot = tx * smoothTx + ty * smoothTy;
        const blend = dot < -0.25 ? 0.85 : 0.62;
        const bx = smoothTx * (1 - blend) + tx * blend;
        const by = smoothTy * (1 - blend) + ty * blend;
        const bl = Math.hypot(bx, by);
        if (bl > 0.05) {
          smoothTx = bx / bl;
          smoothTy = by / bl;
        } else {
          smoothTx = tx;
          smoothTy = ty;
        }
      }
    }
    const nx = -smoothTy;
    const ny = smoothTx;

    // EMA-smoothed velocity (eliminates browser dt jitter & caterpillar lumps completely!)
    const dt = clamp((pt.t || 0) - (prev.t || 0), 4, 48);
    const stepDist = i > 0 ? Math.hypot(pt.x - prev.x, pt.y - prev.y) : 0;
    const rawSpeed = clamp(stepDist / dt, 0, 3.6);
    smoothSpeed = i === 0 ? rawSpeed : smoothSpeed * 0.76 + rawSpeed * 0.24;
    const velFactor = 1 - clamp(smoothSpeed * 0.22, 0, 0.42) * vThin;

    // Samsung 4096-level mapped pressure -> width factor
    const effP = clamp(pt.p ?? 0.5, 0.01, 1);
    const dynamicSpan = minW + (maxW - minW) * effP;
    const pressFactor = (1 - pInf) + pInf * dynamicSpan;

    // Pressure -> ink density / graphite opacity
    alphas[i] = (1 - pOp) + pOp * clamp(0.18 + Math.pow(effP, 0.78) * 0.88, 0.14, 1);

    // Tilt expansion (2H/HB/6B graphite shading)
    const tiltMag = Math.hypot(pt.tx || 0, pt.ty || 0);
    const tiltExcess = clamp((tiltMag - 24) / 42, 0, 1);
    const tiltFactor = 1 + tiltExcess * tiltSpread;

    // Silky start & end taper (cubic smoothstep for organic calligraphic tips)
    let taper = 1;
    if (taperStartLen > 0.1 && cumLen[i] < taperStartLen) {
      const f = cumLen[i] / taperStartLen;
      taper *= 0.26 + 0.74 * (f * f * (3 - 2 * f));
    }
    const distFromEnd = totalLen - cumLen[i];
    if (taperEndLen > 0.1 && distFromEnd < taperEndLen) {
      const f = distFromEnd / taperEndLen;
      taper *= 0.16 + 0.84 * (f * f * (3 - 2 * f));
    }

    let radius = baseRadius * pressFactor * velFactor * tiltFactor * taper;

    if (isCalligraphy) {
      const strokeAngle = Math.atan2(smoothTy, smoothTx);
      const angleDiff = Math.sin(strokeAngle - nibAngleRad);
      const nibFactor = nibRatio + (1 - nibRatio) * Math.abs(angleDiff);
      radius *= nibFactor;
    }

    radius = Math.max(0.08, radius);
    smoothR = i === 0 ? radius : smoothR * 0.58 + radius * 0.42;
    radii[i] = smoothR;

    left.push({ x: pt.x + nx * smoothR, y: pt.y + ny * smoothR });
    right.push({ x: pt.x - nx * smoothR, y: pt.y - ny * smoothR });
  }

  return { left, right, alphas, startR: radii[0], endR: radii[n - 1], totalLen };
}

/**
 * Build a cached Path2D for a variable-width ribbon polygon with true rounded semicircular caps.
 */
function buildRibbonPath2D(pts, poly) {
  const { left, right, startR, endR } = poly;
  const p = new Path2D();
  p.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length - 1; i++) {
    const mx = (left[i].x + left[i + 1].x) * 0.5;
    const my = (left[i].y + left[i + 1].y) * 0.5;
    p.quadraticCurveTo(left[i].x, left[i].y, mx, my);
  }
  p.lineTo(left[left.length - 1].x, left[left.length - 1].y);

  // Smooth rounded end cap around final point (anticlockwise=true curves outward in Y-down canvas)
  const endPt = pts[pts.length - 1];
  const rEnd = right[right.length - 1];
  const lEnd = left[left.length - 1];
  if (endR > 0.35) {
    const ang1 = Math.atan2(lEnd.y - endPt.y, lEnd.x - endPt.x);
    const ang2 = Math.atan2(rEnd.y - endPt.y, rEnd.x - endPt.x);
    p.arc(endPt.x, endPt.y, Math.max(0.2, Math.hypot(lEnd.x - endPt.x, lEnd.y - endPt.y)), ang1, ang2, true);
  } else {
    p.quadraticCurveTo(endPt.x, endPt.y, rEnd.x, rEnd.y);
  }

  for (let i = right.length - 2; i > 0; i--) {
    const mx = (right[i].x + right[i - 1].x) * 0.5;
    const my = (right[i].y + right[i - 1].y) * 0.5;
    p.quadraticCurveTo(right[i].x, right[i].y, mx, my);
  }
  p.lineTo(right[0].x, right[0].y);

  // Smooth rounded start cap around first point (anticlockwise=true curves outward in Y-down canvas)
  const startPt = pts[0];
  if (startR > 0.35) {
    const ang1 = Math.atan2(right[0].y - startPt.y, right[0].x - startPt.x);
    const ang2 = Math.atan2(left[0].y - startPt.y, left[0].x - startPt.x);
    p.arc(startPt.x, startPt.y, Math.max(0.2, Math.hypot(left[0].x - startPt.x, left[0].y - startPt.y)), ang1, ang2, true);
  } else {
    p.quadraticCurveTo(startPt.x, startPt.y, left[0].x, left[0].y);
  }
  p.closePath();
  return p;
}

/**
 * Draw any vector stroke cleanly into a world-transformed CanvasRenderingContext2D.
 * Uses cached Path2D & polygon geometry on committed strokes for locked 60–120 FPS!
 */
export function renderVectorStroke(ctx, stroke, { aiHighContrast = false, selected = false, isLive = false } = {}) {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  ctx.save();

  let drawColor = stroke.color;
  let drawAlpha = stroke.opacity ?? 1;
  if (aiHighContrast) {
    if (stroke.family === "graphite") {
      drawAlpha = Math.min(1, drawAlpha + 0.14);
    } else if (stroke.family !== "highlighter") {
      drawAlpha = 1;
    }
    if (drawColor.toLowerCase() === "#f8fafc" || drawColor.toLowerCase() === "#ffffff") {
      drawColor = "#14181f";
    }
  }

  ctx.globalAlpha = drawAlpha;

  if (stroke.family === "highlighter") {
    ctx.globalCompositeOperation = "multiply";
  }

  // 1. Geometric shapes (line, arrow, rect, ellipse)
  if (stroke.shapeType) {
    renderGeometricShape(ctx, stroke, drawColor);
    if (selected) renderSelectionOutline(ctx, stroke);
    ctx.restore();
    return;
  }

  // 2. Single-point dot
  if (pts.length === 1) {
    ctx.fillStyle = drawColor;
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(0.6, stroke.size * 0.52), 0, Math.PI * 2);
    ctx.fill();
    if (selected) renderSelectionOutline(ctx, stroke);
    ctx.restore();
    return;
  }

  // 3. Highlighter (smooth ribbon or straight-locked bar)
  if (stroke.family === "highlighter") {
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (stroke.straightLock && pts.length >= 2) {
      const a = pts[0];
      const b = pts[pts.length - 1];
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    } else {
      traceSmoothSpline(ctx, pts);
    }
    ctx.stroke();
    if (selected) renderSelectionOutline(ctx, stroke);
    ctx.restore();
    return;
  }

  // 4. Fineliner with flat tips & low pressure variance -> ultra-crisp cached spline
  if (
    stroke.family === "fineliner" &&
    (stroke.pressureInfluence ?? 0) < 0.15 &&
    (stroke.taperEnd ?? 0) < 0.22 &&
    (stroke.grain ?? 0) < 0.08
  ) {
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (!isLive && typeof Path2D !== "undefined") {
      if (!stroke._splineCache || stroke._splineCache.n !== pts.length) {
        const sp = new Path2D();
        traceSmoothSpline(sp, pts);
        stroke._splineCache = { n: pts.length, path: sp };
      }
      ctx.stroke(stroke._splineCache.path);
    } else {
      ctx.beginPath();
      traceSmoothSpline(ctx, pts);
      ctx.stroke();
    }
    if (selected) renderSelectionOutline(ctx, stroke);
    ctx.restore();
    return;
  }

  // 5. Variable-width ribbon polygon (Graphite 2H/HB/6B, Fineliner tapered, Fountain, Calligraphy, Ballpoint, Brush)
  let poly;
  let path2d = null;
  if (!isLive && stroke._polyCache && stroke._polyCache.n === pts.length && stroke._polyCache.size === stroke.size) {
    poly = stroke._polyCache.poly;
    path2d = stroke._polyCache.path;
  } else {
    poly = buildVariableWidthPolygon(pts, stroke);
    if (poly && typeof Path2D !== "undefined") {
      path2d = buildRibbonPath2D(pts, poly);
      if (!isLive) {
        stroke._polyCache = { n: pts.length, size: stroke.size, poly, path: path2d };
      }
    }
  }

  if (poly && path2d) {
    const { alphas, totalLen } = poly;
    const usePressureOpacity = !aiHighContrast && (stroke.pressureToOpacity ?? 0) >= 0.25 && pts.length >= 3;
    const hasGrain = (stroke.grain ?? 0) > 0.08 && !aiHighContrast;

    if (usePressureOpacity) {
      const cleanHex = drawColor.replace("#", "");
      const cr = parseInt(cleanHex.slice(0, 2), 16) || 24;
      const cg = parseInt(cleanHex.slice(2, 4), 16) || 28;
      const cb = parseInt(cleanHex.slice(4, 6), 16) || 36;

      const pFirst = pts[0];
      const pLast = pts[pts.length - 1];
      const chordDist = Math.hypot(pLast.x - pFirst.x, pLast.y - pFirst.y);
      const isDirectional = chordDist > 8 && chordDist / Math.max(1, totalLen) > 0.48;

      let sumA = 0, maxA = 0;
      for (let i = 0; i < alphas.length; i++) {
        sumA += alphas[i];
        if (alphas[i] > maxA) maxA = alphas[i];
      }
      const avgA = sumA / Math.max(1, alphas.length);

      if (isDirectional) {
        const grad = ctx.createLinearGradient(pFirst.x, pFirst.y, pLast.x, pLast.y);
        const stops = Math.min(18, Math.max(4, pts.length));
        const baseMul = hasGrain ? 0.68 : 1.0;
        for (let sIdx = 0; sIdx < stops; sIdx++) {
          const frac = sIdx / (stops - 1);
          const ptIdx = Math.min(alphas.length - 1, Math.round(frac * (alphas.length - 1)));
          const stopAlpha = clamp(drawAlpha * alphas[ptIdx] * baseMul, 0.06, 1);
          grad.addColorStop(frac, `rgba(${cr},${cg},${cb},${stopAlpha.toFixed(3)})`);
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = grad;
        ctx.fill(path2d);
      } else {
        ctx.globalAlpha = clamp(drawAlpha * avgA * (hasGrain ? 0.7 : 1), 0.1, 1);
        ctx.fillStyle = drawColor;
        ctx.fill(path2d);
      }

      if (hasGrain) {
        const pat = getGraphitePattern(ctx, drawColor, stroke.grain);
        if (pat) {
          ctx.save();
          ctx.clip(path2d);
          ctx.globalAlpha = clamp(drawAlpha * (0.28 + maxA * 0.42), 0.18, 0.72);
          ctx.fillStyle = pat;
          ctx.fill(path2d);
          ctx.restore();
        }
      }
    } else {
      if (hasGrain) {
        ctx.fillStyle = getGraphitePattern(ctx, drawColor, stroke.grain) || drawColor;
      } else {
        ctx.fillStyle = drawColor;
      }
      ctx.fill(path2d);
    }

    if (hasGrain) {
      let sumA = 0;
      for (let i = 0; i < alphas.length; i++) sumA += alphas[i];
      const avgA = sumA / Math.max(1, alphas.length);
      ctx.globalAlpha = drawAlpha * avgA * (aiHighContrast ? 0.65 : 0.24);
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = Math.max(0.2, stroke.size * 0.26);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      traceSmoothSpline(ctx, pts);
      ctx.stroke();
    }
  }

  if (selected) renderSelectionOutline(ctx, stroke);
  ctx.restore();
}

function traceSmoothSpline(ctx, pts) {
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 2) {
    ctx.lineTo(pts[1].x, pts[1].y);
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) * 0.5;
    const my = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

function renderGeometricShape(ctx, stroke, drawColor) {
  const a = stroke.points[0];
  const b = stroke.points[stroke.points.length - 1];
  ctx.strokeStyle = drawColor;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  if (stroke.shapeType === "line" || stroke.shapeType === "arrow") {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (stroke.shapeType === "arrow") {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const head = Math.max(10, stroke.size * 4.2);
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - head * Math.cos(ang - Math.PI / 6.5), b.y - head * Math.sin(ang - Math.PI / 6.5));
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - head * Math.cos(ang + Math.PI / 6.5), b.y - head * Math.sin(ang + Math.PI / 6.5));
      ctx.stroke();
    }
  } else if (stroke.shapeType === "rect") {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);
    const r = Math.min(8, w * 0.12, h * 0.12);
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.stroke();
  } else if (stroke.shapeType === "ellipse") {
    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const rx = Math.max(1, Math.abs(b.x - a.x) * 0.5);
    const ry = Math.max(1, Math.abs(b.y - a.y) * 0.5);
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function renderSelectionOutline(ctx, stroke) {
  const b = computeStrokeBounds(stroke);
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.globalCompositeOperation = "source-over";
  ctx.strokeStyle = "#0f766e";
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(b.minX - 4, b.minY - 4, b.maxX - b.minX + 8, b.maxY - b.minY + 8);
  ctx.restore();
}

export function computeStrokeBounds(stroke) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const pad = Math.max(2, (stroke.size || 2) * 1.4);
  for (const pt of stroke.points || []) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Heuristic Auto-Shape Detector (Hold-to-Snap):
 * When the user holds the S-Pen steady for ~380ms at the end of a freehand stroke,
 * detects whether they intended a Line, Arrow, Ellipse/Circle, or Rectangle!
 */
export function detectAutoShape(points) {
  if (!points || points.length < 6) return null;
  const first = points[0];
  const last = points[points.length - 1];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let pathLen = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) pathLen += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 28 || pathLen < 28) return null;

  const endDist = Math.hypot(last.x - first.x, last.y - first.y);

  // 1. Straight line check (path length almost equals endpoint distance)
  if (endDist > 26 && pathLen / endDist < 1.13) {
    return { shapeType: "line", points: [first, last] };
  }

  // 2. Closed loop -> Ellipse vs Rectangle
  if (endDist < diag * 0.28 && w > 18 && h > 18) {
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const rx = Math.max(1, w * 0.5);
    const ry = Math.max(1, h * 0.5);
    let ellipseErr = 0;
    let rectErr = 0;
    for (const p of points) {
      const nx = (p.x - cx) / rx;
      const ny = (p.y - cy) / ry;
      ellipseErr += Math.abs(Math.hypot(nx, ny) - 1);
      const dxEdge = Math.min(Math.abs(p.x - minX), Math.abs(p.x - maxX)) / rx;
      const dyEdge = Math.min(Math.abs(p.y - minY), Math.abs(p.y - maxY)) / ry;
      rectErr += Math.min(dxEdge, dyEdge);
    }
    ellipseErr /= points.length;
    rectErr /= points.length;

    if (ellipseErr < rectErr && ellipseErr < 0.26) {
      return { shapeType: "ellipse", points: [{ x: minX, y: minY, p: 0.5 }, { x: maxX, y: maxY, p: 0.5 }] };
    }
    if (rectErr < 0.26) {
      return { shapeType: "rect", points: [{ x: minX, y: minY, p: 0.5 }, { x: maxX, y: maxY, p: 0.5 }] };
    }
  }

  return null;
}
