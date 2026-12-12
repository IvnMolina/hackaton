// Ventana de la mesa: va en pantalla completa en el proyector.
// Aquí corre todo: cámara, detección, gestos, objetos y dibujo. Así la demo sigue
// funcionando aunque la ventana del operador se cierre o quede tapada.
//
// Teclas: F pantalla completa, C calibrar, M calibrar a mano, R reiniciar objetos,
//         D puntos en los dedos, Esc cancelar calibración.
// ?simulado: manos con el mouse, sin cámara (ver simulator.js).

import { CONFIG } from './config.js';
import { openChannel } from './channel.js';
import { createHandDetector, openCamera, closeCamera, runDetection, cameraErrorMessage } from '../camara-mediapipe/vision.js';
import { createMotion } from './motion.js';
import { createGesture } from './gesture.js';
import { createObjects } from './objects.js';
import { createScene } from './scene.js';
import { createOverlay } from './overlay.js';
import { createSimulator } from './simulator.js';
import { loadMauser } from './mauser.js';
import * as calib from './calibration.js';
import * as imagenes from '../carga-imagenes/imagenes.js';
import * as modelos from '../carga-imagenes/modelos.js';

const CAMERA_KEY = 'stark.camara';
const simulated = new URLSearchParams(location.search).has('simulado');

const els = {
  scene: document.getElementById('scene'),
  overlay: document.getElementById('overlay'),
  video: document.getElementById('camera'),
  start: document.getElementById('start'),
  startFull: document.getElementById('start-full'),
  startWindow: document.getElementById('start-window'),
  status: document.getElementById('start-status'),
};

const scene3d = createScene(els.scene);
const overlay = createOverlay(els.overlay);
const motion = createMotion();
const gesture = createGesture();
let viewport = { w: window.innerWidth, h: window.innerHeight };
const objects = createObjects(() => ({ w: 1, h: viewport.h / viewport.w }));

const app = {
  phase: 'idle', // idle | run | calibrating | manual
  calibration: simulated ? { H: calib.IDENTITY, mode: 'simulado' } : calib.loadCalibration(),
  marker: null,
  manualPoints: [],
  tracks: [],
  gestures: [],
  debug: false,
  flash: 0,
  notice: null, // { text, until }
  detector: null,
  camera: null,
  stopDetection: null,
  simulator: null,
  fps: 0,
  detectMs: 0,
  frameTimes: [],
  startError: null,
  frameSize: { width: 1, height: 1 },
  operatorSeen: 0,
  lastState: 0,
  lastThumb: 0,
  sendingThumb: false,
  plan: null, // imagen en el plano: { id, name, width, height }, o null para el plano de ejemplo
  model: null, // modelo 3D en la mesa: { id, name, triangles }, o null si no hay
};

// Cada ventana de la mesa tiene su propia identidad. Si por error hay dos abiertas,
// el operador habla solo con una y ambas avisan que hay otra.
const instance = crypto.randomUUID();
const rawChannel = openChannel(onMessage);
const channel = { send: (type, data = {}) => rawChannel.send(type, { ...data, instance }) };
let otherMesaSeen = -Infinity;
document.body.classList.toggle('is-sim', simulated);

// ---------- Arranque ----------

els.startFull.addEventListener('click', () => start(true));
els.startWindow.addEventListener('click', () => start(false));

async function start(fullscreen) {
  if (fullscreen) await document.documentElement.requestFullscreen().catch(() => {});
  els.startFull.disabled = true;
  els.startWindow.disabled = true;
  try {
    if (simulated) {
      app.simulator = createSimulator(els.overlay);
    } else {
      setStatus('Abriendo la cámara y cargando el modelo de manos…');
      const [detector] = await Promise.all([createHandDetector(), startCamera(localStorage.getItem(CAMERA_KEY))]);
      app.detector = detector;
      app.stopDetection = runDetection(els.video, detector.landmarker, onFrame);
    }
    app.phase = 'run';
    app.startError = null;
    els.start.hidden = true;
    log(simulated ? 'Mesa lista en modo simulado' : `Mesa lista: ${app.camera.label}, detección con ${app.detector.delegate}`);
  } catch (error) {
    console.error(error);
    // Los errores de la cámara son DOMException (NotAllowedError, NotFoundError…);
    // los demás vienen de cargar MediaPipe.
    app.startError = error instanceof DOMException ? cameraErrorMessage(error) : `No pude cargar el modelo de manos: ${error.message ?? error}`;
    setStatus(app.startError, true);
    els.startFull.disabled = false;
    els.startWindow.disabled = false;
  }
}

async function startCamera(deviceId) {
  closeCamera(app.camera);
  try {
    app.camera = await openCamera(els.video, deviceId || undefined);
  } catch (error) {
    // La cámara guardada ya no está (otra laptop, otro puerto USB): usa la predeterminada.
    if (deviceId && (error.name === 'OverconstrainedError' || error.name === 'NotFoundError')) {
      app.camera = await openCamera(els.video);
    } else {
      throw error;
    }
  }
  localStorage.setItem(CAMERA_KEY, app.camera.deviceId ?? '');
  return app.camera;
}

async function switchCamera(deviceId) {
  if (simulated || !app.detector) return;
  app.stopDetection?.();
  try {
    await startCamera(deviceId);
    log(`Cámara cambiada: ${app.camera.label}`);
  } catch (error) {
    notify(cameraErrorMessage(error));
  }
  app.stopDetection = runDetection(els.video, app.detector.landmarker, onFrame);
}

function setStatus(text, isError = false) {
  els.status.textContent = text;
  els.status.classList.toggle('is-error', isError);
}

// ---------- Cada cuadro de la cámara (o del simulador) ----------

function toTable(u, v) {
  const [x, y] = calib.applyHomography(app.calibration?.H ?? calib.IDENTITY, u, v);
  return [x, (y * viewport.h) / viewport.w];
}

function onFrame(frame) {
  measureFps(frame);
  app.tracks = motion.update(frame, toTable);
  app.gestures = gesture.update(app.tracks);
  if (app.phase === 'run') {
    for (const event of objects.update(app.gestures)) handleEvent(event);
  }
  broadcast(frame);
}

function measureFps(frame) {
  const times = app.frameTimes;
  if (times.length && frame.t < times[times.length - 1]) times.length = 0;
  times.push(frame.t);
  while (times.length > 1 && frame.t - times[0] > 1000) times.shift();
  app.fps = times.length > 1 ? ((times.length - 1) * 1000) / (frame.t - times[0]) : 0;
  app.detectMs = app.detectMs * 0.9 + (frame.detectMs ?? 0) * 0.1;
}

function handleEvent(e) {
  const hand = `Mano ${e.label}`;
  if (e.type === 'grab') {
    overlay.pulse(e.point, overlay.AMBER);
    log(e.both ? `${hand} también agarra ${e.object.name}: separa o junta las manos para cambiar el tamaño` : `${hand} agarra ${e.object.name}`);
  } else if (e.type === 'release') {
    overlay.pulse([e.object.x, e.object.y], overlay.HOLO);
    log(e.lost ? `${hand} se perdió y soltó ${e.object.name}` : `${hand} suelta ${e.object.name}`);
  } else if (e.type === 'pinch-empty') {
    overlay.pulse(e.point, overlay.HOLO);
    log(`${hand} pellizcó sin objeto debajo`);
  }
}

// ---------- Calibración ----------

async function calibrateAuto() {
  if (simulated) return notify('En modo simulado no hace falta calibrar.');
  if (app.phase !== 'run') return;
  if (!document.fullscreenElement) notify('Conviene calibrar en pantalla completa (F): si cambia el tamaño de la ventana hay que repetirla.');
  objects.releaseAll();
  app.phase = 'calibrating';
  sendCalibration('running', 'Buscando las marcas. No pongas las manos sobre la mesa.');
  try {
    const points = await calib.findMarkers(
      els.video,
      (i) => {
        app.marker = i;
      },
      (i, found) => sendCalibration('running', `Marca ${i + 1} de 4 encontrada`, found),
    );
    applyCalibration(calib.calibrationFromPoints(points, 'auto', [viewport.w, viewport.h]));
  } catch (error) {
    sendCalibration('error', error.message);
    notify(error.message);
    app.phase = 'run';
  }
  app.marker = null;
}

function calibrateManual() {
  if (simulated || app.phase !== 'run') return;
  objects.releaseAll();
  app.manualPoints = [];
  app.phase = 'manual';
  sendCalibration('manual', 'En la ventana del operador, haz clic en la marca 1 de la imagen de la cámara.', []);
}

function addManualPoint(u, v) {
  if (app.phase !== 'manual') return;
  app.manualPoints.push([u, v]);
  const n = app.manualPoints.length;
  if (n < 4) {
    sendCalibration('manual', `Ahora haz clic en la marca ${n + 1}.`, app.manualPoints);
    return;
  }
  try {
    applyCalibration(calib.calibrationFromPoints(app.manualPoints, 'manual', [viewport.w, viewport.h]));
  } catch (error) {
    sendCalibration('error', error.message);
    notify(error.message);
    app.phase = 'run';
  }
}

function applyCalibration(calibration) {
  app.calibration = calibration;
  calib.saveCalibration(calibration);
  app.phase = 'run';
  app.flash = performance.now() + 1200;
  motion.reset();
  gesture.reset();
  sendCalibration('done', 'Cámara calibrada con la mesa', calibration.cameraPoints);
  log(calibration.mode === 'espejo' ? 'Calibración sin proyector (espejo)' : 'Cámara calibrada con la mesa');
}

function cancelCalibration() {
  if (app.phase !== 'manual') return; // la automática termina sola en unos segundos
  app.phase = 'run';
  sendCalibration('error', 'Calibración cancelada');
}

function sendCalibration(status, message, points = null) {
  channel.send('calibration', { status, message, points });
}

// ---------- Imagen en el plano ----------
// El operador manda la imagen ya reducida (ver imagenes.js), la guarda en el navegador y
// anota cuál está en el plano. Así, si esta ventana se recarga, la vuelve a poner sola.

let planToken = 0; // si llegan dos imágenes seguidas, gana la última

async function showOnPlan(image, { quiet = false } = {}) {
  const token = ++planToken;
  if (!image) {
    scene3d.setPanelImage(null);
    objects.setPanelAspect(null);
    app.plan = null;
    if (!quiet) log('El plano muestra otra vez el plano de ejemplo');
    return;
  }
  try {
    const canvas = await imagenes.decodeImage(image.blob);
    if (token !== planToken) return;
    scene3d.setPanelImage(canvas);
    objects.setPanelAspect(canvas.width / canvas.height);
    app.plan = { id: image.id, name: image.name, width: canvas.width, height: canvas.height };
    if (!quiet) log(`El plano muestra «${image.name}»`);
  } catch (error) {
    console.error(error);
    if (token === planToken) notify(`No pude mostrar «${image.name}» en el plano`);
  }
}

// Al abrir, la que estaba en el plano. Si mientras tanto el operador ya mandó otra, se ignora.
(async () => {
  const id = imagenes.planId();
  if (!id) return;
  const token = planToken;
  const image = await imagenes.getImage(id).catch(() => null);
  if (token !== planToken) return;
  if (image) showOnPlan(image, { quiet: true });
  else imagenes.setPlanId(null); // la quitaron desde otra ventana
})();

// ---------- Mauser 98K ----------
// Objeto fijo de la mesa, como el cubo y el plano. Se lee del archivo al abrir la ventana
// (son ~5,000 triángulos: tarda menos que arrancar la cámara).

loadMauser()
  .then((data) => scene3d.setModel('mauser', data))
  .catch((error) => {
    console.error(error);
    notify(`No pude cargar el Mauser 98K: ${error.message ?? error}`);
  });

// ---------- Modelo 3D del operador ----------
// El operador manda el modelo ya procesado (ver carga-imagenes/modelos.js): la mesa solo
// lo pasa a la tarjeta gráfica, así que no se frena mientras sigue las manos. Si esta
// ventana se recarga, vuelve a poner el que estaba.

let modelToken = 0;

function showModel(model, { quiet = false } = {}) {
  modelToken++;
  if (!model) {
    const had = app.model;
    scene3d.setModel('modelo', null);
    objects.setModel(false);
    app.model = null;
    if (!quiet && had) log(`Se quitó el modelo «${had.name}» de la mesa`);
    return;
  }
  if (!(model.positions instanceof ArrayBuffer) || !(model.edges instanceof ArrayBuffer) || model.positions.byteLength % 36) {
    return notify(`No pude mostrar el modelo «${model.name}»`);
  }
  scene3d.setModel('modelo', { positions: model.positions, edges: model.edges });
  objects.setModel(true);
  app.model = { id: model.id, name: model.name, triangles: model.triangles };
  if (!quiet) log(`La mesa muestra el modelo «${model.name}» (${modelos.fmt(model.triangles)} triángulos)`);
}

(async () => {
  const id = modelos.modelId();
  if (!id) return;
  const token = modelToken;
  const model = await modelos.getModel(id).catch(() => null);
  if (token !== modelToken) return;
  if (model) showModel(model, { quiet: true });
  else modelos.setModelId(null); // lo quitaron desde otra ventana
})();

// ---------- Mensajes y teclas ----------

function onMessage(msg) {
  if (msg.type === 'hello') {
    app.operatorSeen = performance.now();
    return;
  }
  if (msg.type === 'state' && msg.instance !== instance) {
    otherMesaSeen = performance.now();
    return;
  }
  if (msg.type !== 'command') return;
  if (msg.to && msg.to !== instance) return; // la orden es para otra ventana de la mesa
  switch (msg.name) {
    case 'calibrate': return calibrateAuto();
    case 'calibrate-manual': return calibrateManual();
    case 'manual-point': return addManualPoint(msg.u, msg.v);
    case 'cancel': return cancelCalibration();
    case 'mirror': return applyCalibration({ H: calib.MIRROR, mode: 'espejo', viewport: [viewport.w, viewport.h], cameraPoints: null, at: Date.now() });
    case 'clear-calibration':
      calib.clearCalibration();
      app.calibration = null;
      return log('Calibración borrada');
    case 'reset':
      objects.reset();
      return log('Objetos en su lugar inicial');
    case 'camera': return switchCamera(msg.deviceId);
    case 'plan': return showOnPlan(msg.image ?? null);
    case 'model': return showModel(msg.model ?? null);
    case 'debug':
      app.debug = !app.debug;
      return;
  }
}

window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 'f') toggleFullscreen();
  else if (key === 'c') calibrateAuto();
  else if (key === 'm') calibrateManual();
  else if (key === 'r') onMessage({ type: 'command', name: 'reset' });
  else if (key === 'd') app.debug = !app.debug;
  else if (key === 'escape') cancelCalibration();
});

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

function log(text) {
  console.info(text);
  channel.send('event', { text, at: Date.now() });
}

function notify(text) {
  app.notice = { text, until: performance.now() + 5000 };
  log(text);
}

// ---------- Estado para el operador ----------

function calibrationStatus() {
  const c = app.calibration;
  if (!c) return { mode: null, mismatch: false };
  // Las marcas se ubican relativas a la ventana: si cambia de tamaño, la calibración ya no cuadra.
  const measured = c.mode === 'auto' || c.mode === 'manual';
  const mismatch = measured && Array.isArray(c.viewport) && (c.viewport[0] !== viewport.w || c.viewport[1] !== viewport.h);
  return { mode: c.mode, at: c.at ?? null, mismatch, viewport: c.viewport ?? null, points: c.cameraPoints ?? null };
}

function broadcast(frame) {
  app.frameSize = { width: frame.width, height: frame.height };
  const now = performance.now();
  if (now - app.lastState >= 33) sendState();
  // Imagen de la cámara para el operador, solo si hay un operador abierto.
  const operatorOpen = now - app.operatorSeen < 3000;
  if (!simulated && operatorOpen && !app.sendingThumb && now - app.lastThumb >= CONFIG.thumbnail.everyMs) {
    app.lastThumb = now;
    sendThumbnail();
  }
}

// Sin cuadros (antes de Empezar, con error o si la cámara se trabó) el estado se manda
// igual cada 300 ms, para que el operador sepa que la mesa está abierta y qué le pasa.
setInterval(() => {
  if (performance.now() - app.lastState > 300) sendState();
}, 300);

function sendState() {
  app.lastState = performance.now();
  const { width, height } = app.frameSize;
  const byId = new Map(app.gestures.map((g) => [g.id, g]));
  channel.send('state', {
    mode: simulated ? 'simulado' : 'camara',
    phase: app.phase,
    startError: app.startError,
    otherMesa: performance.now() - otherMesaSeen < 2000,
    fps: app.fps,
    detectMs: app.detectMs,
    delegate: app.detector?.delegate ?? null,
    camera: app.camera ? { label: app.camera.label, deviceId: app.camera.deviceId, width: app.camera.width, height: app.camera.height } : null,
    calibration: calibrationStatus(),
    viewport: [viewport.w, viewport.h],
    fullscreen: Boolean(document.fullscreenElement),
    pinch: CONFIG.pinch,
    plan: app.plan,
    model: app.model,
    hands: app.tracks.map((t) => {
      const g = byId.get(t.id);
      return {
        label: t.label,
        handedness: t.handedness,
        seen: t.seen,
        ratio: Number.isFinite(g?.ratio) ? g.ratio : null,
        pinching: Boolean(g?.pinching),
        holding: objects.holderOf(t.id)?.name ?? null,
        image: t.image.map(([x, y]) => [x / width, y / height]),
      };
    }),
    objects: objects.list.map((o) => ({
      name: o.name,
      holders: o.holders.map((id) => app.tracks.find((t) => t.id === id)?.label ?? '?'),
      scale: o.scale,
      angle: o.angle,
    })),
  });
}

const thumb = document.createElement('canvas');
async function sendThumbnail() {
  const video = els.video;
  if (video.readyState < 2) return;
  app.sendingThumb = true;
  thumb.width = CONFIG.thumbnail.width;
  thumb.height = Math.round((thumb.width * video.videoHeight) / video.videoWidth);
  thumb.getContext('2d').drawImage(video, 0, 0, thumb.width, thumb.height);
  const blob = await new Promise((resolve) => thumb.toBlob(resolve, 'image/jpeg', CONFIG.thumbnail.quality));
  if (blob) channel.send('frame', { blob, width: thumb.width, height: thumb.height });
  app.sendingThumb = false;
}

// ---------- Dibujo ----------

function resize() {
  viewport = { w: window.innerWidth, h: window.innerHeight };
  scene3d.resize(viewport.w, viewport.h);
  overlay.resize(viewport.w, viewport.h);
  document.body.classList.toggle('is-fullscreen', Boolean(document.fullscreenElement));
}
window.addEventListener('resize', resize);
document.addEventListener('fullscreenchange', resize);
resize();

function tableMessage(now) {
  if (now - otherMesaSeen < 2000) return 'Hay otra ventana de la mesa abierta: ciérrala';
  if (app.notice && now < app.notice.until) return app.notice.text;
  if (simulated || app.phase !== 'run') return '';
  const status = calibrationStatus();
  if (!status.mode) return 'Sin calibrar: presiona C o usa Calibrar en la laptop';
  if (status.mismatch) return 'La ventana cambió de tamaño desde la calibración: vuelve a calibrar';
  return '';
}

function loop(now) {
  // Se pide el siguiente cuadro antes de dibujar: si un cuadro falla, la mesa no se congela.
  requestAnimationFrame(loop);
  drawFrame(now);
}
requestAnimationFrame(loop);

function drawFrame(now) {
  if (app.simulator && app.phase !== 'idle') onFrame(app.simulator.frame(now));
  const holding = new Set(app.gestures.filter((g) => objects.holderOf(g.id)).map((g) => g.id));
  scene3d.render(objects.list, { hidden: app.phase === 'calibrating' || app.phase === 'manual' });
  overlay.draw(
    {
      phase: app.phase,
      marker: app.marker,
      gestures: app.phase === 'run' ? app.gestures : [],
      holding,
      tracks: app.tracks,
      debug: app.debug,
      message: tableMessage(now),
      flash: app.flash,
    },
    now,
  );
}

window.addEventListener('pagehide', () => channel.send('bye'));

// Para depurar desde la consola del navegador. __stark.step(t) avanza un cuadro a mano
// (útil si la pestaña está en segundo plano y el navegador pausa la animación).
window.__stark = { app, objects, CONFIG, step: (now = performance.now()) => drawFrame(now) };
