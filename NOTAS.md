# Notas para continuar

Última actualización: jueves 10 de diciembre de 2026, noche.
Entrega: **sábado 12 de diciembre de 2026, 12:00.**

Este archivo es para retomar el trabajo sin perder contexto: dónde quedamos, qué se
decidió y por qué, qué falta probar y qué sigue. Cómo correr la app está en el README.

## Dónde quedamos

- La rama de integración es **`app-mesa`** en GitHub. El repositorio es público y
  falta revisar en las bases si eso está permitido.
- Funciona de punta a punta con manos simuladas y con una cámara simulada (ver
  «Pruebas automáticas»).
- **No se ha probado con una webcam real, con manos reales ni con el proyector.** Es lo
  primero que hay que hacer.
- `interfaz/` contiene la maqueta animada con sus propios gestos simulados. La aplicación
  de la mesa se abre desde `aplicacion/operador.html` y sus pruebas están en `pruebas/`.

## Decisiones tomadas

### Por el equipo

- Concepto: interfaz al estilo Tony Stark **proyectada sobre una mesa**, vista desde
  arriba por una webcam que detecta las manos. Sin PLC ni usos industriales.
- JavaScript en el navegador, para los 4 del equipo. **Sin npm**: HTML y módulos, con las
  librerías guardadas en `aplicacion/vendor/`.
- Agarrar = pellizco (índice y pulgar). **Soltar = separar los dedos** más allá de un
  umbral, más abierto que el de agarre para que no parpadee.
- Girar: solo mientras el objeto está agarrado. Cambiar de tamaño: solo con las dos manos
  pellizcando el mismo objeto. Los objetos se mueven sobre el plano de la mesa.
- Criterio mínimo de éxito: **retícula proyectada bajo cada mano** + **esqueleto de la
  mano sobre la imagen de la cámara en la laptop** + agarrar y soltar.
- La aplicación implementa su rotación en `aplicacion/src/`. La maqueta tiene un
  giro simulado independiente.
- Entregables: demo en vivo, video grabado, código en el repo y presentación.

### Técnicas (las propuse yo; revisar si algo no convence)

- **Todo corre en la ventana de la mesa** (proyector). La ventana del operador solo muestra
  y manda órdenes. Así, si en el pitch tapan la laptop con diapositivas, la demo sigue.
- Las manos se llaman «Mano 1» y «Mano 2», no derecha e izquierda: con la cámara arriba,
  MediaPipe confunde cuál es cuál.
- Con dos manos el objeto se mueve y cambia de tamaño, **pero no gira**, para que no gire
  sin querer al hacer zoom.
- El objeto sigue al **centro de la palma**, no al punto del pellizco: al abrir los dedos
  ese punto se mueve y el objeto se deslizaba al soltarlo.
- La retícula y la decisión de qué objeto agarrar sí usan el punto del pellizco.
- Rotación de perilla: ángulo de la línea muñeca → nudillo del dedo medio, sobre la mesa.
- Si MediaPipe pierde una mano menos de 250 ms, sigue siendo la misma y sigue agarrando.
- Calibración: la mesa pinta 4 marcas, una a la vez, y en la cámara se busca la zona que más
  subió de brillo. Con esos 4 puntos se calcula una homografía. Si falla, calibración a mano
  con 4 clics. Hay que calibrar en pantalla completa: si la ventana cambia de tamaño, se repite.
- Sin Google Fonts (tiene que funcionar sin internet): se usa Bahnschrift, que viene con Windows.
- `servidor.py` en lugar de `python -m http.server`: en Windows el servidor normal a veces
  entrega los `.js` como texto plano y el navegador no carga los módulos.

## El montaje (datos para decidir)

- **Proyector Epson EB-725W:** láser de tiro ultracorto, 4000 lúmenes, WXGA (1280 × 800),
  imagen de 65" a 120". La imagen mínima mide unos **1.40 × 0.88 m**, así que se necesita
  una mesa de al menos 1.5 × 1 m; el lugar sí tiene una. **No se ha verificado en el manual
  si admite apuntar hacia abajo.**
- Un proyector de tiro ultracorto va **pegado a la orilla de la mesa**, no en un tripié alto.
  El tripié alto es para la webcam: con una de ~70° de campo de visión, como a 1 m sobre el
  centro. Depende del modelo, que todavía no sabemos.
- **Sombras:** la luz llega muy inclinada, así que una mano levantada proyecta una sombra que
  se alarga alejándose del proyector. Recomendación: poner el proyector **del lado opuesto a
  la persona**, para que la sombra caiga bajo su propio brazo. La imagen queda de cabeza y se
  voltea desde el menú del proyector. Pendiente probarlo con una mano a 10 cm de la mesa.
- **Paralaje:** la cámara ve desplazada una mano levantada. Error ≈ d·h / (H − h), donde d es
  la distancia al centro, h la altura de la mano y H la altura de la cámara. Ejemplo: mano a
  15 cm, a 60 cm del centro, cámara a 1 m: unos 10 cm. Se compensa así:
  - pellizcar cerca de la mesa;
  - la retícula, que muestra dónde cree el sistema que está la mano;
  - un margen extra para agarrar (`grabMargin`).
- **Luz:** 4000 lúmenes en 1.23 m² ≈ 3200 lux con blanco total, contra 300 a 500 lux de una
  oficina. El proyector aguanta luz tenue. **No apaguen todo:** en la oscuridad la webcam
  sube la exposición y la detección empeora. Si se puede, fijar la exposición de la webcam.

## Pendientes del equipo

- [ ] Modelo de la webcam USB (de su campo de visión depende la altura del tripié).
- [ ] Qué laptop corre la demo (y si tiene salida de video y puerto USB libres).
- [ ] Bases: ¿se permite código escrito con IA? ¿Se exige repo público?
- [ ] Prueba del proyector en la orilla de la mesa: medir la imagen y ver las sombras.
- [ ] De qué lado va el proyector.

## Próximos pasos, en orden

1. **Webcam USB y manos reales** (sin proyector, con «Sin proyector (espejo)»):
   - junta y separa los dedos y mira la barra de cada mano en el operador;
   - ajusta `pinch.grab` y `pinch.release` en `aplicacion/src/config.js` con lo que veas;
   - revisa si tiembla (sube o baja `smoothing`).
2. **En la laptop de la demo:** mira «Detección» y «Por cuadro» en el operador. Con menos de
   ~20 cuadros por segundo, hay que bajar la resolución de la cámara (`camera` en
   `config.js`) o mover la detección a un Web Worker.
3. **Montaje completo:**
   - proyector en la orilla y webcam en el tripié;
   - pantalla completa y calibrar;
   - con la tecla D, revisar que los puntos caigan sobre los dedos reales;
   - medir el paralaje en las orillas y ajustar `grabMargin`.
4. Grabar el video de respaldo en cuanto la demo funcione, por si algo falla el sábado.

Ideas para después, **sin hacer y sin verificar**:
- Fijar la exposición desde el navegador con `applyConstraints` y `exposureMode`; depende
  de la webcam.
- Corregir el paralaje estimando la altura de la mano por el tamaño aparente de la palma.
- Filtro One Euro si el suavizado actual tiembla o se retrasa.
- Más objetos o un menú que aparezca con la palma abierta.

## Riesgos conocidos

- La ventana de la mesa tiene que quedar **visible**: el navegador pausa la animación y la
  cámara en ventanas minimizadas o tapadas. Si se tapa la del operador, solo se congela su
  vista.
- No abrir dos ventanas de la mesa. Si pasa, las dos lo avisan y el operador habla solo con una.
- La detección corre en el hilo principal: en una laptop lenta puede frenar el dibujo.
- El permiso de la cámara y la calibración se guardan por dirección: siempre
  `http://localhost:8000`, nunca `127.0.0.1`.
- En Mac el servidor se corre con `python3 servidor.py`. No se ha probado en Mac.

## Para quien programe

- Recorrido de un cuadro: `aplicacion/camara-mediapipe/vision.js` (o `simulator.js`) → `motion.js` → `gesture.js` →
  `objects.js` → `scene.js` y `overlay.js`. Lo une `mesa.js`. Cada archivo explica arriba qué
  recibe y qué entrega.
- Unidades de mesa: 1 = ancho de la imagen proyectada; y crece hacia la persona.
- Todos los números ajustables están en `aplicacion/src/config.js`.
- En la consola de la ventana de la mesa, `window.__stark` da acceso al estado.
  `__stark.step(t)` avanza un cuadro a mano: sirve cuando la pestaña está en segundo plano
  y el navegador pausa la animación.

## Pruebas automáticas

Con `python servidor.py` corriendo, desde la carpeta del repo:

```
powershell -ExecutionPolicy Bypass -File pruebas\correr.ps1
```

Abre Edge sin interfaz y corre las pruebas; las capturas quedan en `pruebas\capturas`:

| Prueba | Qué comprueba |
| --- | --- |
| `calibracion` | Las cuentas de la calibración con una cámara girada, en espejo y con ruido |
| `mesa-simulada` | Agarrar, mover, girar, soltar, zoom con dos manos, que el operador reciba el estado y que MediaPipe cargue |
| `camara-simulada` | Arranque con cámara, calibración automática y a mano desde el operador, y el aviso de dos mesas |
| `imagenes` | Cargar imágenes desde el operador, proyectarlas en la mesa y conservarlas al recargar |

La «cámara» de las pruebas es un canvas que ve la proyección. No sustituye la prueba con la
webcam real.
