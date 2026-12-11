// Prueba de la mesa en modo simulado: agarrar, mover, girar y soltar el cubo; zoom con
// dos manos sobre el plano; que el operador reciba el estado; y que MediaPipe cargue.
// Guarda capturas en la carpeta que se le pase (por defecto, pruebas/capturas).

import { join } from 'node:path';
import { newPage, sleep, check, finish, realErrors } from './cdp.mjs';

const OUT = process.argv[2] ?? join(import.meta.dirname, 'capturas');

const mesa = await newPage('/index.html?simulado', { width: 1280, height: 800 });
const op = await newPage('/operador.html?simulado', { width: 1440, height: 900 });
await sleep(1500);
await mesa.front();
await mesa.evaluate(`document.getElementById('start-window').click()`);
await sleep(300);

// __stark.step(t) avanza un cuadro a mano: el resultado no depende de la velocidad de la máquina.
const r = await mesa.evaluate(`(() => {
  const s = window.__stark; const ov = document.getElementById('overlay'); const W = innerWidth;
  let t = performance.now() + 1000;
  const run = (n) => { for (let i = 0; i < n; i++) { t += 1000 / 60; s.step(t); } };
  const ev = (type, x, y) => ov.dispatchEvent(new PointerEvent(type, { clientX: x * W, clientY: y * W, bubbles: true }));
  const up = () => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
  const glide = (x0, y0, x1, y1, steps = 20) => { for (let k = 1; k <= steps; k++) { ev('pointermove', x0 + (x1 - x0) * k / steps, y0 + (y1 - y0) * k / steps); run(2); } };
  const obj = (i) => { const o = s.objects.list[i]; return { x: o.x, y: o.y, angle: o.angle * 180 / Math.PI, scale: o.scale, holders: o.holders.length }; };
  const out = {};
  ev('pointermove', 0.3, 0.32); run(20);
  ev('pointerdown', 0.3, 0.32); run(30); out.grab = obj(0);
  glide(0.3, 0.32, 0.5, 0.4); run(30); out.move = obj(0);
  for (let k = 0; k < 4; k++) { ov.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true })); run(4); }
  run(30); out.rotate = obj(0);
  up(); run(30); out.release = obj(0);
  const p = s.objects.list[1]; const px = p.x, py = p.y;
  glide(0.5, 0.4, px - 0.07, py); run(10);
  key('s'); run(40);
  glide(px - 0.07, py, px + 0.07, py, 30); run(10);
  ev('pointerdown', px + 0.07, py); run(30); out.twoHands = obj(1);
  glide(px + 0.07, py, px + 0.21, py, 30); run(30); out.zoom = obj(1);
  up(); run(30); key('s'); run(30); out.zoomReleased = obj(1);
  // Deja una escena para la captura: cubo agarrado y puntos en los dedos.
  ev('pointermove', 0.5, 0.4); run(15); ev('pointerdown', 0.5, 0.4); run(30);
  return out;
})()`);

check('Agarra el cubo con un pellizco', r.grab.holders === 1);
check('El cubo no salta al agarrarlo', Math.hypot(r.grab.x - 0.3, r.grab.y - 0.32) < 0.005);
check('Mueve el cubo a donde va la mano', Math.hypot(r.move.x - 0.5, r.move.y - 0.4) < 0.01, `${r.move.x.toFixed(3)}, ${r.move.y.toFixed(3)}`);
check('Gira el cubo como perilla (~27.5°)', Math.abs(r.rotate.angle - 27.5) < 4, `${r.rotate.angle.toFixed(1)}°`);
check('Suelta el cubo al separar los dedos', r.release.holders === 0);
check('El cubo se queda donde lo soltaste', Math.hypot(r.release.x - r.rotate.x, r.release.y - r.rotate.y) < 0.005);
check('Dos manos agarran el plano', r.twoHands.holders === 2);
check('El zoom con dos manos agranda el plano', r.zoom.scale > 1.5, `×${r.zoom.scale.toFixed(2)}`);
check('El plano se suelta y conserva su tamaño', r.zoomReleased.holders === 0 && Math.abs(r.zoomReleased.scale - r.zoom.scale) < 0.05);

await sleep(800);
await mesa.shot(join(OUT, 'mesa-simulada.png'));
await op.front();
await sleep(800);
await op.shot(join(OUT, 'operador-simulado.png'));
const panel = await op.evaluate(`document.querySelector('.panel').innerText`);
check('El operador recibe el estado de la mesa', /sostiene el cubo/.test(panel));

await mesa.front();
const mp = await mesa.evaluate(`(async () => {
  const { createHandDetector } = await import('./src/vision.js');
  const t0 = performance.now();
  const d = await createHandDetector();
  const loadMs = Math.round(performance.now() - t0);
  const c = document.createElement('canvas'); c.width = 640; c.height = 360;
  c.getContext('2d').fillRect(0, 0, 640, 360);
  const res = d.landmarker.detectForVideo(c, performance.now());
  return { delegate: d.delegate, loadMs, hands: res.landmarks.length };
})()`);
check('MediaPipe carga desde vendor/ y detecta', mp.hands === 0, `${mp.delegate}, ${mp.loadMs} ms`);
check('Sin errores en la consola', realErrors([...mesa.logs, ...op.logs]).length === 0, realErrors([...mesa.logs, ...op.logs]).join(' | '));
finish();
