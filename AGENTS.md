# Trabajo por área

Cada tarea de agente parte de `app-mesa` en una rama y un worktree propios. La
persona que coordina asigna el área al abrir la tarea.

| Área | Carpeta de escritura |
| --- | --- |
| Interfaz de demostración | `interfaz/` |
| Aplicación del operador y el proyector | `aplicacion/`, salvo `aplicacion/carga-imagenes/` y `aplicacion/camara-mediapipe/` |
| Carga de imágenes del proyector | `aplicacion/carga-imagenes/` |
| Cámara real y MediaPipe | `aplicacion/camara-mediapipe/` |
| Pruebas automáticas, incluida la rotación | `pruebas/` |

Puedes leer y ejecutar código de las otras áreas para entender cómo se conectan.
Edita y prepara para commit solo los archivos de tu área. Para consultar cambios
ya guardados por otro agente, usa `git show <rama>:<ruta>` o `git diff
app-mesa...<rama> -- <ruta>` desde tu worktree. Para cambios que aún estén en
curso, pide al agente un resumen o un commit en su rama.

Si una tarea necesita un cambio en otra carpeta, comunica la ruta, el motivo y
el resultado esperado al agente de esa área. Los cambios de infraestructura,
documentación compartida e integración los hace quien coordina. Antes de enviar
tu rama, revisa `git diff --name-only app-mesa...HEAD`. Cada agente publica su
rama y la integración en `app-mesa` se hace por revisión.

El agente de carga de imágenes mantiene la galería del operador y el
procesamiento y almacenamiento de archivos. La integración con la mesa se
coordina con Aplicación y la prueba `pruebas/imagenes.mjs` con Pruebas.

El agente de Cámara y MediaPipe mantiene la apertura y el cierre de la webcam,
la detección de manos y los errores de cámara. Coordina con Aplicación los
cambios en el selector de cámara, la configuración compartida, la calibración
o el consumo de los puntos de la mano. Coordina las pruebas automatizadas con
Pruebas.

Si ejecutas la aplicación en paralelo con otro agente, elige un puerto local
libre con `python servidor.py <puerto>`. Configura `STARK_URL` con esa URL y
`CDP_PORT` con otro puerto libre antes de ejecutar `pruebas/correr.ps1`.
