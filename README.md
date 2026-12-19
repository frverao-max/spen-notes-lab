# S-Pen Notes Lab

Laboratorio modular e independiente de mecánicas de escritura con **Samsung S-Pen** para tablets, enriquecido mediante **ingeniería inversa de las 5 mejores apps de notas del mercado** ([Estudio comparativo completo](docs/01-benchmark-y-ingenieria-inversa-apps-notas.md)): **Samsung Notes**, **Notewise**, **Goodnotes 6**, **Concepts** y **MyScript Notes (Nebo)**.

## Catálogo Ordenado de Mecánicas (`M01`–`M10`)

| Código | Módulo / Carpeta | Inspiración / Ingeniería Inversa | Qué prueba y resuelve |
| :--- | :--- | :--- | :--- |
| **M01** | `mecanicas/01-spen-fisica/` | Samsung Notes (Wacom EMR 4096) | Curvas cúbicas Bezier 4096 niveles (`Samsung Natural`, `Suave+`, `Firme`, `Lineal`), `OneEuroFilter2D`, `PalmRejectionGuard`, `HandOcclusionModel` (`0 px²` en esquinas) y `TiltMapper`. |
| **M02** | `mecanicas/02-hoja-infinita/` | Concepts + Notewise | Hoja infinita vectorial (`18%–800%` zoom sin pixelación), culling espacial, 6 fondos de papel (incl. ECG y Pizarra Oscura), `getCoalescedEvents`, `getPredictedEvents`, gestos 2/3 dedos Undo/Redo, borrador trazo/área, lazo y *Hold-to-Snap*. |
| **M03** | `mecanicas/03-motor-lapices/` | Samsung Notes + Concepts | 9 motores vectoriales: Grafito `2H`/`HB`/`6B` con grano orgánico `2×2` en coordenadas de mundo + sombreado por `tilt`, Punta Fina `0.4`, Bolígrafo, Pluma Fuente, Caligrafía, Pincel y Destacador. Cinta unificada de **0 costuras** con gradiente continuo por presión. |
| **M04** | `mecanicas/04-popup-rapido-spen/` | Concepts (Wheel) + Samsung Notes | Ventana emergente contextual *Hand-Safe* junto a la punta del S-Pen (`0 px²` oclusión diestro/zurdo) con favoritos 1-toque, colores semánticos, grosores, borrador, formas, **Cinta**, **Láser**, **Regla** y **Recorte IA**. |
| **M05** | `mecanicas/05-recorte-ia-export/` | Infraestructura propia AI-Ready | Recorte libre → PNG HD en "Modo Lectura IA" (fondo blanco puro, alto contraste) + grafo semántico (bloques en orden de lectura, roles por color, destacados, flechas `B2 ⟶ B3`) + copia 1-toque al portapapeles (`image/png`) + galería local IndexedDB. |
| **M06** | `mecanicas/06-simulador-spen/` | Evolución `lapiz-spen-simulado` | Simulador visual S-Pen que escribe trazos reales a través del mismo pipeline EMR (`1×/2×/4×`), compara los 9 lápices, ejecuta pruebas de presión 4096, palma y zoom `400%`. |
| **M07** | `mecanicas/07-gestos-tinta-nebo/` | MyScript Nebo + Goodnotes 6 | **Tachar para Borrar (*Scribble-to-Erase*)** sin cambiar de herramienta: detecta ≥3 reversiones de dirección + alta densidad sobre trazos existentes (inmune a zoom y sin falsos positivos en espacio vacío). |
| **M08** | `mecanicas/08-cinta-estudio-y-laser/` | Goodnotes 6 + Notewise | **Cinta de Estudio (*Active Recall Tape*)** arrastrable con 1-toque para revelar/ocultar respuestas + **Puntero Láser efímero** luminoso que se desvanece en `1.4 s` sin ensuciar tus apuntes. |
| **M09** | `mecanicas/09-regla-y-precision-concepts/` | Concepts + Goodnotes | **Regla de Precisión Rotable Imantada**: arrastrable, rotable con imán a `0°/15°/30°/45°/90°` y proyección ortogonal automática del S-Pen sobre el borde (`0.00 px` de desviación perpendicular). |
| **M10** | `mecanicas/10-auditoria-integral/` | Auditoría propia automatizada | Suite de verificación en tiempo real con S-Pen simulado que ejercita `M01`–`M09` en vivo, mide desviación de regla, oclusión `px²`, presión 4096, borrado por tachado, cinta/láser y recorte IA, y genera un Scorecard `10/10`. |
