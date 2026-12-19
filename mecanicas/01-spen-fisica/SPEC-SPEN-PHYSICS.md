# Dinámica, Física y Mecánica: Lápiz S-Pen ↔ Pantalla Táctil de Alta Gama

> Documento técnico de referencia reutilizable para **Eco Corazón**, **Simulador de Ventilación Mecánica**, **UCI / Medicina Intensiva** y futuros proyectos web interactivos en tablets Samsung Galaxy Tab.

---

## 1. Arquitectura de Hardware en Samsung Galaxy Tab (S-Pen)

Una tablet Samsung Galaxy Tab de gama media/alta (Tab S6 / S7 / S8 / S9 / S9 FE / S10) combina **dos capas digitalizadoras independientes** debajo del vidrio:

| Capa física | Tecnología | Qué detecta | Resolución / Alcance |
| :--- | :--- | :--- | :--- |
| **1. Digitalizador Capacitivo (Touch)** | Matriz proyectada capacitiva (P-CAP) | Dedos humanos y palma conductiva | Multi-touch simultáneo (`pointerType: "touch"`), área de contacto `width × height` |
| **2. Digitalizador Electromagnético (S-Pen)** | **Wacom EMR** (*Electro-Magnetic Resonance*) pasivo + BLE opcional (Air Actions) | Punta del S-Pen, presión, inclinación 3D y botón lateral | **4096 niveles de presión**, detección aérea (*Air View*) hasta **~10–14 mm** sobre el vidrio, tasa de muestreo **120–240 Hz** |

### Cómo funciona físicamente Wacom EMR
1. Debajo del panel AMOLED/LCD existe una malla de bobinas antena que alterna emisión y recepción de un campo electromagnético de baja potencia.
2. El S-Pen **no necesita batería para escribir**: su punta tiene una bobina resonante interna con un núcleo de ferrita montado sobre un micro-resorte capacitivo/inductivo.
3. **Presión (`pressure`):** al presionar la punta contra el vidrio, el desplazamiento micrométrico cambia la inductancia/capacitancia del circuito resonante → varía ligeramente la frecuencia de respuesta → el controlador Wacom cuantiza **4096 niveles** (`0.0` a `1.0`).
4. **Inclinación (`tiltX`, `tiltY`):** el campo inducido en la grilla de bobinas se vuelve asimétrico según la orientación del lápiz → triangulación en grados (`-90°..+90°` en ejes X e Y).
5. **Botón lateral (*Barrel Button*):** al presionarlo se conmuta un condensador adicional en el circuito resonante del lápiz → salto discreto de frecuencia que el firmware reporta como botón secundario (`buttons: 2` o `32` según navegador/Android).
6. **Air View (Hover sin contacto):** la bobina del lápiz resuena antes de tocar el vidrio (`pressure === 0`, `buttons === 0`), generando eventos `pointermove` aéreos.

---

## 2. Puente Firmware → Android → Navegador (`PointerEvent` W3C)

El navegador (Samsung Internet / Chrome Android) recibe los paquetes del controlador Wacom + táctil y los expone mediante la API estándar **`PointerEvent`**:

| Propiedad W3C | Rango real en S-Pen | Uso en nuestra capa |
| :--- | :--- | :--- |
| `e.pointerType` | `"pen"` / `"touch"` / `"mouse"` | Separación estricta de canal lápiz vs. dedo/palma |
| `e.pointerId` | Entero único por contacto | Seguimiento multi-contacto (ej. pulgar izquierdo en tecla + S-Pen en 3D) |
| `e.pressure` | `0.0` (hover) → `0.01..1.0` (contacto) | Mapeo con zona muerta + curva gamma a fuerza clínica (ej. `Compress`) |
| `e.tiltX`, `e.tiltY` | `-90..+90` grados | Detección de lado de la mano + control angular opcional (`Tilt/Rock`) |
| `e.width`, `e.height` | `1–4 px` (S-Pen) · `10–24 px` (dedo) · `28–90 px` (palma) | Heurística de rechazo de palma (*Palm Rejection*) |
| `e.buttons` / `e.button` | `1` (punta), `2` o `32` (botón lateral / borrador) | Activación de Pan o menú rápido sin soltar el lápiz |

---

## 3. Problemas Físicos Reales y Soluciones de Ingeniería

### 3.1 Oclusión física de la mano (Diestro vs. Zurdo)
- **Problema:** Un usuario **diestro** que sostiene un S-Pen cubre físicamente con su mano, dedos y muñeca un bloque aproximado de **170×150 px** en el cuadrante **abajo a la derecha (`+X, +Y`)** de la punta. Un usuario **zurdo** cubre el cuadrante **abajo a la izquierda (`-X, +Y`)**.
- **Fallo clásico de apps diseñadas para PC:** posicionar ventanas emergentes (`tooltip`, píldoras de valor, menús) en `(x + 16, y + 16)` → **quedan completamente tapadas debajo de la mano derecha**.
- **Solución (`HandOcclusionModel`):**
  - Modelar explícitamente el polígono/caja de oclusión de la mano según `handedness` (`"right"` | `"left"` | `"auto"` desde `tiltX`).
  - Toda ventana emergente consulta **`computeHandSafeAnchor(tip, boxSize, viewport)`**:
    - Diestro → **arriba a la izquierda** `(tip.x - w - margin, tip.y - h - margin)`.
    - Zurdo → **arriba a la derecha** `(tip.x + margin, tip.y - h - margin)`.
    - Si un borde de pantalla bloquea esa posición, hace *fallback* en orden estricto de menor oclusión (evitando siempre el cuadrante de la mano).

### 3.2 Rechazo de Palma (*Palm Rejection* a nivel Web)
- **Problema:** Android hace palm rejection parcial a nivel de sistema, pero cuando la palma se apoya **antes** que el S-Pen entre en rango EMR (o al despegar el lápiz por 100 ms), el navegador recibe `pointerType: "touch"` simultáneo con `pointerType: "pen"`, disparando falsos gestos de 2 dedos (Zoom/Pan) o robando el trazo.
- **Solución (`PalmRejectionGuard`):**
  1. **Prioridad absoluta al canal `pen`:** mientras exista un `pen` activo en contacto o dentro de una ventana de **280 ms** tras un *hover* aéreo (*Air View*), cualquier `touch` sobre el área de trabajo se rechaza.
  2. **Filtro por área de contacto:** cualquier `touch` con `max(width, height) >= 26 px` se clasifica inmediatamente como **palma** y se descarta en el canvas.
  3. **Excepción controlada para mano auxiliar:** los botones de teclado táctil declarados con `data-spen-aux-hand="true"` siguen aceptando toques intencionales del pulgar de la mano opuesta (mantener tecla + arrastrar con S-Pen).

### 3.3 Estabilización de trazo y *Lift-off Drift*
- **Problema:** Al despegar la punta del S-Pen del vidrio, el resorte interno retorna a `0` y el digitalizador suele emitir 1–2 muestras con un desplazamiento involuntario de `2–8 px` (*lift-off drift*), desajustando `1°–3°` justo al soltar un ángulo preciso.
- **Solución (`OneEuroFilter2D` + *Lift-off Guard*):**
  - Filtro **One-Euro** (suavizado fuerte a baja velocidad para micro-ajustes exactos, latencia casi nula en movimientos rápidos).
  - *Buffer* circular de las últimas muestras: si la presión cae bruscamente (`pressure < 0.06` tras haber estado `> 0.15`), se congelan los últimos `~35 ms` de micro-deriva al soltar.

### 3.4 Curva de Presión Clínica (`PressureCurveMapper`)
- Evita activaciones accidentales al apoyar suavemente el lápiz:
  - **Zona muerta (*deadzone*):** `p < 0.18` → salida `0%`.
  - **Curva gamma (`γ = 1.45`):** `out = ((p - deadzone) / (1 - deadzone)) ^ γ` → control suave en el primer tercio y respuesta firme al apretar fuerte (ideal para distinguir compresión venosa suave vs. firme).

### 3.5 Borde físico inferior en *Key-Scrub*
- Al arrastrar desde teclas pegadas al borde inferior de la tablet (como `T · Compress`), el marco físico limita el recorrido hacia abajo.
- **Solución:** permitir arrastre **hacia arriba** (alejándose del borde inferior) o usar **presión directa del S-Pen** para controlar `Compress` de `0%` a `100%` sin chocar jamás con el bisel.
