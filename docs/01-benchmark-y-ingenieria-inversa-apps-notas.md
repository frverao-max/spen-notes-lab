# 01 · Benchmark Mundial e Ingeniería Inversa de Apps de Notas con Stylus (2025–2026)

> Investigación, clasificación (de mejores a peores), análisis de fortalezas y traducción directa a **10 mecánicas modulares verificables** en `spen-notes-lab`.

---

## 1. Clasificación de Mejores a Peores (Enfoque Tablet + Samsung S-Pen)

### Top 5 Mejores Apps de Notas Manuscritas

| Puesto | Aplicación | Fortaleza Principal (Su "Superpoder") | Debilidad / Brecha que Superamos |
| :---: | :--- | :--- | :--- |
| **#1** | **Samsung Notes** | Latencia cercana a `0 ms` (predicción 120–240 Hz), curva S ergonómica Wacom EMR 4096 niveles, *palm rejection* nativo, botón lateral del S-Pen y densidad de tinta realista en lápiz/bolígrafo. | Sin hoja infinita bidireccional real, sin cinta de estudio (*active recall*), sin exportación semántica abierta para IA externa. |
| **#2** | **Notewise** | UI flotante minimalista, excelente rendimiento en Galaxy Tab, *Scribble-to-Erase*, *Hold-to-Shape*, puntero láser, *Zoombox* y consulta IA sobre apuntes. | Funciones críticas (*Scribble-to-Erase*, *Hold-to-Shape*) bloqueadas detrás de suscripción paga. |
| **#3** | **Goodnotes 6** | **Cinta de Estudio (*Tape Tool*)** para memorización activa (tocar para ocultar/revelar), **Scribble-to-Erase**, **Circle-to-Lasso**, puntero láser y regla. | Versión Android significativamente inferior a iPad; *Scribble-to-Erase* falla dentro de ventana de zoom y en trazos cortos. |
| **#4** | **Concepts** | **Hoja infinita 100% vectorial** (cero pixelación al hacer zoom), **guías/regla de precisión con imantación angular y lectura en vivo**, gestos 2/3 dedos Undo/Redo y exportación SVG/PNG limpia. | Orientado a dibujo técnico/arquitectura; carece de herramientas de estudio activo (*Tape*) y capa semántica para IA. |
| **#5** | **MyScript Notes (Nebo) / Notein** | **Nebo:** gestos directos sobre la tinta (*scratch-out* para borrar) y comprensión estructural de bloques/diagramas. **Notein** (Google I/O 2025): hoja infinita fluida en Android, auto-formas y IA sobre apuntes. | Ecosistemas cerrados (`.nebo`/propietario) que impiden auditar o reutilizar sus mecánicas en tus propios proyectos. |

### Peores Experiencias / Anti-Patrones con S-Pen (Qué Evitar Siempre)

| Nivel | Apps / Patrones | Errores Críticos de Ingeniería | Cómo `spen-notes-lab` los Evita |
| :---: | :--- | :--- | :--- |
| **Baja** | **OneNote Android** (lápiz), **Zoho Notebook**, **Google Keep**, **Evernote Sketch** | Alta latencia sin coalescencia (`getCoalescedEvents`), *palm rejection* roto (manchas de muñeca), tinta rasterizada que se pixela al acercar, sin curva 4096 EMR, menús lejanos que obligan a cruzar la pantalla y popups que caen debajo de la mano. | `OneEuroFilter2D` + `getCoalescedEvents` + `getPredictedEvents`, `PalmRejectionGuard`, hoja 100% vectorial, curva 4096 EMR calibrable y `HandOcclusionModel` con **0 px² de oclusión**. |

---

## 2. Ingeniería Inversa: Traducción a las 10 Mecánicas Ordenadas de `spen-notes-lab`

| Código | Carpeta Modular | Inspiración (Ing. Inversa) | Qué Hace y Cómo se Audita |
| :---: | :--- | :--- | :--- |
| **M01** | `mecanicas/01-spen-fisica/` | Samsung Notes + Eco Corazón | Curva S cúbica Bézier **4096 EMR** (`Samsung / Suave+ / Firme / Lineal`), elasticidad asimétrica *attack/release*, `PalmRejectionGuard` y `HandOcclusionModel` (`0 px²` en 8 esquinas). |
| **M02** | `mecanicas/02-hoja-infinita/` | Concepts + Notein | Coordenadas de mundo infinitas (`18%–800%` sin pixelación), culling espacial, 6 papeles (incl. ECG y Pizarra), `getPredictedEvents()`, gestos 2 dedos Undo / 3 dedos Redo. |
| **M03** | `mecanicas/03-motor-lapices/` | Samsung Notes + Concepts | 9 motores vectoriales: Grafito `2H/HB/6B` (textura 2×2 + inclinación `tilt`), Punta Fina `0.4`, Bolígrafo, Pluma Fuente, Caligrafía, Pincel Tinta y Destacador (`multiply`), con doble canal **Presión → Grosor + Densidad sin costuras**. |
| **M04** | `mecanicas/04-popup-rapido-spen/` | Notewise + `HandOcclusionModel` | Ventana emergente rápida junto a la punta del S-Pen (botón lateral, clic derecho, `Espacio` o botón pulgar opuesto) posicionada lejos de la mano diestra o zurda. |
| **M05** | `mecanicas/05-recorte-ia-export/` | Eco Corazón + MyScript/Notewise AI | Recorte libre → PNG HD **"Modo Lectura IA"** + grafo semántico automático (Bloques, roles por color, `★ DESTACADO`, `▢ ENMARCADO`, `BOCETO`, flechas `B2 ⟶ B3`) + portapapeles 1-toque + IndexedDB. |
| **M06** | `mecanicas/06-simulador-spen/` | Eco Corazón (evolucionado) | Simulador S-Pen vivo que escribe texto vectorial real, ejecuta pruebas de presión 4096, muestra silueta de mano diestra/zurda y telemetría EMR. |
| **M07** | `mecanicas/07-gestos-tinta-nebo/` | **Goodnotes 6 + MyScript Nebo + Notewise** | **Tachar para Borrar (*Scribble-to-Erase*)** sin cambiar de herramienta (detecta ≥3 reversiones rápidas sobre trazos existentes y borra solo lo tachado, funcionando a cualquier nivel de zoom) + **Auto-Forma Mejorada** (línea, caja, óvalo, triángulo). |
| **M08** | `mecanicas/08-cinta-estudio-y-laser/` | **Goodnotes 6 + Notewise** | **Cinta de Estudio (*Active Recall Tape*)**: cubre fórmulas/dosis/conceptos y se revela/oculta con 1 toque (más controles *Ocultar todas / Revelar todas*) + **Puntero Láser Efímero** (se desvanece en 1.4 s sin ensuciar el apunte). |
| **M09** | `mecanicas/09-regla-y-precision-concepts/` | **Concepts + Goodnotes** | **Regla de Precisión Rotable Imantada**: arrastrable sobre la hoja infinita, imán angular (`0°/15°/30°/45°/90°`), lectura de ángulo en vivo e **imantación automática del S-Pen al borde recto** (desviación perpendicular `< 0.5 px`). |
| **M10** | `mecanicas/10-auditoria-integral/` | Estándar de Auditoría Propio | **Auditor Integral 10/10**: ejecuta el S-Pen simulado sobre todas las mecánicas (`M01`–`M09`) y verifica métricas objetivas en tiempo real (`PASS`/`WARN`). |
