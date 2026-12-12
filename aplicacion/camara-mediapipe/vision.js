// Vision: abre la webcam y detecta las manos con MediaPipe Hand Landmarker.
// Todo se carga desde vendor/, así que funciona sin internet.
//
// Cada cuadro entrega:
//   { t, width, height, detectMs, hands: [{ landmarks, handedness, score }] }
//   landmarks: 21 puntos { x, y, z } con x, y de 0 a 1 en la imagen de la cámara.
//   0 muñeca, 1-4 pulgar, 5-8 índice, 9-12 medio, 13-16 anular, 17-20 meñique.
//   handedness: 'Left' o 'Right' según MediaPipe (con la cámara arriba no es confiable).

import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { CONFIG } from '../src/config.js';

const VENDOR = new URL('../vendor/', import.meta.url).href;

// Carga el modelo. Intenta con la tarjeta gráfica y, si falla, usa el procesador.
export async function createHandDetector() {
  const fileset = await FilesetResolver.forVisionTasks(VENDOR + 'mediapipe/wasm');
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: VENDOR + 'models/hand_landmarker.task', delegate },
    runningMode: 'VIDEO',
    numHands: CONFIG.hands.max,
    minHandDetectionConfidence: CONFIG.hands.minDetection,
    minHandPresenceConfidence: CONFIG.hands.minPresence,
    minTrackingConfidence: CONFIG.hands.minTracking,
  });
  try {
    return { landmarker: await HandLandmarker.createFromOptions(fileset, options('GPU')), delegate: 'GPU' };
  } catch (error) {
    console.warn('MediaPipe no pudo usar la GPU, uso la CPU:', error);
    return { landmarker: await HandLandmarker.createFromOptions(fileset, options('CPU')), delegate: 'CPU' };
  }
}

export async function openCamera(video, deviceId) {
  const { width, height, fps } = CONFIG.camera;
  const constraints = {
    audio: false,
    video: {
      width: { ideal: width },
      height: { ideal: height },
      frameRate: { ideal: fps },
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
  };
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play();
  const track = stream.getVideoTracks()[0];
  const settings = track.getSettings();
  return {
    stream,
    label: track.label,
    deviceId: settings.deviceId,
    width: video.videoWidth,
    height: video.videoHeight,
    fps: settings.frameRate,
  };
}

export function closeCamera(camera) {
  camera?.stream.getTracks().forEach((track) => track.stop());
}

// Mensajes claros para los errores de cámara más comunes.
export function cameraErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return 'El navegador bloqueó la cámara. Permite el acceso en el candado de la barra de direcciones y recarga.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No encuentro esa cámara. Conecta la webcam USB y recarga, o elige otra en la ventana del operador.';
    case 'NotReadableError':
      return 'Otra aplicación está usando la cámara (Zoom, Teams, la app Cámara). Ciérrala y recarga.';
    default:
      return `No pude abrir la cámara: ${error?.message ?? error}`;
  }
}

// Detecta en cada cuadro nuevo del video. Devuelve una función para detenerse.
export function runDetection(video, landmarker, onFrame) {
  let stopped = false;
  let lastVideoTime = -1;
  const useVideoCallback = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

  function schedule() {
    if (stopped) return;
    if (useVideoCallback) video.requestVideoFrameCallback(tick);
    else requestAnimationFrame(tick);
  }

  function tick() {
    if (stopped) return;
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      const t = performance.now();
      const result = landmarker.detectForVideo(video, t);
      const detectMs = performance.now() - t;
      const handedness = result.handedness ?? result.handednesses ?? [];
      onFrame({
        t,
        width: video.videoWidth,
        height: video.videoHeight,
        detectMs,
        hands: result.landmarks.map((landmarks, i) => ({
          landmarks,
          handedness: handedness[i]?.[0]?.categoryName ?? '?',
          score: handedness[i]?.[0]?.score ?? 0,
        })),
      });
    }
    schedule();
  }

  schedule();
  return () => {
    stopped = true;
  };
}
