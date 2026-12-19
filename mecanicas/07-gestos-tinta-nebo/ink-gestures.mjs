/**
 * Mecánica 07 — Protección contra Borrado Accidental (Tachar para borrar ELIMINADO)
 *
 * A petición explícita del usuario, el gesto "tachar para borrar" fue desactivado
 * permanentemente para que escribir rápido, sombrear o corregir nunca elimine trazos.
 */
export function detectScribbleToErase() {
  return { isScribble: false, targetIds: [], reversals: 0, pathRatio: 0 };
}
