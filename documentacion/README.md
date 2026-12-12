# Guía de uso de STARK

STARK proyecta objetos sobre una mesa y se manipulan con las manos. Un proyector los
dibuja, una webcam ve las manos desde arriba y, con un pellizco, los agarras, los mueves,
los giras y les cambias el tamaño.

Esta guía explica el uso de punta a punta e incluye archivos de ejemplo para probarlo.
No necesitas cámara ni proyector: todo se puede probar con el mouse. Para qué sirve y
para quién es está en [Para qué sirve STARK](../proposito/README.md).

## Archivos de ejemplo

| Archivo | Qué es | Dónde se carga |
| --- | --- | --- |
| [`mauser-98k.obj`](ejemplos/mauser-98k.obj) | Modelo 3D del rifle Mauser 98K: 5,381 triángulos, en metros, con el eje y hacia arriba | Operador → **Modelo 3D en la mesa** → **Agregar modelos 3D** |
| [`mauser-98k.stl`](ejemplos/mauser-98k.stl) | El mismo modelo en STL binario, en milímetros y con el eje z hacia arriba, como lo exporta un programa de CAD | Igual que el OBJ |
| [`plano-mauser-98k.png`](ejemplos/plano-mauser-98k.png) | Plano técnico del rifle (vista lateral y superior, cotas en mm), de 1600 × 1000 px | Operador → **Imágenes en el plano** → **Agregar imágenes** |

La mesa ya trae el Mauser como objeto fijo. Estos archivos sirven para probar cómo se
carga un modelo o una imagen propios.

Para bajar un archivo desde GitHub, ábrelo y presiona **Download raw file** (el ícono de
descarga, arriba a la derecha).

![Plano de ejemplo del Mauser 98K](ejemplos/plano-mauser-98k.png)

El plano tiene fondo negro a propósito: en un proyector, el negro es luz apagada, así que
sobre la mesa solo se ven las líneas.

## 1. Arrancar STARK

1. Baja el proyecto: en GitHub, elige la rama `app-mesa` y usa **Code → Download ZIP**.
   También puedes usar el `STARK.zip` que comparte el equipo.
2. Arranca el servidor:
   - **Windows:** doble clic en `INICIAR-STARK.bat`. No hace falta instalar nada.
   - **Mac:** la primera vez, clic derecho en `iniciar-stark.command` y luego **Abrir**.
     Necesita Python 3.
   - **A mano:** `python servidor.py` en la carpeta del proyecto.
3. Se abre la ventana del **operador** en `http://localhost:8000/aplicacion/operador.html`.
   Usa Chrome o Edge.
4. Sin cámara ni proyector, presiona **Probar sin cámara** (arriba a la derecha). Las manos
   se simulan con el mouse.
5. Presiona **Abrir la ventana de la mesa**. Si tienes proyector, arrastra esa ventana a
   la pantalla del proyector. Después presiona **Empezar en pantalla completa** o
   **Empezar en esta ventana**.

La mesa arranca con tres objetos: **el cubo**, **el plano**, que muestra un plano de
ejemplo hasta que le pongas una imagen, y **el Mauser 98K**, acostado de perfil al fondo
de la mesa.

## 2. Cargar los ejemplos en el operador

![Ventana del operador con el plano y el modelo de ejemplo cargados](imagenes/operador.png)

- **Imagen en el plano:** presiona **Agregar imágenes**, elige `plano-mauser-98k.png` y
  presiona **Proyectar**. El plano de la mesa muestra la imagen y toma su proporción.
  **Volver al plano de ejemplo** quita la imagen.
- **Modelo 3D:** presiona **Agregar modelos 3D**, elige `mauser-98k.obj` (o el `.stl`) y
  presiona **Proyectar**. El modelo que cargas aparece como un objeto más, abajo al centro
  de la mesa.
  **Quitar de la mesa** lo quita.
- También puedes arrastrar los archivos a la ventana del operador.
- Los archivos se guardan solo en ese navegador. Si recargas la mesa, vuelve a poner la
  imagen y el modelo que tenía.

![La mesa con el Mauser fijo, el cubo, el plano con la imagen de ejemplo y el Mauser cargado desde el operador](imagenes/mesa-ejemplos.png)

*Arriba, el Mauser fijo de la mesa. En medio, el cubo y el plano con la imagen de ejemplo.
Abajo al centro, el Mauser que se cargó desde el operador. Abajo a la izquierda, la
retícula de la mano.*

## 3. Manipular los objetos en la ventana de la mesa

Bajo cada mano se proyecta una **retícula**. El aro sólido se cierra al juntar los dedos
y agarra cuando toca el aro punteado. Un objeto suelto se ve **cian** y uno agarrado,
**ámbar**.

| Acción | Con las manos (cámara) | Sin cámara (modo simulado) |
| --- | --- | --- |
| **Agarrar** | Junta índice y pulgar sobre el objeto | Pon el puntero sobre el objeto y mantén presionado el botón |
| **Mover** | Con el objeto agarrado, mueve la mano sobre la mesa | Arrastra con el botón presionado |
| **Girar** | Con el objeto agarrado, gira la mano como si fuera una perilla | Con el botón presionado, mueve la rueda del mouse |
| **Cambiar de tamaño** | Pellizca el mismo objeto con las dos manos; sepáralas para agrandarlo y júntalas para achicarlo | Pon el puntero en un lado del objeto y presiona **S**: ahí queda una segunda mano pellizcando. Ve al otro lado, mantén presionado el botón y aléjate o acércate |
| **Soltar** | Separa índice y pulgar | Suelta el botón. Presiona **S** otra vez para quitar la segunda mano |

![Mano 1 agarra el Mauser, lo mueve y lo gira](imagenes/mesa-agarrar.png)

*Con una mano: el Mauser cargado desde el operador, agarrado (ámbar), movido y girado.*

![Dos manos agrandan el plano](imagenes/mesa-dos-manos.png)

*Con dos manos: el plano se agranda al separarlas.*

Reglas:

- El objeto se queda donde lo sueltas, con su giro y su tamaño.
- Con dos manos el objeto se mueve y cambia de tamaño, pero no gira. Así no gira sin
  querer al hacer zoom.
- El tamaño va de ×0.4 a ×3.
- Para regresar todo a su lugar, presiona **R** en la mesa o **Regresar objetos a su
  lugar** en el operador.

### Teclas en la ventana de la mesa

| Tecla | Qué hace |
| --- | --- |
| **F** | Pantalla completa |
| **C** | Calibrar |
| **M** | Calibrar a mano |
| **R** | Regresar los objetos a su lugar |
| **D** | Puntos en los dedos: si la calibración está bien, caen sobre tus dedos reales |
| **Esc** | Cancelar la calibración a mano |
| **S** | Solo en modo simulado: pone o quita la segunda mano |

## 4. Con cámara y proyector

1. En el operador, elige la webcam en **Cámara**.
2. Pon la ventana de la mesa en pantalla completa en el proyector.
3. Quita las manos de la mesa y presiona **Calibrar** (o **C**). La mesa pinta 4 marcas,
   una por una, y la cámara las busca.
4. Si falla, usa **Calibrar a mano** (o **M**) y haz clic en cada marca sobre la imagen de
   la cámara, en este orden: arriba a la izquierda, arriba a la derecha, abajo a la
   derecha y abajo a la izquierda.
5. Presiona **D** y revisa que los puntos caigan sobre tus dedos.

Si solo tienes la webcam, sin proyector, usa **Sin proyector (espejo)**.

Pellizca cerca de la mesa: la cámara ve desplazada una mano levantada. Si cambias el
tamaño de la ventana de la mesa, vuelve a calibrar.

## Tus propios archivos

- **Imágenes:** PNG, JPG, WebP, GIF (solo el primer cuadro) o SVG. Se reducen a 1600 px
  por lado. Los PDF hay que exportarlos antes a PNG o JPG. Un fondo negro se ve mejor,
  porque lo negro no se proyecta.
- **Modelos 3D:** STL u OBJ, de hasta 400,000 triángulos y 120 MB. Los archivos de
  SolidWorks, Fusion, Inventor o STEP hay que exportarlos a STL u OBJ. El modelo se
  ajusta a un tamaño fijo, porque el STL no guarda unidades. El OBJ se ve sin sus
  colores, como holograma.

## Si algo falla

- **«El puerto está ocupado»:** cierra otras ventanas de STARK y vuelve a intentar.
- **La mesa se congela:** la ventana de la mesa tiene que quedar visible. El navegador
  pausa las ventanas minimizadas o tapadas.
- **«Hay otra ventana de la mesa abierta»:** cierra las que sobran. Debe haber solo una.
- **Se pierde la calibración o el permiso de la cámara:** usa siempre
  `http://localhost:8000`, no `127.0.0.1`. Se guardan por dirección.
