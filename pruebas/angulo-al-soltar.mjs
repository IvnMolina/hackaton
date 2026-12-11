// Prueba de rotación: el cubo conserva su ángulo al soltarlo.
//
// Mientras el cubo está agarrado sigue el giro de la mano. Desde el cuadro en que se
// suelta debe quedarse con el ángulo que tenía, aunque la mano siga girando, salga de la
// mesa o lo sostenga otra mano. Casos:
//   1. Trinquete: girar, soltar, regresar la mano abierta y volver a agarrar, cinco veces
//      seguidas, hasta pasar de 180°.
//   2. Girar la muñeca mientras se abren los dedos.
//   3. La mano sale de la mesa con el cubo agarrado y la cámara la pierde.
//   4. Dos manos: la mano 1 suelta, la mano 2 se queda con el cubo y luego se va.
// En cada caso también se compara la imagen proyectada del cubo al soltarlo y al final, y
// al terminar se revisa que el operador muestre el mismo giro.
// Guarda una captura en la carpeta que se le pase (por defecto, pruebas/capturas).

import { join } from 'node:path';
import { newPage, sleep, check, finish, realErrors } from './cdp.mjs';

const OUT = process.argv[2] ?? join(import.meta.dirname, 'capturas');
const turn = (a, b) => ((a - b + 540) % 360) - 180; // diferencia de ángulos en grados, entre -180 y 180
const deg = (a) => `${a.toFixed(1)}°`;
const drift = (d) => (d === 0 ? 'sin cambio' : `${d.toExponential(1)}°`);
// «Sin cambio» es exacto: después de soltarlo nada debe tocar el ángulo del cubo.
const SAME = 1e-6;
// Al volver a agarrarlo o al pasar de una mano a otra se tolera el temblor de la mano
// simulada (~0.3°, ruido de cámara fingido). Un clic de la rueda gira 6.9°.
const JITTER = 2;
// La imagen del cubo al soltarlo y al final debe coincidir casi pixel por pixel.
const SAME_IMAGE = 0.99;

const mesa = await newPage('/aplicacion/index.html?simulado', { width: 1280, height: 800 });
const op = await newPage('/aplicacion/operador.html?simulado', { width: 1440, height: 900 });
await sleep(1500);
await mesa.front();
await mesa.evaluate(`document.getElementById('start-window').click()`);
await sleep(300);

// Herramientas dentro de la página. __stark.step(t) avanza un cuadro a mano: el resultado
// no depende de la velocidad de la máquina. Cada caso corre en una sola evaluación.
await mesa.evaluate(`window.__prueba = (() => {
  const s = window.__stark;
  const ov = document.getElementById('overlay');
  const sceneCanvas = document.getElementById('scene');
  const W = innerWidth;
  const D = 180 / Math.PI;
  let t = performance.now() + 1000;
  let px = 0.5, py = 0.5;

  const cube = () => s.objects.list[0];
  const angle = () => cube().angle * D;
  const hand = () => { const g = s.app.gestures.find((g) => g.label === 1 && g.point); return g ? g.angle * D : null; };
  const snap = () => ({ angle: angle(), holders: cube().holders.length, x: cube().x, y: cube().y, hand: hand() });
  const step = () => { t += 1000 / 60; s.step(t); };
  const run = (n) => { for (let i = 0; i < n; i++) step(); };
  const ev = (type, x, y) => ov.dispatchEvent(new PointerEvent(type, { clientX: x * W, clientY: y * W, bubbles: true }));
  const move = (x, y) => { px = x; py = y; ev('pointermove', x, y); };
  const down = () => ev('pointerdown', px, py);
  const up = () => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  const leave = () => ov.dispatchEvent(new PointerEvent('pointerleave', { bubbles: false }));
  const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
  // Cada evento de rueda gira la mano simulada 0.12 rad (6.9°); dir da el sentido.
  const wheel = (dir) => ov.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 * dir, bubbles: true, cancelable: true }));
  const twist = (n, dir) => { for (let k = 0; k < n; k++) { wheel(dir); run(4); } run(30); };
  const glide = (x, y, steps = 20) => { const x0 = px, y0 = py; for (let k = 1; k <= steps; k++) { move(x0 + (x - x0) * k / steps, y0 + (y - y0) * k / steps); run(2); } };
  // Avanza cuadro por cuadro hasta que el cubo tenga n manos (máximo 1.5 s).
  const holdersBecome = (n, each = () => {}) => { const trace = []; for (let i = 0; i < 90 && cube().holders.length !== n; i++) { each(i); step(); trace.push(snap()); } return trace; };

  // Silueta del cubo en la imagen proyectada: pixeles encendidos alrededor de (cx, cy).
  // Se lee el lienzo de Three.js justo después de dibujarlo, en el mismo cuadro.
  const SIDE = 280;
  const probe = document.createElement('canvas');
  probe.width = probe.height = SIDE;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  const silhouette = (cx, cy) => {
    const k = sceneCanvas.width / W;
    pctx.fillStyle = '#000';
    pctx.fillRect(0, 0, SIDE, SIDE);
    pctx.drawImage(sceneCanvas, cx * W * k - SIDE / 2, cy * W * k - SIDE / 2, SIDE, SIDE, 0, 0, SIDE, SIDE);
    const d = pctx.getImageData(0, 0, SIDE, SIDE).data;
    const m = new Uint8Array(SIDE * SIDE);
    for (let i = 0; i < m.length; i++) m[i] = d[4 * i] + d[4 * i + 1] + d[4 * i + 2] > 240 ? 1 : 0;
    return m;
  };
  const overlap = (a, b) => { let both = 0, any = 0; for (let i = 0; i < a.length; i++) { both += a[i] & b[i]; any += a[i] | b[i]; } return any ? both / any : 0; };
  const lit = (m) => m.reduce((n, v) => n + v, 0);

  // Giro acumulado de la mano 1 a lo largo de una serie de cuadros (cruza ±180° sin saltar).
  const handTurn = (frames) => {
    let total = 0, prev = null;
    for (const f of frames) {
      if (f.hand === null) continue;
      if (prev !== null) total += ((f.hand - prev + 540) % 360) - 180;
      prev = f.hand;
    }
    return total;
  };

  // Hace la acción que suelta el cubo y avanza hasta que nadie lo sostiene; después sigue
  // \`after\` cuadros más. each(j, frame) corre antes de cada cuadro; j cuenta desde que se
  // soltó (negativo mientras sigue agarrado).
  const release = (action, { each = () => {}, after = 120 } = {}) => {
    const before = snap();
    action();
    const held = [];
    for (let i = 0; i < 90 && cube().holders.length > 0; i++) { each(-1 - i); step(); held.push(snap()); }
    const at = held.at(-1) ?? before;
    if (!held.length || at.holders !== 0) return { released: false };
    const lastHeld = held.length > 1 ? held.at(-2) : before;
    const first = silhouette(at.x, at.y);
    const later = [];
    for (let j = 0; j < after; j++) { each(j); step(); later.push(snap()); }
    const last = silhouette(at.x, at.y);
    return {
      released: true,
      frames: held.length,
      lastHeld: lastHeld.angle,
      atRelease: at.angle,
      end: later.at(-1)?.angle ?? at.angle,
      drift: Math.max(0, ...later.map((f) => Math.abs(f.angle - at.angle))),
      slide: Math.max(0, ...later.map((f) => Math.hypot(f.x - at.x, f.y - at.y))),
      stayedFree: later.every((f) => f.holders === 0),
      handTurnAfter: handTurn([at, ...later]),
      image: overlap(first, last),
      lit: lit(first),
    };
  };

  // Lleva la mano abierta al centro del cubo y lo agarra.
  const grab = () => {
    const c = cube();
    glide(c.x, c.y); run(10);
    const before = snap();
    down();
    holdersBecome(1);
    const at = snap();
    run(20);
    return { holders: cube().holders.length, before: before.angle, at: at.angle, after: angle() };
  };

  // Sin manos agarrando: regresa los objetos a su lugar (tecla R).
  const reset = () => { up(); run(20); key('r'); run(10); };

  // Control de la comparación de imágenes: cuánto coincide la silueta si el cubo girara
  // \`delta\` grados. Gira el cubo a mano solo para medir y lo deja como estaba.
  const control = (delta) => {
    const c = cube(), a0 = c.angle;
    run(1);
    const base = silhouette(c.x, c.y);
    c.angle = a0 + delta / D;
    run(1);
    const moved = silhouette(c.x, c.y);
    c.angle = a0;
    run(1);
    return { image: overlap(base, moved), lit: lit(base) };
  };

  return { cube, angle, snap, run, move, down, up, leave, key, wheel, twist, glide, holdersBecome, release, grab, reset, control };
})(); true`);

// ---------- 1. Trinquete: cinco vueltas de girar, soltar y volver a agarrar ----------

const ratchet = await mesa.evaluate(`(() => {
  const p = window.__prueba;
  p.reset();
  p.move(0.3, 0.32); p.run(20);
  const out = { grabs: [p.grab()], turns: [] };
  for (let k = 0; k < 5; k++) {
    p.twist(6, 1); // ~41° con la mano cerrada
    // Al soltarlo, la mano abierta regresa los 41°: el cubo suelto no debe girar con ella.
    const r = p.release(() => p.up(), { each: (j) => { if (j >= 0 && j < 24 && j % 4 === 0) p.wheel(-1); }, after: 60 });
    out.turns.push(r);
    if (!r.released) break;
    out.grabs.push(p.grab());
  }
  out.end = p.angle();
  p.reset();
  return out;
})()`);

check('Trinquete: agarra el cubo', ratchet.grabs[0].holders === 1);
ratchet.turns.forEach((r, k) => {
  const n = `Vuelta ${k + 1}`;
  if (!r.released) return check(`${n}: suelta el cubo`, false);
  check(`${n}: al soltarlo conserva el ángulo del último cuadro agarrado`, Math.abs(r.atRelease - r.lastHeld) < SAME, `${deg(r.lastHeld)} → ${deg(r.atRelease)}, en ${r.frames} cuadros`);
  check(`${n}: suelto, no gira mientras la mano abierta regresa`, r.stayedFree && r.drift < SAME && r.slide < SAME && Math.abs(r.handTurnAfter) > 30,
    `la mano giró ${deg(r.handTurnAfter)}, el cubo ${drift(r.drift)}`);
  check(`${n}: la imagen proyectada no cambia después de soltarlo`, r.image >= SAME_IMAGE && r.lit > 500, `coincide ${(r.image * 100).toFixed(1)} %`);
  const g = ratchet.grabs[k + 1];
  // Se mide 20 cuadros después de agarrarlo: en el cuadro mismo el ángulo no cambia por construcción.
  if (g) check(`${n}: al volver a agarrarlo no salta de ángulo`, g.holders === 1 && Math.abs(turn(g.after, r.end)) < JITTER, `${deg(r.end)} → ${deg(g.after)}`);
});
// Cinco vueltas de 6 clics (41.25° cada una) suman ~206°: el ángulo pasa de 180° sin saltar.
check('Trinquete: el giro se acumula y pasa de 180° (~206°)', ratchet.turns.length === 5 && Math.abs(ratchet.end - 206.25) < 8, deg(ratchet.end));

// ---------- 2. Girar la muñeca mientras se abren los dedos ----------

const opening = await mesa.evaluate(`(() => {
  const p = window.__prueba;
  p.reset();
  const g = p.grab();
  p.twist(3, 1); // ~21°
  const held = p.angle();
  // La rueda sigue girando cada 3 cuadros desde que se separan los dedos hasta el final.
  const r = p.release(() => p.up(), { each: (j) => { if ((j < 0 ? -j : j) % 3 === 0) p.wheel(1); }, after: 90 });
  return { g, held, r };
})()`);

check('Girando al abrir: agarra el cubo', opening.g.holders === 1);
check('Girando al abrir: suelta el cubo', opening.r.released, opening.r.released ? `${opening.r.frames} cuadros después de separar los dedos` : '');
if (opening.r.released) {
  const r = opening.r;
  // Hasta que los dedos pasan el umbral de soltar el cubo sigue a la mano: eso no es un salto.
  console.log(`     Mientras se abrían los dedos el cubo siguió a la mano de ${deg(opening.held)} a ${deg(r.atRelease)}`);
  check('Girando al abrir: el cuadro en que se suelta conserva el ángulo del anterior', Math.abs(r.atRelease - r.lastHeld) < SAME, `${deg(r.lastHeld)} → ${deg(r.atRelease)}`);
  check('Girando al abrir: el cubo suelto no sigue el giro de la mano', r.stayedFree && r.drift < SAME && r.slide < SAME && Math.abs(r.handTurnAfter) > 100,
    `la mano giró ${deg(r.handTurnAfter)} más, el cubo ${drift(r.drift)}`);
  check('Girando al abrir: la imagen proyectada no cambia', r.image >= SAME_IMAGE && r.lit > 500, `coincide ${(r.image * 100).toFixed(1)} %`);
}

// ---------- 3. La mano sale de la mesa con el cubo agarrado ----------

const lost = await mesa.evaluate(`(() => {
  const p = window.__prueba;
  p.reset();
  const g = p.grab();
  p.twist(4, -1); // ~-27.5°
  const held = p.angle();
  // La cámara deja de ver la mano. Después la mano vuelve abierta, lejos del cubo, y gira.
  const r = p.release(() => p.leave(), {
    each: (j) => {
      if (j === 20) { p.up(); p.move(0.15, 0.62); }
      if (j >= 40 && j < 72 && j % 4 === 0) p.wheel(1);
    },
    after: 120,
  });
  return { g, held, r };
})()`);

check('Mano perdida: agarra el cubo', lost.g.holders === 1);
check('Mano perdida: el cubo se suelta solo tras el margen de 250 ms', lost.r.released && lost.r.frames >= 14 && lost.r.frames <= 20, lost.r.released ? `${lost.r.frames} cuadros` : 'no se soltó');
if (lost.r.released) {
  const r = lost.r;
  check('Mano perdida: conserva el ángulo que tenía al perder la mano', Math.abs(r.atRelease - lost.held) < SAME, `${deg(lost.held)} → ${deg(r.atRelease)}`);
  check('Mano perdida: suelto, no gira cuando la mano vuelve y gira', r.stayedFree && r.drift < SAME && r.slide < SAME && Math.abs(r.handTurnAfter) > 30,
    `la mano giró ${deg(r.handTurnAfter)}, el cubo ${drift(r.drift)}`);
  check('Mano perdida: la imagen proyectada no cambia', r.image >= SAME_IMAGE && r.lit > 500, `coincide ${(r.image * 100).toFixed(1)} %`);
}
check('Mano perdida: la mesa avisa que la mano se perdió y soltó el cubo', mesa.logs.some((l) => /se perdió y soltó el cubo/.test(l)));

// ---------- 4. Dos manos: la mano 2 se queda con el cubo y luego se va ----------

const two = await mesa.evaluate(`(() => {
  const p = window.__prueba;
  p.reset();
  const g = p.grab();
  p.twist(5, 1); // ~34°
  const held = p.angle();
  p.key('s'); // la mano 2 pellizca donde está la mano 1
  const joining = p.holdersBecome(2);
  const joined = p.snap();
  p.run(20);
  const together = p.angle();
  // La mano 1 separa los dedos: la mano 2 sigue sosteniendo el cubo.
  const leaving = p.holdersBecome(1, (i) => { if (i === 0) p.up(); });
  const handOver = { before: leaving.length > 1 ? leaving.at(-2).angle : together, at: p.angle(), holders: p.cube().holders.length };
  p.run(30);
  const second = p.angle();
  // Se quita la mano 2 (otra vez S): la cámara la pierde y el cubo queda suelto.
  const r = p.release(() => p.key('s'), { after: 90 });
  return { g, held, joinFrames: joining.length, joined, together, handOver, second, r };
})()`);

check('Dos manos: la mano 1 agarra el cubo', two.g.holders === 1);
check('Dos manos: la mano 2 también lo agarra', two.joined.holders === 2, `${two.joinFrames} cuadros`);
check('Dos manos: al entrar la segunda mano el cubo no gira', Math.abs(turn(two.joined.angle, two.held)) < JITTER, `${deg(two.held)} → ${deg(two.joined.angle)}`);
check('Dos manos: sostenido con las dos no cambia de ángulo', Math.abs(two.together - two.joined.angle) < SAME, `${deg(two.joined.angle)} → ${deg(two.together)}`);
check('Dos manos: la mano 1 suelta y la mano 2 se queda con el cubo', two.handOver.holders === 1);
check('Dos manos: al soltar la mano 1 conserva el ángulo', Math.abs(two.handOver.at - two.handOver.before) < SAME, `${deg(two.handOver.before)} → ${deg(two.handOver.at)}`);
check('Dos manos: solo con la mano 2 no salta de ángulo', Math.abs(turn(two.second, two.held)) < JITTER, `${deg(two.held)} → ${deg(two.second)}`);
check('Dos manos: al irse la mano 2 el cubo queda suelto', two.r.released, two.r.released ? `${two.r.frames} cuadros` : '');
if (two.r.released) {
  const r = two.r;
  check('Dos manos: al irse la mano 2 conserva el ángulo', Math.abs(r.atRelease - r.lastHeld) < SAME && Math.abs(turn(r.atRelease, two.held)) < JITTER, `${deg(two.held)} → ${deg(r.atRelease)}`);
  check('Dos manos: suelto, conserva su orientación', r.stayedFree && r.drift < SAME && r.slide < SAME, `${drift(r.drift)}`);
  check('Dos manos: la imagen proyectada no cambia', r.image >= SAME_IMAGE && r.lit > 500, `coincide ${(r.image * 100).toFixed(1)} %`);
}

// ---------- Control de la comparación de imágenes ----------

// Si el cubo girara apenas 1°, la silueta tiene que dejar de coincidir: así la comparación
// de imágenes de arriba sí detectaría un salto de ángulo.
const ctl = await mesa.evaluate(`window.__prueba.control(1)`);
check('Control: un giro de 1° sí cambia la imagen proyectada', ctl.image < SAME_IMAGE && ctl.lit > 500, `coincide ${(ctl.image * 100).toFixed(1)} %`);

// ---------- El operador muestra el mismo giro ----------

const final = await mesa.evaluate(`(() => { const c = window.__prueba.cube(); return { angle: window.__prueba.angle(), holders: c.holders.length }; })()`);
await sleep(1000);
await mesa.shot(join(OUT, 'angulo-al-soltar.png'));
await op.front();
await sleep(800);
const cubeLine = await op.evaluate(`[...document.querySelectorAll('#objects li')].map((li) => li.innerText.replace(/\\s+/g, ' ')).find((s) => /^El cubo/.test(s)) ?? ''`);
const shown = cubeLine.match(/giro (-?\d+)°/);
check('El operador muestra el cubo suelto con el mismo giro', final.holders === 0 && /libre/.test(cubeLine) && shown && Number(shown[1]) === Math.round(final.angle),
  `${cubeLine || 'sin datos'}; en la mesa ${deg(final.angle)}`);

check('Sin errores en la consola', realErrors([...mesa.logs, ...op.logs]).length === 0, realErrors([...mesa.logs, ...op.logs]).join(' | '));
finish();
