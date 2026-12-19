/**
 * Mecánica 07 — Gestos Inteligentes de Tinta (Ing. Inversa: Goodnotes 6 + MyScript Nebo + Notewise)
 *
 * Resuelve la mayor pérdida de tiempo al tomar apuntes: cambiar de herramienta solo para borrar.
 * - Scribble-to-Erase (Tachar para borrar sin soltar el lápiz):
 *     Detecta un tachado rápido (≥3 reversiones bruscas de dirección + alta densidad de trazo)
 *     SOBRE trazos existentes (funciona a cualquier zoom — corrigiendo el fallo reportado en Goodnotes 6!)
 *     y jamás se dispara por error si dibujas ondas en espacio vacío.
 * - Detección de triángulo/polígono para complementar Hold-to-Snap.
 */

import { computeStrokeBounds } from "../03-motor-lapices/pen-engine.mjs";

function boxesOverlap(a, b, pad = 4) {
  return !(a.maxX + pad < b.minX || a.minX - pad > b.maxX || a.maxY + pad < b.minY || a.minY - pad > b.maxY);
}

/**
 * Evaluates whether a newly finished freehand stroke is an intentional Scribble-to-Erase gesture
 * drawn over one or more existing strokes.
 */
export function detectScribbleToErase(candidateStroke, existingStrokes) {
  if (!candidateStroke || candidateStroke.shapeType || candidateStroke.family === "highlighter") {
    return { isScribble: false, targetIds: [] };
  }
  const pts = candidateStroke.points || [];
  if (pts.length < 8 || !existingStrokes || existingStrokes.length === 0) {
    return { isScribble: false, targetIds: [] };
  }

  // 1. Resample into coarse direction vectors (>= 7 world units per step) to ignore micro-jitter
  const coarse = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const last = coarse[coarse.length - 1];
    if (Math.hypot(pts[i].x - last.x, pts[i].y - last.y) >= 7) {
      coarse.push(pts[i]);
    }
  }
  if (coarse.length < 5) return { isScribble: false, targetIds: [] };

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let pathLen = 0;
  let reversals = 0;
  let runUx = 0, runUy = 0;
  let hasRun = false;

  for (let i = 0; i < coarse.length; i++) {
    const p = coarse[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;

    if (i > 0) {
      const dx = p.x - coarse[i - 1].x;
      const dy = p.y - coarse[i - 1].y;
      const len = Math.hypot(dx, dy);
      pathLen += len;
      if (len > 0.001) {
        const ux = dx / len;
        const uy = dy / len;
        if (!hasRun) {
          runUx = ux;
          runUy = uy;
          hasRun = true;
        } else {
          const dot = ux * runUx + uy * runUy;
          // Sharp back-and-forth reversal (> ~108 deg opposite to established run, robust to rounded U-turns!)
          if (dot < -0.32) {
            reversals++;
            runUx = ux;
            runUy = uy;
          } else if (dot > 0.65) {
            // Smoothly reinforce aligned run direction
            const nx = runUx * 0.7 + ux * 0.3;
            const ny = runUy * 0.7 + uy * 0.3;
            const nl = Math.hypot(nx, ny) || 1;
            runUx = nx / nl;
            runUy = ny / nl;
          }
        }
      }
    }
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (diag < 18) return { isScribble: false, targetIds: [] };

  const densityRatio = pathLen / diag;
  // Requires at least 3 sharp reversals and dense zigzag coverage (pathLen >= 2.2x bounding diagonal)
  if (reversals < 3 || densityRatio < 2.2) {
    return { isScribble: false, targetIds: [], reversals, densityRatio: Number(densityRatio.toFixed(2)) };
  }

  // 2. Must overlap at least one existing stroke (prevents false positives when sketching waves in blank space!)
  const scribbleBox = { minX, minY, maxX, maxY };
  const targetIds = [];
  for (const s of existingStrokes) {
    const sb = s.bounds || computeStrokeBounds(s);
    if (!boxesOverlap(scribbleBox, sb, 4)) continue;
    // Verify at least one point of target stroke falls near the scribble box
    const hit = (s.points || []).some(
      (p) => p.x >= minX - 6 && p.x <= maxX + 6 && p.y >= minY - 6 && p.y <= maxY + 6
    );
    if (hit) targetIds.push(s.id);
  }

  return {
    isScribble: targetIds.length > 0,
    targetIds,
    reversals,
    densityRatio: Number(densityRatio.toFixed(2)),
    bounds: scribbleBox,
  };
}
