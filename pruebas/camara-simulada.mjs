// Prueba del camino con cámara, de punta a punta, sin webcam real.
// La "cámara" es un canvas que ve la capa de la mesa girada 6°, al 60 %, con luz
// ambiente: así la calibración automática real (marcas pintadas por la mesa y
// buscadas en la cámara) se puede probar sin proyector.
// Edge sin interfaz no ofrece la cámara falsa de Chromium en Windows; por eso se
// reemplaza getUserMedia antes de que cargue la página.

import { join } from 'node:path';
import { newPage, sleep, check, finish, realErrors } from './cdp.mjs';

const OUT = process.argv[2] ?? join(import.meta.dirname, 'capturas');

const FAKE_CAMERA = `(() => {
  const cam = document.createElement('canvas'); cam.width = 1280; cam.height = 720;
  const ctx = cam.getContext('2d');
  const ang = 6 * Math.PI / 180, k = 0.6;
  const draw = () => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgb(50,46,42)'; ctx.fillRect(0, 0, 1280, 720);
    const src = document.getElementById('overlay');
    if (src && src.width > 1) {
      ctx.globalCompositeOperation = 'lighter';
      const s = k * 1280 / src.width;
      ctx.setTransform(Math.cos(ang) * s, Math.sin(ang) * s, -Math.sin(ang) * s, Math.cos(ang) * s, 300, 90);
      ctx.drawImage(src, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
  };
  setInterval(draw, 33);
  const stream = cam.captureStream(30);
  navigator.mediaDevices.getUserMedia = async () => { draw(); return stream; };
  window.__fakeCamera = { ang, k, ox: 300, oy: 90 };
})();`;

const mesa = await newPage('/aplicacion/index.html', { width: 1280, height: 800, inject: FAKE_CAMERA });
const op = await newPage('/aplicacion/operador.html', { width: 1440, height: 900 });
await sleep(1500);
await mesa.front();
await mesa.evaluate(`localStorage.removeItem('stark.calibracion'); localStorage.removeItem('stark.camara'); document.getElementById('start-window').click()`);
await sleep(5000);

const started = await mesa.evaluate(`({ phase: window.__stark.app.phase, fps: window.__stark.app.fps, detectMs: window.__stark.app.detectMs, delegate: window.__stark.app.detector?.delegate })`);
check('La mesa arranca con la cámara', started.phase === 'run');
check('Detecta a más de 15 cuadros por segundo', started.fps > 15, `${started.fps.toFixed(1)} cuadros/s, ${started.detectMs.toFixed(1)} ms, ${started.delegate}`);

// Calibración automática desde el botón del operador.
await op.evaluate(`document.getElementById('btn-calibrate').click()`);
await sleep(4500);
const error = await mesa.evaluate(`(() => {
  const H = window.__stark.app.calibration?.H; if (!H) return null;
  const f = window.__fakeCamera; const W = innerWidth, Hh = innerHeight;
  const overlay = document.getElementById('overlay');
  const s = f.k * 1280 / overlay.width; const dpr = overlay.width / W;
  let max = 0;
  for (let i = 0; i < 200; i++) {
    const x = Math.random() * W, y = Math.random() * Hh, px = x * dpr, py = y * dpr;
    const cx = Math.cos(f.ang) * s * px - Math.sin(f.ang) * s * py + f.ox, cy = Math.sin(f.ang) * s * px + Math.cos(f.ang) * s * py + f.oy;
    const w = H[6] * cx / 1280 + H[7] * cy / 720 + H[8];
    const u = (H[0] * cx / 1280 + H[1] * cy / 720 + H[2]) / w, v = (H[3] * cx / 1280 + H[4] * cy / 720 + H[5]) / w;
    max = Math.max(max, Math.hypot(u * W - x, v * Hh - y));
  }
  return max;
})()`);
check('La calibración automática funciona de punta a punta', error !== null && error < 3, error === null ? 'sin calibración' : `${error.toFixed(2)} px de error`);

// Calibración a mano: 4 clics sobre la imagen de la cámara en el operador.
await mesa.evaluate(`localStorage.removeItem('stark.calibracion'); window.__stark.app.calibration = null`);
await op.evaluate(`document.getElementById('btn-manual').click()`);
await sleep(400);
await op.evaluate(`(async () => {
  const c = document.getElementById('cam-view'); const r = c.getBoundingClientRect();
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  let w = r.width, h = r.width * 9 / 16; if (h > r.height) { h = r.height; w = h * 16 / 9; }
  const bx = (r.width - w) / 2, by = (r.height - h) / 2;
  for (const [u, v] of [[0.2, 0.2], [0.8, 0.22], [0.78, 0.8], [0.22, 0.78]]) {
    c.dispatchEvent(new MouseEvent('click', { clientX: r.left + bx + u * w, clientY: r.top + by + v * h, bubbles: true }));
    await wait(250);
  }
})()`);
await sleep(800);
const mode = await mesa.evaluate(`window.__stark.app.calibration?.mode ?? null`);
check('La calibración a mano funciona con 4 clics', mode === 'manual', String(mode));

await op.front();
await sleep(800);
await op.shot(join(OUT, 'operador-camara.png'));
await mesa.front();

// Una segunda ventana de la mesa abierta por error: el operador debe avisar.
await newPage('/aplicacion/index.html');
await sleep(2500);
const link = await op.evaluate(`document.getElementById('link-status').textContent`);
check('El operador avisa si hay dos ventanas de la mesa', /Hay 2 ventanas/.test(link), link);
check('Sin errores en la consola', realErrors([...mesa.logs, ...op.logs]).length === 0, realErrors([...mesa.logs, ...op.logs]).join(' | '));
finish();
