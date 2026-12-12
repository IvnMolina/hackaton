# Para qué sirve STARK

STARK convierte una mesa en una pantalla que se maneja con las manos. Un proyector dibuja
los objetos sobre la mesa, una webcam ve las manos desde arriba y, con un pellizco,
cualquiera los agarra, los mueve, los gira y les cambia el tamaño.

Está pensada para **quienes programan, quienes modelan en 3D y quienes arman proyectos de
domótica**: gente que pasa del código al modelo y del modelo a la casa, y que quiere
revisar su trabajo sobre una mesa, con las manos y en grupo, en lugar de amontonarse
frente a una laptop.

![Una mano agarra el modelo de un Mauser 98K junto al cubo y un plano técnico](../documentacion/imagenes/mesa-agarrar.png)

## El problema

- **Revisar un modelo o un plano en una laptop es trabajo de una sola persona.** Una
  persona maneja el mouse y las demás miran por encima de su hombro. Para señalar algo,
  hay que pedir que lo muevan.
- **Un proyecto de domótica vive en tres lugares a la vez:** el plano de la casa, las
  piezas que se imprimen (cajas, soportes, tapas) y el código de los dispositivos. Cada
  uno se abre en un programa distinto y casi nunca se ven juntos.
- **Las interfaces de gestos suelen pedir hardware caro o kits cerrados** que no se
  pueden abrir ni modificar.

## La idea

Una mesa como superficie de trabajo compartida. Todos ven lo mismo al mismo tiempo, y
cualquiera puede estirar la mano y mover las cosas.

Usa hardware común: un proyector, una webcam USB y una laptop con Chrome o Edge. No se
instala nada y no necesita internet. Tus archivos no salen de tu computadora: se guardan
solo en el navegador de la laptop.

## Para quién es

### Quienes modelan en 3D (CAD e impresión 3D)

**Hoy puedes:**

- Llevar a la mesa un **STL u OBJ** exportado de SolidWorks, Fusion, Inventor, Blender o
  cualquier programa de CAD, de hasta 400,000 triángulos.
- Verlo como **holograma**: se dibujan las aristas de los cantos y un brillo de contorno,
  para que hasta una pieza curva (un eje, una esfera) se lea desde arriba.
- **Agarrarlo, moverlo, girarlo y agrandarlo** con las manos, en grupo, sin mouse.
- Proyectar el **plano con cotas** (PNG, JPG, SVG) en la misma mesa y comparar plano y
  pieza lado a lado.

**Ten en cuenta:**

- Los formatos nativos (SolidWorks, Fusion, STEP…) hay que exportarlos antes a STL u OBJ.
- El modelo se ve sin colores ni materiales, como holograma.
- No está a escala: el STL no guarda unidades, así que el modelo aparece con un tamaño
  fijo que luego ajustas con las dos manos.
- Hay un modelo cargado a la vez, y gira sobre la mesa con una inclinación fija.

### Quienes hacen proyectos de domótica

Un proyecto de domótica junta tres cosas: la casa, los dispositivos y el código. STARK
pone las dos primeras sobre la misma mesa.

**Hoy puedes:**

- Proyectar la **planta de la casa** o de un cuarto como imagen, agrandarla con las dos
  manos y discutir sobre ella dónde van los sensores, los apagadores o las cámaras.
- Cargar el modelo de la **caja que vas a imprimir** para tu ESP32, Raspberry Pi o
  sensor, y moverlo encima de la planta para hablar de dónde va y cómo se monta.
- **Revisar en equipo** antes de imprimir una pieza o de perforar una pared.

Recuerda que el modelo no está a escala con la planta: sirve para ubicar y discutir, no
para medir.

### Quienes programan

STARK es una base abierta para crear interfaces de gestos sobre cualquier superficie.

- **JavaScript en el navegador**, con módulos y sin npm ni compilación. Abres un
  archivo, lo cambias y recargas la página.
- **Un recorrido claro por cuadro:** cámara → seguimiento de las manos → gestos →
  objetos → dibujo. Cada archivo explica al inicio qué recibe y qué entrega.

  | Archivo | Qué hace |
  | --- | --- |
  | `aplicacion/camara-mediapipe/vision.js` | Abre la webcam y detecta 21 puntos por mano con MediaPipe |
  | `aplicacion/src/calibration.js` | Lleva los puntos de la cámara a la mesa con una homografía calibrada |
  | `aplicacion/src/motion.js` | Sigue cada mano entre cuadros y la suaviza |
  | `aplicacion/src/gesture.js` | Decide si hay pellizco, dónde y con qué ángulo |
  | `aplicacion/src/objects.js` | Reglas para agarrar, mover, girar y escalar |
  | `aplicacion/src/scene.js` | Dibuja los objetos con Three.js |

- **Todos los números ajustables en un solo archivo:** `aplicacion/src/config.js`
  (umbrales del pellizco, suavizado, margen para agarrar).
- **Modo simulado:** desarrollas con el mouse, sin cámara ni proyector.
- **Depuración desde la consola:** `window.__stark` da acceso al estado y
  `__stark.step(t)` avanza un cuadro a mano.
- **Pruebas automáticas** que manejan Edge o Chrome sin interfaz (`pruebas/`).

**Cómo se extiende:**

- **Un objeto nuevo:** agrégalo a la lista inicial de `objects.js` y dibújalo en `scene.js`.
- **Un gesto nuevo:** créalo en `gesture.js` con los 21 puntos que ya llegan suavizados.
- **Otra ventana o programa que escuche:** la mesa publica su estado por
  `BroadcastChannel` (ver `channel.js`). Así funciona la ventana del operador.

## Un ejemplo de punta a punta

Un equipo planea los sensores de movimiento de un departamento:

1. Exportan la planta del departamento a PNG y la caja del sensor a STL.
2. En la ventana del operador usan **Agregar imágenes** y **Agregar modelos 3D**, y
   presionan **Proyectar** en cada uno.
3. Sobre la mesa, alguien agarra la planta con las dos manos y la agranda.
4. Otra persona agarra la caja del sensor, la lleva al pasillo de la planta y la gira
   para orientarla hacia la puerta.
5. Discuten, la mueven a otra pared y, cuando se ponen de acuerdo, cargan la siguiente
   pieza desde el operador.

Para probarlo sin preparar nada, usa los
[archivos de ejemplo](../documentacion/README.md#archivos-de-ejemplo): el modelo de un
Mauser 98K en OBJ y STL, y su plano técnico en PNG. La
[guía de uso](../documentacion/README.md) explica cada paso y cada gesto.

## Hacia dónde puede crecer

Estas son ideas **que todavía no están hechas**:

- Conectar la mesa con Home Assistant o MQTT, para que un gesto sobre un objeto prenda
  una luz o muestre el estado de un sensor.
- Cargar varios modelos a la vez y, cuando el archivo traiga unidades, mostrarlos a escala
  sobre la planta.
- Un menú que aparezca al abrir la palma.
- Girar los modelos en los tres ejes.

## Lo que necesitas

| Para | Qué |
| --- | --- |
| Probarlo | Solo una laptop con Chrome o Edge, en modo simulado |
| Usarlo con webcam, sin proyector | La webcam de la laptop o una USB, en el modo **Sin proyector (espejo)** |
| El montaje completo | Un proyector sobre la orilla de la mesa (el prototipo usa un Epson EB-725W de tiro ultracorto, con una imagen de unos 1.40 × 0.88 m), una webcam USB en un tripié sobre la mesa y una mesa de al menos 1.5 × 1 m |

## Estado

STARK es un prototipo de hackatón, de diciembre de 2026. Las pruebas automáticas cubren
el flujo completo con manos y cámara simuladas. El estado de las pruebas con hardware
real y los siguientes pasos están en [NOTAS.md](../NOTAS.md).
