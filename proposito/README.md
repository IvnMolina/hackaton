# Para qué sirve STARK

STARK convierte una mesa en una pantalla que se maneja con las manos. Un proyector dibuja
los objetos sobre la mesa, una webcam ve las manos desde arriba y, con un pellizco,
cualquiera los agarra, los mueve, los gira y les cambia el tamaño.

Está pensada para **quienes programan, quienes modelan en 3D y quienes arman proyectos de
domótica**: gente que pasa del código al modelo y del modelo a la casa, y que quiere
revisar su trabajo sobre una mesa, con las manos y en grupo, en lugar de amontonarse
frente a una laptop.

![Una mano agarra un modelo 3D del Mauser 98K; arriba, el Mauser fijo de la mesa, el cubo y un plano técnico](../documentacion/imagenes/mesa-agarrar.png)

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
- Desde el operador se carga un modelo a la vez, y gira sobre la mesa con una inclinación
  fija.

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
  Así se agregó el Mauser fijo: `mauser.js` lee su archivo y lo acuesta de perfil.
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

## Cómo la construimos

STARK nació en la hackatón de diciembre de 2026. La hizo un equipo de 4 personas en menos
de dos días: del jueves 10 por la tarde a la entrega del sábado 12 a mediodía.

### Las decisiones de partida

- **Navegador y JavaScript, sin npm.** Así cualquiera del equipo puede correrla y
  cambiarla sin instalar nada. Las librerías están guardadas en `aplicacion/vendor/`:
  MediaPipe Tasks Vision 1.3.0 para las manos y Three.js 0.187.0 para el 3D. Se
  comprobó que coincidieran con las sumas sha512 que publica npm.
- **Funciona sin internet.** Por eso no usa fuentes externas: el texto va en Bahnschrift,
  que viene con Windows.
- **Todo corre en la ventana de la mesa.** La ventana del operador solo muestra el estado
  y manda órdenes. Si en la presentación tapan la laptop con diapositivas, la mesa sigue
  funcionando.
- **Un servidor propio, `servidor.py`.** El servidor normal de Python a veces entrega en
  Windows los `.js` como texto plano, y entonces el navegador no carga los módulos.
- **Un proyector de tiro ultracorto pegado a la orilla de la mesa** y la webcam en un
  tripié, mirando desde arriba.

### Qué pasa en cada cuadro

1. **Ver las manos.** MediaPipe Hand Landmarker encuentra 21 puntos por mano en la imagen
   de la webcam. Corre en la tarjeta gráfica y, si no puede, en el procesador.
2. **Llevarlas a la mesa.** La cámara y el proyector no ven la mesa igual. Una homografía
   (una matriz de 3×3) convierte cada punto de la cámara en su punto de la imagen
   proyectada. Para calcularla, la mesa pinta 4 marcas, una por una, y la cámara busca
   la zona que más subió de brillo. Si falla, se marcan a mano con 4 clics.
3. **Seguirlas.** Cada mano recibe un número fijo, «Mano 1» o «Mano 2», en lugar de
   derecha e izquierda, porque con la cámara arriba MediaPipe las confunde. Sus puntos se
   suavizan entre cuadros. Si MediaPipe pierde una mano menos de 250 ms, sigue siendo la
   misma y no suelta lo que agarraba.
4. **Decidir el gesto.** El pellizco se mide como la distancia entre pulgar e índice
   dividida entre el largo de la palma, así no depende de qué tan lejos esté la mano.
   Agarra por debajo de 0.25 y suelta por encima de 0.45: el hueco entre los dos evita
   que el objeto parpadee entre agarrado y suelto. El giro es el ángulo de la línea que
   va de la muñeca al nudillo del dedo medio, como una perilla.
5. **Mover los objetos.** Al agarrar se guarda dónde estaban el objeto y la mano. Después,
   el objeto es esa posición más lo que se movió la mano, así no salta aunque no lo
   pellizques justo en el centro. El objeto sigue al centro de la palma y no al punto
   del pellizco: al abrir los dedos ese punto se mueve y el objeto se deslizaba al
   soltarlo. Con dos manos el objeto se mueve y cambia de tamaño, pero no gira.
6. **Dibujar.** Three.js dibuja la mesa con una cámara ortográfica que mira desde arriba,
   sobre fondo negro, porque en un proyector el negro es luz apagada. Los objetos suman
   luz, como un holograma. En los modelos 3D, la superficie brilla más donde queda de
   canto a la vista, para que hasta una pieza curva se lea. Encima va una capa 2D con la
   retícula de cada mano: el aro sólido se cierra al juntar los dedos y agarra cuando
   toca el aro punteado.
7. **Avisar al operador.** La mesa le manda su estado unas 30 veces por segundo por
   `BroadcastChannel`, junto con una imagen pequeña de la cámara.

### Cómo nos organizamos

| Cuándo | Qué se hizo |
| --- | --- |
| Jueves 10, tarde | Concepto y primera versión que funciona con cámara y manos |
| Jueves 10, noche | Pruebas automáticas, notas para el equipo y lanzadores de doble clic |
| Viernes 11, madrugada | Maqueta interactiva (`interfaz/`) para explicar el concepto |
| Viernes 11, mañana | Pruebas del giro en los dos sentidos |
| Viernes 11, tarde | Reorganización por áreas: interfaz, aplicación, carga de imágenes, cámara y pruebas |
| Viernes 11, noche | Carga de modelos 3D STL y OBJ |
| Sábado 12, mañana | Integración de los modelos 3D, el Mauser 98K como objeto fijo de la mesa y documentación |

- **Por áreas.** Cada área escribe solo en su carpeta (ver [AGENTS.md](../AGENTS.md)):
  la interfaz de demostración, la aplicación de la mesa, la carga de imágenes y modelos,
  la cámara con MediaPipe, y las pruebas.
- **Una rama por tarea.** Cada tarea parte de `app-mesa` en su propia rama y su propio
  `git worktree`, y entra a `app-mesa` por un pull request revisado.
- **Con agentes de programación con IA (Claude).** Una persona coordina: asigna un área a
  cada tarea, revisa los cambios y los integra. Los commits hechos así lo indican con
  `Co-Authored-By`.

### Cómo la probamos

- **Modo simulado.** Unas manos falsas, manejadas con el mouse, entregan los mismos datos
  que la cámara. El resto del código no distingue si las manos son reales o simuladas.
- **Pruebas automáticas** (`pruebas/`). Manejan Edge o Chrome sin interfaz con el
  protocolo de depuración del navegador:
  - la calibración con una cámara girada, en espejo y con ruido;
  - agarrar, mover, girar, soltar y hacer zoom con dos manos;
  - el arranque con una cámara simulada: un canvas que «ve» la proyección;
  - la carga de imágenes;
  - la carga de modelos 3D, incluido que con 300,000 triángulos la mesa siga a más de
    30 cuadros por segundo.
- **Cuadro por cuadro.** `__stark.step(t)` avanza la mesa a mano, así el resultado de las
  pruebas no depende de la velocidad de la computadora.
- La cámara simulada no sustituye la prueba con una webcam real, con manos reales y con
  el proyector.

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
