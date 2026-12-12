// Prueba de la mesa en modo simulado: agarrar, mover, girar en los dos sentidos, soltar y
// volver a agarrar el cubo; zoom con dos manos sobre el plano; que el operador reciba el
// estado; y que MediaPipe cargue.
// Guarda capturas en la carpeta que se le pase (por defecto, pruebas/capturas).

import { join } from 'node:path';
import { newPage, sleep, check, finish, realErrors } from './cdp.mjs';

const OUT = process.argv[2] ?? join(import.meta.dirname, 'capturas');
const span = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const turn = (a, b) => ((a - b + 540) % 360) - 180;   // diferencia de ángulos en grados, entre -180 y 180

const mesa = await newPage('/aplicacion/index.html?simulado', { width: 1280, height: 800 });
const op = await newPage('/aplicacion/operador.html?simulado', { width: 1440, height: 900 });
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
  // Cada evento de rueda gira la mano simulada 0.12 rad (6.9°); el signo de deltaY da el sentido.
  const twist = (n, dir) => { for (let k = 0; k < n; k++) { ov.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 * dir, bubbles: true, cancelable: true })); run(4); } run(30); };
  // Avanza cuadro por cuadro hasta que el cubo tenga n manos: así se mide el cuadro exacto del cambio.
  const holdersBecome = (n) => { for (let i = 0; i < 60 && s.objects.list[0].holders.length !== n; i++) run(1); };
  const out = {};
  ev('pointermove', 0.3, 0.32); run(20);
  ev('pointerdown', 0.3, 0.32); run(30); out.grab = obj(0);
  glide(0.3, 0.32, 0.5, 0.4); run(30); out.move = obj(0);
  twist(4, 1); out.rotate = obj(0);
  // Giro en sentido contrario, más largo, para que el ángulo cruce el cero.
  twist(6, -1); out.rotateBack = obj(0);
  up(); holdersBecome(0); out.releaseFrame = obj(0); run(30); out.release = obj(0);
  // Con la mano abierta se gira la muñeca: el cubo suelto no debe moverse, y al volver
  // a agarrarlo debe conservar su orientación, no copiar la de la mano.
  twist(2, 1); out.openTwist = obj(0);
  ev('pointerdown', 0.5, 0.4); holdersBecome(1); run(30); out.regrab = obj(0);
  up(); run(30);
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
check('Gira en sentido contrario (~-13.8°)', Math.abs(r.rotateBack.angle + 13.75) < 4, `${r.rotateBack.angle.toFixed(1)}°`);
// Dato, no criterio: cuánto se desplaza el cubo mientras solo se gira la muñeca.
console.log(`     El cubo se desplazó ${(span(r.move, r.rotate) * 1000).toFixed(1)} y ${(span(r.rotate, r.rotateBack) * 1000).toFixed(1)} milésimas de mesa al girar`);
check('Suelta el cubo al separar los dedos', r.release.holders === 0);
check('El cubo se queda donde lo soltaste', span(r.release, r.rotateBack) < 0.005);
// Tolerancia de 2°: la mano simulada tiembla ~0.3° (ruido de cámara fingido); un salto
// real sería de 13.8° o más (la diferencia entre el cubo y la mano al volver a agarrarlo).
check('Al soltarlo no salta de ángulo', Math.abs(turn(r.releaseFrame.angle, r.rotateBack.angle)) < 2, `${r.rotateBack.angle.toFixed(1)}° → ${r.releaseFrame.angle.toFixed(1)}°`);
check('Suelto, conserva su orientación', Math.abs(turn(r.release.angle, r.releaseFrame.angle)) < 0.01);
check('Girar la mano abierta no mueve el cubo suelto', span(r.openTwist, r.release) < 0.001 && Math.abs(turn(r.openTwist.angle, r.release.angle)) < 0.01);
check('Vuelve a agarrar el cubo', r.regrab.holders === 1);
check('Al volver a agarrarlo no salta de lugar', span(r.regrab, r.release) < 0.005, `${(span(r.regrab, r.release) * 1000).toFixed(1)} milésimas`);
check('Al volver a agarrarlo no salta de ángulo', Math.abs(turn(r.regrab.angle, r.release.angle)) < 2, `${r.release.angle.toFixed(1)}° → ${r.regrab.angle.toFixed(1)}°`);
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
  const { createHandDetector } = await import('./camara-mediapipe/vision.js');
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
