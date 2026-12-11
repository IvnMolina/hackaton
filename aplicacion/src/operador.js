// Ventana del operador: va en la pantalla de la laptop.
// Muestra lo que ve la cámara con el esqueleto de cada mano, el estado de la mesa,
// y manda órdenes (calibrar, cambiar de cámara, reiniciar, qué imagen va en el plano).
// No detecta nada por su cuenta: todo viene de la ventana de la mesa.

import { openChannel } from './channel.js';
import * as imagenes from './imagenes.js';

const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const HOLO = '159,227,247';
const AMBER = '255,181,71';

const $ = (id) => document.getElementById(id);
const els = {
  link: $('link-status'),
  openMesa: $('open-mesa'),
  canvas: $('cam-view'),
  hint: $('cam-hint'),
  cameraSelect: $('camera-select'),
  fps: $('stat-fps'),
  ms: $('stat-ms'),
  delegate: $('stat-delegate'),
  res: $('stat-res'),
  calibStatus: $('calib-status'),
  hands: $('hands'),
  pinchLegend: $('pinch-legend'),
  objects: $('objects'),
  events: $('events'),
  debug: $('btn-debug'),
};

const simulated = new URLSearchParams(location.search).has('simulado');

// Enlace para cambiar entre la cámara y las manos simuladas. Al cambiar hay que volver
// a abrir la ventana de la mesa, porque cada modo arranca distinto.
const modeLink = $('mode-link');
modeLink.href = simulated ? 'operador.html' : 'operador.html?simulado';
modeLink.textContent = simulated ? 'Usar la cámara' : 'Probar sin cámara';
let state = null;
let lastState = 0;
let picture = null; // última imagen de la cámara (ImageBitmap)
let calibration = { status: null, message: '', points: null };
let debugOn = false;

// Ventanas de la mesa vistas hace poco (debería haber una sola) y la elegida.
const mesas = new Map(); // instance → hora del último estado
let current = null;

const channel = openChannel(onMessage);
const send = (name, data = {}) => channel.send('command', { name, to: current, ...data });

// Aviso periódico para que la mesa sepa que hay operador y mande la imagen.
channel.send('hello');
setInterval(() => {
  channel.send('hello');
  renderLink();
}, 1000);

function onMessage(msg) {
  if (msg.type === 'state') {
    mesas.set(msg.instance, { phase: msg.phase, at: performance.now() });
    pickMesa();
  }
  // Solo se escucha a la mesa elegida.
  if (msg.instance && msg.instance !== current) return;
  switch (msg.type) {
    case 'state':
      state = msg;
      lastState = performance.now();
      renderPanel();
      renderLink();
      break;
    case 'frame':
      createImageBitmap(msg.blob).then((bitmap) => {
        picture?.close();
        picture = bitmap;
      });
      break;
    case 'event':
      addEvent(msg.text, msg.at);
      break;
    case 'calibration':
      calibration = { status: msg.status, message: msg.message, points: msg.points };
      renderCalibration();
      renderLink();
      break;
    case 'bye':
      mesas.delete(msg.instance);
      current = null;
      state = null;
      lastState = 0;
      renderLink();
      break;
  }
}

// Se queda con la mesa elegida mientras siga funcionando; si no, prefiere una que ya
// haya empezado y, entre ellas, la más reciente.
function pickMesa() {
  const now = performance.now();
  for (const [id, m] of mesas) if (now - m.at > 2000) mesas.delete(id);
  const chosen = mesas.get(current);
  if (chosen && chosen.phase !== 'idle') return;
  const list = [...mesas.entries()].sort((a, b) => b[1].at - a[1].at);
  const running = list.filter(([, m]) => m.phase !== 'idle');
  const pick = (running.length ? running : list)[0]?.[0] ?? null;
  if (pick !== current) {
    current = pick;
    picture?.close();
    picture = null;
  }
}

// ---------- Botones ----------

els.openMesa.addEventListener('click', () => {
  window.open(`index.html${simulated ? '?simulado' : ''}`, 'stark-mesa', 'popup=yes,width=1280,height=800');
});
$('btn-calibrate').addEventListener('click', () => send('calibrate'));
$('btn-manual').addEventListener('click', () => send('calibrate-manual'));
$('btn-mirror').addEventListener('click', () => send('mirror'));
$('btn-reset').addEventListener('click', () => send('reset'));
els.debug.addEventListener('click', () => {
  debugOn = !debugOn;
  els.debug.setAttribute('aria-pressed', String(debugOn));
  send('debug');
});
els.cameraSelect.addEventListener('change', () => send('camera', { deviceId: els.cameraSelect.value }));

// Calibración a mano: clic sobre la imagen de la cámara en cada marca, en orden.
els.canvas.addEventListener('click', (e) => {
  if (state?.phase !== 'manual') return;
  const box = imageBox();
  const rect = els.canvas.getBoundingClientRect();
  const u = (e.clientX - rect.left - box.x) / box.w;
  const v = (e.clientY - rect.top - box.y) / box.h;
  if (u < 0 || u > 1 || v < 0 || v > 1) return;
  send('manual-point', { u, v });
});

// ---------- Lista de cámaras ----------

async function refreshCameras() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const current = state?.camera?.deviceId ?? '';
  els.cameraSelect.replaceChildren(
    ...devices.map((d, i) => {
      const option = document.createElement('option');
      option.value = d.deviceId;
      option.textContent = d.label || `Cámara ${i + 1} (abre la mesa y permite la cámara para ver el nombre)`;
      option.selected = d.deviceId === current;
      return option;
    }),
  );
  if (!devices.length) els.cameraSelect.replaceChildren(new Option('No hay cámaras conectadas', ''));
}
navigator.mediaDevices?.addEventListener('devicechange', refreshCameras);
let knownCamera = null;

// ---------- Panel ----------

function renderPanel() {
  if (!state) return;
  if (state.camera?.deviceId !== knownCamera) {
    knownCamera = state.camera?.deviceId ?? null;
    refreshCameras();
  }
  const sim = state.mode === 'simulado';
  els.cameraSelect.disabled = sim;
  for (const id of ['btn-calibrate', 'btn-manual', 'btn-mirror']) $(id).disabled = sim;
  els.fps.textContent = state.fps ? `${state.fps.toFixed(0)} cuadros/s` : '—';
  els.ms.textContent = state.mode === 'simulado' ? 'simulado' : `${state.detectMs.toFixed(1)} ms`;
  els.delegate.textContent = state.delegate ?? (state.mode === 'simulado' ? 'simulado' : '—');
  els.res.textContent = state.camera ? `${state.camera.width} × ${state.camera.height}` : '—';

  els.pinchLegend.textContent = `Agarra por debajo de ${state.pinch.grab} y suelta por encima de ${state.pinch.release}. Junta y separa los dedos frente a la cámara para ver si esos números te funcionan.`;

  els.hands.replaceChildren(
    ...(state.hands.length
      ? state.hands.map(handItem)
      : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Ninguna mano a la vista' })]),
  );

  els.objects.replaceChildren(
    ...state.objects.map((o) => {
      const li = document.createElement('li');
      const who = o.holders.length ? `lo sostiene${o.holders.length > 1 ? 'n' : ''} ${o.holders.map((l) => `mano ${l}`).join(' y ')}` : 'libre';
      const degrees = Math.round((o.angle * 180) / Math.PI);
      li.innerHTML = `<strong></strong><span></span>`;
      li.querySelector('strong').textContent = capitalize(o.name);
      li.querySelector('span').textContent = `${who}, tamaño ×${o.scale.toFixed(2)}, giro ${degrees}°`;
      li.classList.toggle('is-held', o.holders.length > 0);
      return li;
    }),
  );
  renderCalibration();
  renderImages();
}

function handItem(hand) {
  const li = document.createElement('li');
  li.className = 'hand';
  li.classList.toggle('is-pinching', hand.pinching);
  li.classList.toggle('is-lost', !hand.seen);
  const side = hand.handedness === 'Right' ? 'derecha' : hand.handedness === 'Left' ? 'izquierda' : '¿?';
  const status = !hand.seen ? 'perdida un momento' : hand.holding ? `sostiene ${hand.holding}` : hand.pinching ? 'pellizcando' : 'abierta';
  const ratio = hand.ratio ?? 0;
  const max = 1.2;
  const pct = (v) => `${Math.min(100, (v / max) * 100)}%`;
  li.innerHTML = `
    <div class="hand-head"><strong></strong><span class="hand-status"></span></div>
    <div class="ratio" role="img">
      <div class="ratio-fill"></div>
      <div class="ratio-mark is-grab"></div>
      <div class="ratio-mark is-release"></div>
    </div>
    <p class="hand-meta"></p>`;
  li.querySelector('strong').textContent = `Mano ${hand.label}`;
  li.querySelector('.hand-status').textContent = status;
  li.querySelector('.ratio-fill').style.width = pct(ratio);
  li.querySelector('.is-grab').style.left = pct(state.pinch.grab);
  li.querySelector('.is-release').style.left = pct(state.pinch.release);
  li.querySelector('.ratio').setAttribute('aria-label', `Separación de los dedos: ${ratio.toFixed(2)}`);
  li.querySelector('.hand-meta').textContent = `Separación ${hand.ratio === null ? '—' : ratio.toFixed(2)}. MediaPipe dice ${side}.`;
  return li;
}

function renderCalibration() {
  if (!state) {
    els.calibStatus.textContent = 'Abre la ventana de la mesa para calibrar.';
    return;
  }
  const c = state.calibration;
  let text;
  let isError = false;
  if (state.mode === 'simulado') text = 'Modo simulado: no hace falta calibrar.';
  else if (state.phase === 'calibrating' || state.phase === 'manual') text = calibration.message;
  else if (calibration.status === 'error') {
    // El error se queda visible hasta el siguiente intento de calibrar.
    text = `${calibration.message}${c.mode ? ' Se mantiene la calibración anterior.' : ''}`;
    isError = true;
  } else if (!c.mode) text = 'Sin calibrar. La mesa no sabe dónde caen las manos.';
  else if (c.mismatch) text = `La mesa cambió de tamaño desde la calibración (${c.viewport.join(' × ')} → ${state.viewport.join(' × ')}). Vuelve a calibrar.`;
  else if (c.mode === 'espejo') text = 'Sin proyector: la imagen de la cámara se usa como espejo.';
  else text = `Calibrada (${c.mode === 'auto' ? 'automática' : 'a mano'})${c.at ? ` a las ${clock(c.at)}` : ''}.`;
  if (!state.fullscreen && state.mode !== 'simulado' && state.phase === 'run') {
    text += ' La mesa no está en pantalla completa (tecla F en la mesa).';
  }
  els.calibStatus.textContent = text;
  els.calibStatus.classList.toggle('is-error', isError);
}

function addEvent(text, at) {
  const li = document.createElement('li');
  const time = document.createElement('time');
  time.textContent = clock(at, true);
  li.append(time, document.createTextNode(text));
  els.events.prepend(li);
  while (els.events.children.length > 14) els.events.lastChild.remove();
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Hora en formato de 24 h ("18:32" o "18:32:05").
const clock = (ms, seconds = false) =>
  new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hourCycle: 'h23' });

// ---------- Imágenes en el plano ----------
// Se agregan aquí (con el botón o arrastrando archivos a esta ventana), se guardan en el
// navegador y se mandan a la mesa con «Proyectar». La mesa las muestra en el plano, que se
// sigue agarrando, moviendo, girando y agrandando igual. Ver imagenes.js.

const img = {
  section: $('images-section'),
  list: $('images'),
  now: $('plan-now'),
  msg: $('images-msg'),
  file: $('image-file'),
  add: $('btn-add-image'),
  example: $('btn-plan-example'),
};
let gallery = []; // registros { id, name, blob, width, height, at }, del más viejo al más nuevo
const thumbs = new Map(); // id → URL de la miniatura
let canSave = true; // false si el navegador no deja guardar: viven solo en esta ventana
let adding = false;
let shownKey = null;

img.file.accept = imagenes.ACCEPT;
img.add.addEventListener('click', () => img.file.click());
img.file.addEventListener('change', () => {
  addFiles([...img.file.files]);
  img.file.value = ''; // para poder elegir otra vez el mismo archivo
});
img.example.addEventListener('click', () => backToExample());

// Arrastrar archivos a cualquier parte de la ventana. Sin esto, el navegador abriría el
// archivo en lugar del operador.
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  document.body.classList.add('is-drop');
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove('is-drop');
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('is-drop');
  addFiles([...e.dataTransfer.files]);
});

async function loadGallery() {
  try {
    gallery = await imagenes.listImages();
  } catch {
    canSave = false;
  }
  renderImages();
}

async function addFiles(files) {
  if (!files.length) return;
  if (adding) return say('Espera a que terminen de cargarse las anteriores.', true);
  const { images, pdfs, other } = imagenes.sortFiles(files);
  adding = true;
  img.add.disabled = true;
  img.section.scrollIntoView({ block: 'nearest' });
  if (images.length) say(images.length === 1 ? 'Preparando la imagen…' : `Preparando ${images.length} imágenes…`);
  const added = [];
  const failed = [];
  let unsaved = 0;
  for (const file of images) {
    let record;
    try {
      record = await imagenes.prepareImage(file);
    } catch (error) {
      console.warn(file.name, error);
      failed.push(file.name);
      continue;
    }
    if (canSave) {
      try {
        await imagenes.saveImage(record);
      } catch {
        unsaved++;
      }
    }
    gallery.push(record);
    added.push(record);
    renderImages();
  }
  adding = false;
  img.add.disabled = false;

  const parts = [];
  if (added.length === 1) parts.push(`Se agregó «${added[0].name}». Presiona Proyectar para verla en la mesa.`);
  else if (added.length > 1) parts.push(`Se agregaron ${added.length} imágenes. Presiona Proyectar en la que quieras ver en la mesa.`);
  if (failed.length === 1) parts.push(`No pude abrir «${failed[0]}».`);
  else if (failed.length > 1) parts.push(`No pude abrir ${failed.length} archivos.`);
  if (added.length && (unsaved || !canSave)) parts.push('El navegador no dejó guardarlas: se pierden si recargas esta ventana.');
  if (pdfs) parts.push('Los PDF todavía no se pueden proyectar: expórtalos a PNG o JPG.');
  if (other) parts.push('Solo se aceptan imágenes PNG, JPG, WebP, GIF o SVG.');
  say(parts.join(' '), !added.length);
  renderImages();
}

function project(record) {
  // Solo se anota si quedó guardada: si no, la mesa no la encontraría al recargar.
  imagenes.setPlanId(canSave ? record.id : null);
  send('plan', { image: { id: record.id, name: record.name, blob: record.blob } });
  if (mesaConnected()) say('');
  else if (canSave) say(`«${record.name}» se mostrará en el plano cuando abras la mesa.`);
  else say('La mesa no está abierta: ábrela y vuelve a presionar Proyectar.', true);
  renderImages();
}

function backToExample() {
  imagenes.setPlanId(null);
  send('plan', { image: null });
  renderImages();
}

async function removeImage(record) {
  if (canSave) {
    try {
      await imagenes.deleteImage(record.id);
    } catch {
      return say(`No pude quitar «${record.name}».`, true);
    }
  }
  const wasShown = record.id === shownId() || record.id === imagenes.planId();
  gallery = gallery.filter((r) => r.id !== record.id);
  URL.revokeObjectURL(thumbs.get(record.id));
  thumbs.delete(record.id);
  if (wasShown) backToExample();
  say(`Se quitó «${record.name}».`);
  renderImages();
}

function say(text, isError = false) {
  img.msg.textContent = text;
  img.msg.classList.toggle('is-error', isError);
}

const mesaConnected = () => Boolean(state) && performance.now() - lastState < 1500;

// Lo que muestra el plano: lo que dice la mesa si está abierta; si no, lo que mostrará al abrirla.
function shownId() {
  return mesaConnected() ? (state.plan?.id ?? null) : imagenes.planId();
}

// Se vuelve a dibujar solo si algo cambió: el estado llega 30 veces por segundo y
// rehacer la lista a ese ritmo se comería los clics en los botones.
function renderImages() {
  const connected = mesaConnected();
  const current = shownId();
  const key = JSON.stringify([connected, current, state?.plan?.name ?? null, gallery.map((r) => r.id)]);
  if (key === shownKey) return;
  shownKey = key;

  const record = gallery.find((r) => r.id === current);
  const name = record?.name ?? (connected ? state.plan?.name : null);
  img.now.textContent = !current
    ? connected
      ? 'El plano muestra el plano de ejemplo.'
      : 'Cuando abras la mesa, el plano mostrará el plano de ejemplo.'
    : connected
      ? `El plano muestra «${name ?? 'una imagen'}».`
      : `Cuando abras la mesa, el plano mostrará «${name ?? 'una imagen'}».`;
  img.example.disabled = !current;

  img.list.replaceChildren(
    ...(gallery.length
      ? [...gallery].reverse().map((r) => imageItem(r, r.id === current))
      : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Todavía no hay imágenes.' })]),
  );
}

function imageItem(record, isCurrent) {
  const li = document.createElement('li');
  li.className = 'image';
  li.classList.toggle('is-current', isCurrent);
  if (!thumbs.has(record.id)) thumbs.set(record.id, URL.createObjectURL(record.blob));
  li.innerHTML = `
    <img alt="">
    <div class="image-text"><strong></strong><span></span></div>
    <div class="image-actions">
      <button class="button is-small" type="button" data-act="show">Proyectar</button>
      <button class="button is-small" type="button" data-act="remove">Quitar</button>
    </div>`;
  li.querySelector('img').src = thumbs.get(record.id);
  li.querySelector('strong').textContent = record.name;
  li.querySelector('span').textContent = `${record.width} × ${record.height} px${isCurrent ? ' · en el plano' : ''}`;
  const show = li.querySelector('[data-act="show"]');
  show.disabled = isCurrent;
  show.setAttribute('aria-label', `Proyectar ${record.name} en el plano`);
  show.addEventListener('click', () => project(record));
  const remove = li.querySelector('[data-act="remove"]');
  remove.setAttribute('aria-label', `Quitar ${record.name}`);
  remove.addEventListener('click', () => removeImage(record));
  return li;
}

// ---------- Vista de la cámara ----------

const ctx = els.canvas.getContext('2d');

// Rectángulo donde cabe la imagen de la cámara dentro del canvas, sin deformarla.
function imageBox() {
  const cw = els.canvas.clientWidth;
  const ch = els.canvas.clientHeight;
  const aspect = state?.camera ? state.camera.width / state.camera.height : state?.viewport ? state.viewport[0] / state.viewport[1] : 16 / 9;
  let w = cw;
  let h = cw / aspect;
  if (h > ch) {
    h = ch;
    w = ch * aspect;
  }
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

function drawCamera() {
  const dpr = Math.min(window.devicePixelRatio, 2);
  const cw = els.canvas.clientWidth;
  const ch = els.canvas.clientHeight;
  if (els.canvas.width !== Math.round(cw * dpr) || els.canvas.height !== Math.round(ch * dpr)) {
    els.canvas.width = Math.round(cw * dpr);
    els.canvas.height = Math.round(ch * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cw, ch);
  const box = imageBox();
  const connected = state && performance.now() - lastState < 1500;

  ctx.fillStyle = '#030a10';
  ctx.fillRect(box.x, box.y, box.w, box.h);
  if (connected && picture && state.mode !== 'simulado') ctx.drawImage(picture, box.x, box.y, box.w, box.h);

  if (connected) {
    for (const hand of state.hands) drawHand(hand, box);
    drawCalibrationPoints(box);
  }
  requestAnimationFrame(drawCamera);
}

// Estado de la conexión y aviso sobre la imagen. Se actualiza con cada mensaje y cada
// segundo (no en la animación, que el navegador pausa si la ventana queda tapada).
function renderLink() {
  pickMesa();
  const connected = Boolean(state) && performance.now() - lastState < 1500;
  const several = mesas.size > 1;
  els.link.textContent = several
    ? `Hay ${mesas.size} ventanas de la mesa abiertas: cierra las que sobran`
    : !connected
      ? 'Mesa sin abrir'
      : state.phase === 'idle'
        ? 'Mesa abierta, sin empezar'
        : `Mesa conectada${state.mode === 'simulado' ? ' (simulado)' : ''}`;
  els.link.classList.toggle('is-on', connected && state.phase !== 'idle' && !several);
  els.link.classList.toggle('is-warn', several);
  els.hint.textContent = !connected
    ? 'Abre la ventana de la mesa. Esta vista muestra lo que ve la cámara.'
    : state.phase === 'idle'
      ? state.startError
        ? `La mesa no pudo arrancar. ${state.startError}`
        : 'En la ventana de la mesa, presiona Empezar.'
      : state.phase === 'manual'
        ? calibration.message
        : state.mode === 'simulado'
          ? 'Modo simulado: mueve el mouse sobre la ventana de la mesa.'
          : '';
  els.hint.hidden = !els.hint.textContent;
  // Con la mesa conectada el aviso va en la esquina para no tapar las manos.
  els.hint.classList.toggle('is-corner', connected);
  els.canvas.classList.toggle('is-picking', state?.phase === 'manual');
  renderImages();
}

function drawHand(hand, box) {
  const p = hand.image.map(([x, y]) => [box.x + x * box.w, box.y + y * box.h]);
  const color = hand.pinching ? AMBER : HOLO;
  const alpha = hand.seen ? 1 : 0.4;
  ctx.strokeStyle = `rgba(${color},${0.9 * alpha})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [a, b] of BONES) {
    ctx.moveTo(p[a][0], p[a][1]);
    ctx.lineTo(p[b][0], p[b][1]);
  }
  ctx.stroke();
  ctx.fillStyle = `rgba(${color},${alpha})`;
  for (const [x, y] of p) {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.font = '600 14px Bahnschrift, "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`Mano ${hand.label}`, p[0][0] + 8, p[0][1] + 18);
}

// Las marcas encontradas (o los clics de la calibración a mano), numeradas.
function drawCalibrationPoints(box) {
  const points = state.phase === 'run' ? state.calibration.points : calibration.points;
  if (!points?.length) return;
  ctx.strokeStyle = `rgba(${AMBER},0.95)`;
  ctx.fillStyle = `rgba(${AMBER},0.95)`;
  ctx.lineWidth = 2;
  ctx.font = '700 14px Bahnschrift, "Segoe UI", system-ui, sans-serif';
  points.forEach(([u, v], i) => {
    const x = box.x + u * box.w;
    const y = box.y + v * box.h;
    ctx.beginPath();
    ctx.moveTo(x - 9, y);
    ctx.lineTo(x + 9, y);
    ctx.moveTo(x, y - 9);
    ctx.lineTo(x, y + 9);
    ctx.stroke();
    ctx.fillText(String(i + 1), x + 8, y - 8);
  });
  if (points.length === 4 && state.phase === 'run') {
    ctx.strokeStyle = `rgba(${AMBER},0.4)`;
    ctx.beginPath();
    points.forEach(([u, v], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, box.x + u * box.w, box.y + v * box.h));
    ctx.closePath();
    ctx.stroke();
  }
}

requestAnimationFrame(drawCamera);
renderCalibration();
renderLink();
loadGallery();
