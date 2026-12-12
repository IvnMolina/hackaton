# STARK

Proyecto para la hackatón: una interfaz proyectada sobre una mesa que se controla con las
manos. Un proyector pinta los objetos, una webcam ve las manos desde arriba, y la persona
agarra, mueve, gira y cambia de tamaño lo proyectado con un pellizco.

Todo corre en el navegador, sin instalar nada con npm y sin internet: las librerías y el
modelo de manos están en `aplicacion/vendor/`.

**¿Para qué sirve?** Lee [Para qué sirve STARK](proposito/README.md): está pensada para
quienes programan, modelan en 3D y arman proyectos de domótica.

**¿Primera vez?** Empieza por la [guía de uso](documentacion/README.md): explica paso a
paso cómo manipular los objetos en la ventana de la mesa y trae archivos de ejemplo para
probarlo (el modelo 3D de un Mauser 98K en OBJ y STL, y un plano en PNG).

## Estructura del proyecto

| Parte | Archivos | Cómo abrirla |
| --- | --- | --- |
| Aplicación de la mesa | `aplicacion/` | Abre `http://localhost:8000/aplicacion/operador.html` |
| Carga de imágenes del proyector | `aplicacion/carga-imagenes/` | Usa **Agregar imágenes** en el operador |
| Cámara real y MediaPipe | `aplicacion/camara-mediapipe/` | Abre la mesa en modo cámara desde el operador |
| Maqueta interactiva | `interfaz/` | Abre `http://localhost:8000/interfaz/` desde el repositorio |
| Pruebas automáticas | `pruebas/` | Ejecuta `pruebas\correr.ps1` con el servidor local activo |
| Para qué sirve y para quién es | `proposito/` | Lee [proposito/README.md](proposito/README.md) |
| Guía de uso y archivos de ejemplo | `documentacion/` | Lee [documentacion/README.md](documentacion/README.md) |

El trabajo en ramas separadas y los permisos de edición por carpeta están
descritos en [AGENTS.md](AGENTS.md).

La maqueta tiene su propio giro simulado. Para probar manualmente el giro de la
aplicación, abre el operador con `?simulado`, abre la mesa y mantén presionado el
mouse sobre el cubo mientras giras la rueda. La aplicación calcula el ángulo de la
mano en `aplicacion/src/gesture.js` y aplica el giro al objeto en `aplicacion/src/objects.js`.

Para verificar automáticamente el giro en ambos sentidos y que el cubo conserve
su orientación al soltarlo y volver a agarrarlo, ejecuta desde la raíz, con Node 22
o posterior y Chrome o Edge instalados:

```powershell
powershell -ExecutionPolicy Bypass -File pruebas\correr.ps1 -Prueba mesa-simulada
```

## Correrlo en tu computadora (equipo)

1. Descomprime `STARK.zip` donde quieras (o clona el repo en la rama `app-mesa`).
2. Arranca el servidor:
   - **Windows:** doble clic en `INICIAR-STARK.bat`. No hace falta instalar nada: si no
     tienes Python, usa un servidor de PowerShell que ya trae Windows.
   - **Mac:** la primera vez, clic derecho en `iniciar-stark.command` y luego **Abrir**
     (no está firmado). Necesita Python 3.
3. Se abre el navegador en la ventana del operador. Usa Chrome o Edge.
4. Para probar sin cámara ni proyector, presiona **Probar sin cámara** arriba a la derecha.
5. Para apagarlo, cierra la ventana negra del servidor.

Si dice que el puerto está ocupado, cierra otras ventanas de STARK y vuelve a intentar.

Para generar el `.zip` desde el repo: `powershell -ExecutionPolicy Bypass -File herramientas\empaquetar.ps1`
(queda en `dist\STARK.zip`, usa los archivos del último commit y excluye `interfaz/`).

## Cómo correrlo a mano

Necesitas Python 3 y Chrome o Edge.

```
python servidor.py
```

1. Abre `http://localhost:8000/aplicacion/operador.html` en la laptop. Usa siempre `localhost`:
   la calibración y el permiso de la cámara se guardan por dirección.
2. Presiona **Abrir la ventana de la mesa**, arrastra esa ventana a la pantalla del
   proyector y presiona **Empezar en pantalla completa**. La primera vez el navegador pide
   permiso para la cámara.
3. En el operador, elige la webcam USB si no es la que salió.
4. Quita las manos de la mesa y presiona **Calibrar**. La mesa pinta 4 marcas y la cámara
   las busca. Si falla, usa **Calibrar a mano**: haz clic en cada marca sobre la imagen de
   la cámara, en orden.
5. Pellizca sobre un objeto para agarrarlo. Separa los dedos para soltarlo.

La ventana del operador puede quedar tapada o cerrada: la mesa sigue funcionando sola.
No abras dos ventanas de la mesa; si pasa, las dos lo avisan.

### Sin cámara ni proyector

`http://localhost:8000/aplicacion/operador.html?simulado` abre todo con manos simuladas:

| Acción | Qué hace |
| --- | --- |
| Mover el mouse sobre la mesa | Mueve la mano 1 |
| Mantener presionado | Pellizca |
| Rueda | Gira la mano como perilla |
| Tecla S | Deja una segunda mano pellizcando donde está el puntero (otra vez S la quita) |

### Con la webcam de la laptop, sin proyector

Abre el operador normal y presiona **Sin proyector (espejo)**: la imagen de la cámara se
usa como espejo, sin calibrar.

### Teclas en la ventana de la mesa

F pantalla completa · C calibrar · M calibrar a mano · R regresar objetos · D puntos en los
dedos (si la calibración está bien, caen sobre tus dedos reales).

## Gestos

- **Agarrar:** juntar índice y pulgar sobre un objeto.
- **Soltar:** separar índice y pulgar; el objeto se queda donde está.
- **Mover:** con el objeto agarrado, se mueve sobre la mesa.
- **Girar:** con el objeto agarrado, girar la mano como perilla.
- **Cambiar de tamaño:** pellizcar el mismo objeto con las dos manos y separarlas o juntarlas.

Bajo cada mano se proyecta una retícula. El aro sólido se cierra al juntar los dedos y
agarra cuando toca el aro punteado.

## Cómo está hecho

Cada cuadro de la cámara pasa por estos módulos, en orden:

| Archivo | Qué hace | Entrega |
| --- | --- | --- |
| `aplicacion/camara-mediapipe/vision.js` | Abre la webcam y corre MediaPipe Hand Landmarker | 21 puntos por mano, de 0 a 1 en la imagen de la cámara |
| `aplicacion/src/simulator.js` | Reemplaza a Vision con manos manejadas por el mouse | Lo mismo que Vision |
| `aplicacion/src/calibration.js` | Homografía cámara → proyector a partir de 4 marcas | Una matriz de 3×3 guardada en el navegador |
| `aplicacion/src/motion.js` | Sigue cada mano entre cuadros y suaviza sus puntos | Manos con número fijo, en unidades de mesa |
| `aplicacion/src/gesture.js` | Decide si cada mano pellizca, dónde y con qué ángulo | Pellizco, punto, centro de la palma, ángulo |
| `aplicacion/src/objects.js` | Reglas para agarrar, mover, girar y escalar | Posición, giro y tamaño de cada objeto |
| `aplicacion/src/scene.js` | Dibuja los objetos con Three.js | Imagen para el proyector |
| `aplicacion/src/mauser.js` | Lee el modelo del Mauser 98K (`aplicacion/modelos/`) y lo acuesta de perfil | Triángulos y aristas para la escena |
| `aplicacion/src/overlay.js` | Retículas, pulsos, marcas de calibración y mensajes | Capa 2D encima de la escena |
| `aplicacion/src/mesa.js` | Une todo en la ventana del proyector | |
| `aplicacion/src/operador.js` | Ventana de la laptop: cámara con esqueleto, estado, botones | |
| `aplicacion/src/channel.js` | Mensajes entre las dos ventanas (BroadcastChannel) | |

Unidades de mesa: 1 = ancho de la imagen proyectada (≈ 1.40 m con el Epson EB-725W a 65").

Los umbrales del pellizco, el suavizado y el margen para agarrar están en
`aplicacion/src/config.js`. Son estimaciones: hay que medirlos con manos reales. El operador muestra
en vivo la separación de los dedos de cada mano con los dos umbrales marcados.

## Librerías incluidas en `aplicacion/vendor/`

| Librería | Versión | Licencia |
| --- | --- | --- |
| MediaPipe Tasks Vision | 1.3.0 | Apache-2.0 (ver `aplicacion/vendor/mediapipe/LICENSE` y `NOTICE`) |
| Modelo Hand Landmarker (float16, versión 1) | 1 | Apache-2.0 |
| Three.js | 0.187.0 | MIT (ver `aplicacion/vendor/three/LICENSE`) |

Se bajaron del registro de npm y de Google Storage, y se comprobó que las sumas sha512
coinciden con las que publica npm.
