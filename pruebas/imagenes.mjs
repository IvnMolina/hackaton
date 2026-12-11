// Prueba de las imágenes en el plano: agregarlas en el operador (con el botón y
// arrastrándolas), que se reduzcan y se guarden, proyectarlas, que el plano tome su
// proporción y se siga agarrando, que la mesa la recuerde al recargar, volver al plano de
// ejemplo y quitarlas. Deja el navegador sin imágenes, como estaba.
// Guarda capturas en la carpeta que se le pase (por defecto, pruebas/capturas).

import { join } from 'node:path';
import { newPage, sleep, check, finish, realErrors } from './cdp.mjs';

const OUT = process.argv[2] ?? join(import.meta.dirname, 'capturas');
const near = (a, b, tol) => Math.abs(a - b) < tol;

// Espera dentro de la página a que algo se cumpla (máximo 5 s).
const WAIT = `const wait = async (fn, ms = 5000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); }
  return false;
};`;

// Borra lo que haya dejado una corrida anterior. Cualquier página de la misma dirección
// comparte la base de imágenes.
const prep = await newPage('/aplicacion/css/stark.css');
await sleep(500);
await prep.evaluate(`(async () => {
  const m = await import('/aplicacion/carga-imagenes/imagenes.js');
  for (const r of await m.listImages()) await m.deleteImage(r.id);
  m.setPlanId(null);
})()`);

const mesa = await newPage('/aplicacion/index.html?simulado', { width: 1280, height: 800 });
const op = await newPage('/aplicacion/operador.html?simulado', { width: 1440, height: 900 });
await sleep(1500);
await mesa.front();
await mesa.evaluate(`document.getElementById('start-window').click()`);
await sleep(300);

// ---------- Agregar ----------
await op.front();
const added = await op.evaluate(`(async () => {
  ${WAIT}
  const png = async (w, h, name, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    return new File([await new Promise((r) => c.toBlob(r, 'image/png'))], name, { type: 'image/png' });
  };
  const wide = await png(800, 400, 'plano_de_prueba.png', (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#ffb547'; g.lineWidth = 16; g.strokeRect(40, 40, w - 80, h - 80);
    g.fillStyle = '#9fe3f7'; g.font = 'bold 110px sans-serif'; g.textAlign = 'center'; g.fillText('PRUEBA', w / 2, h / 2 + 38);
  });
  const big = await png(4000, 1000, 'foto-grande.png', (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0); grad.addColorStop(0, '#203040'); grad.addColorStop(1, '#9fe3f7');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  });
  const items = () => document.querySelectorAll('#images .image').length;
  const msg = () => document.getElementById('images-msg').textContent;

  // Con el botón (el selector de archivos se llena a mano).
  const input = document.getElementById('image-file');
  const dt = new DataTransfer(); dt.items.add(wide); dt.items.add(big);
  input.files = dt.files; input.dispatchEvent(new Event('change'));
  await wait(() => items() === 2 && !/Preparando/.test(msg()));
  const msgInput = msg();

  // Arrastrando: un SVG que solo tiene viewBox (sin ancho ni alto) y un PDF.
  const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect x="10" y="10" width="280" height="380" fill="none" stroke="#9fe3f7" stroke-width="8"/><circle cx="150" cy="200" r="80" fill="#ffb547"/></svg>'], 'pieza.svg', { type: 'image/svg+xml' });
  const pdf = new File(['%PDF-1.4'], 'plano.pdf', { type: 'application/pdf' });
  const drop = new DataTransfer(); drop.items.add(svg); drop.items.add(pdf);
  window.dispatchEvent(new DragEvent('drop', { dataTransfer: drop, bubbles: true, cancelable: true }));
  await wait(() => items() === 3 && !/Preparando/.test(msg()));
  const m = await import('/aplicacion/carga-imagenes/imagenes.js');
  const saved = await m.listImages();
  return {
    msgInput,
    msgDrop: msg(),
    listed: [...document.querySelectorAll('#images .image strong')].map((e) => e.textContent),
    saved: Object.fromEntries(saved.map((r) => [r.name, { w: r.width, h: r.height, type: r.blob.type }])),
  };
})()`);

check('El operador lista las 3 imágenes', added.listed.length === 3, added.listed.join(', '));
check('Avisa que se agregaron', /Se agregaron 2 imágenes/.test(added.msgInput), added.msgInput);
check('Rechaza el PDF y explica qué hacer', /PDF/.test(added.msgDrop) && /PNG o JPG/.test(added.msgDrop), added.msgDrop);
const s = added.saved;
check('Una imagen chica no se agranda', s['plano de prueba']?.w === 800 && s['plano de prueba']?.h === 400, JSON.stringify(s['plano de prueba']));
check('Una imagen grande se reduce a 1600 px', s['foto grande']?.w === 1600 && s['foto grande']?.h === 400, JSON.stringify(s['foto grande']));
check('Un SVG sin tamaño se dibuja a 1600 px con su proporción', s['pieza']?.w === 1200 && s['pieza']?.h === 1600, JSON.stringify(s['pieza']));
check('Se guardan en el navegador como WebP', Object.values(s).every((r) => r.type === 'image/webp'));

// ---------- Proyectar ----------
const clickOn = (name, act) => op.evaluate(`(() => {
  const li = [...document.querySelectorAll('#images .image')].find((el) => el.querySelector('strong').textContent === ${JSON.stringify(name)});
  li.querySelector('[data-act=${act}]').click();
})()`);

const planState = (want) => mesa.evaluate(`(async () => {
  ${WAIT}
  const s = window.__stark;
  await wait(() => (s.app.plan?.name ?? null) === ${JSON.stringify(want)});
  s.step();
  const p = s.objects.list[1];
  return { plan: s.app.plan, w: p.w, h: p.h, x: p.x, y: p.y, angle: p.angle };
})()`);

await clickOn('plano de prueba', 'show');
await mesa.front();
const shown = await planState('plano de prueba');
check('La mesa pone la imagen en el plano', shown.plan?.name === 'plano de prueba');
check('El plano toma la proporción de la imagen (2:1)', near(shown.w / shown.h, 2, 0.01), `${shown.w.toFixed(3)} × ${shown.h.toFixed(3)}`);
check('El plano conserva su área', near(shown.w * shown.h, 0.22 * 0.14, 0.0005));

// Agarrar, mover y soltar el plano con la imagen.
const moved = await mesa.evaluate(`(() => {
  const s = window.__stark; const ov = document.getElementById('overlay'); const W = innerWidth;
  let t = performance.now() + 1000;
  const run = (n) => { for (let i = 0; i < n; i++) { t += 1000 / 60; s.step(t); } };
  const ev = (type, x, y) => ov.dispatchEvent(new PointerEvent(type, { clientX: x * W, clientY: y * W, bubbles: true }));
  const up = () => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  const plano = () => s.objects.list[1];
  const x0 = plano().x, y0 = plano().y;
  ev('pointermove', x0, y0); run(20);
  ev('pointerdown', x0, y0); run(30);
  const held = plano().holders.length;
  for (let k = 1; k <= 20; k++) { ev('pointermove', x0 - 0.12 * k / 20, y0 + 0.1 * k / 20); run(2); }
  run(30);
  const dx = plano().x - x0, dy = plano().y - y0;
  up(); run(30);
  const released = plano().holders.length === 0;
  // R regresa los objetos a su lugar: el plano debe seguir con la imagen y su proporción.
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' })); run(5);
  return { held, dx, dy, released, afterReset: { x: plano().x, y: plano().y, w: plano().w, h: plano().h }, plan: s.app.plan?.name };
})()`);
check('Se agarra el plano con la imagen', moved.held === 1);
check('Se mueve con la mano', near(moved.dx, -0.12, 0.01) && near(moved.dy, 0.1, 0.01), `${moved.dx.toFixed(3)}, ${moved.dy.toFixed(3)}`);
check('Se suelta al separar los dedos', moved.released);
check('«Regresar objetos» conserva la imagen y su proporción', moved.plan === 'plano de prueba' && near(moved.afterReset.w / moved.afterReset.h, 2, 0.01) && near(moved.afterReset.x, 0.66, 0.001));

await sleep(600);
await mesa.shot(join(OUT, 'mesa-imagen.png'));

await op.front();
await sleep(800);
const opView = await op.evaluate(`({
  now: document.getElementById('plan-now').textContent,
  current: [...document.querySelectorAll('#images .image.is-current strong')].map((e) => e.textContent),
  exampleDisabled: document.getElementById('btn-plan-example').disabled,
})`);
check('El operador dice qué muestra el plano', /muestra «plano de prueba»/.test(opView.now), opView.now);
check('El operador marca la imagen proyectada', opView.current.length === 1 && opView.current[0] === 'plano de prueba');
await op.shot(join(OUT, 'operador-imagenes.png'));

// ---------- La mesa la recuerda al recargar ----------
await mesa.front();
await mesa.evaluate(`setTimeout(() => location.reload(), 50)`);
await sleep(2000);
const reloaded = await planState('plano de prueba');
check('Al recargar la mesa, el plano vuelve a mostrar la imagen', reloaded.plan?.name === 'plano de prueba' && near(reloaded.w / reloaded.h, 2, 0.01));

// ---------- Cambiar a otra, volver al ejemplo, quitar ----------
await op.front();
await sleep(1500); // el operador se conecta con la mesa recargada
await clickOn('pieza', 'show');
await mesa.front();
const svgShown = await planState('pieza');
check('Cambia a otra imagen (SVG 3:4)', svgShown.plan?.name === 'pieza' && near(svgShown.w / svgShown.h, 0.75, 0.01), `${svgShown.w.toFixed(3)} × ${svgShown.h.toFixed(3)}`);

await op.front();
await op.evaluate(`document.getElementById('btn-plan-example').click()`);
await mesa.front();
const example = await planState(null);
check('Vuelve al plano de ejemplo con su tamaño', example.plan === null && near(example.w, 0.22, 1e-9) && near(example.h, 0.14, 1e-9));

await op.front();
const removed = await op.evaluate(`(async () => {
  ${WAIT}
  for (const name of ['pieza', 'foto grande', 'plano de prueba']) {
    const li = [...document.querySelectorAll('#images .image')].find((el) => el.querySelector('strong').textContent === name);
    li.querySelector('[data-act=remove]').click();
    await wait(() => ![...document.querySelectorAll('#images .image strong')].some((e) => e.textContent === name));
  }
  const m = await import('/aplicacion/carga-imagenes/imagenes.js');
  return { listed: document.querySelectorAll('#images .image').length, saved: (await m.listImages()).length, plan: m.planId() };
})()`);
check('Quitar las borra de la lista y del navegador', removed.listed === 0 && removed.saved === 0 && removed.plan === null, JSON.stringify(removed));

check('Sin errores en la consola', realErrors([...mesa.logs, ...op.logs]).length === 0, realErrors([...mesa.logs, ...op.logs]).join(' | '));
finish();
