// Comunicación entre la ventana de la mesa (proyector) y la del operador (laptop).
// Las dos ventanas tienen que abrirse desde la misma dirección (http://localhost:8000).
//
// Mensajes de la mesa al operador:
//   state        estado completo, unas 30 veces por segundo
//   frame        imagen pequeña de la cámara (JPEG), unas 10 veces por segundo
//   event        texto de un evento ("Mano 1 agarra el cubo")
//   calibration  progreso de la calibración
//   bye          la mesa se cerró
// Mensajes del operador a la mesa:
//   hello        el operador sigue abierto (cada segundo)
//   command      una orden: { name: 'calibrate' | 'calibrate-manual' | 'manual-point'
//                | 'mirror' | 'clear-calibration' | 'reset' | 'camera' | 'debug' | 'cancel'
//                | 'plan' | 'model' }
//                'plan' lleva { image: { id, name, blob } } para mostrarla en el plano,
//                o { image: null } para volver al plano de ejemplo.
//                'model' lleva { model: { id, name, triangles, positions, edges } } para
//                poner el modelo 3D en la mesa, o { model: null } para quitarlo.

const NAME = 'stark';

export function openChannel(onMessage) {
  const channel = new BroadcastChannel(NAME);
  channel.onmessage = (event) => onMessage(event.data);
  return {
    send(type, data = {}) {
      channel.postMessage({ type, ...data });
    },
    close() {
      channel.close();
    },
  };
}
