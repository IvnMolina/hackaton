// Prueba de los modelos 3D: subirlos en el operador (STL de texto y binario, OBJ),
// rechazar los que no sirven (dañado, demasiado pesado, STEP), proyectarlos como un objeto
// más (después del cubo, el plano y el Mauser fijo), agarrarlo, moverlo, girarlo y
// agrandarlo con dos manos, que la mesa lo recuerde al recargar, cambiarlo, quitarlo de
// la mesa y borrarlo. También mide un modelo pesado.
// Deja el navegador sin modelos, como estaba.
// Guarda capturas en la carpeta que se le pase (por defecto, pruebas/capturas).

import { join } from 'node:path';
import { newPage, sleep, check, finish, realErrors } from './cdp.mjs';

const OUT = process.argv[2] ?? join(import.meta.dirname, 'capturas');
const near = (a, b, tol) => Math.abs(a - b) < tol;

const WAIT = `const wait = async (fn, ms = 20000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 50)); }
  return false;
};`;

// Borra lo que haya dejado una corrida anterior (antes de abrir las ventanas, para que
// nadie tenga la base abierta).
const prep = await newPage('/aplicacion/css/stark.css');
await sleep(500);
await prep.evaluate(`(async () => {
  localStorage.removeItem('stark.modelo');
  await new Promise((resolve) => { const r = indexedDB.deleteDatabase('stark-modelos'); r.onsuccess = r.onerror = r.onblocked = resolve; });
})()`);

const mesa = await newPage('/aplicacion/index.html?simulado', { width: 1280, height: 800 });
const op = await newPage('/aplicacion/operador.html?simulado', { width: 1440, height: 900 });
await sleep(1500);
await mesa.front();
await mesa.evaluate(`document.getElementById('start-window').click()`);
await sleep(300);

// Herramientas en la mesa: avanzar cuadros a mano, manos simuladas y leer la imagen proyectada.
await mesa.evaluate(`window.__m = (() => {
  const s = window.__stark; const ov = document.getElementById('overlay'); const W = innerWidth;
  const sceneCanvas = document.getElementById('scene');
  let t = performance.now() + 1000;
  const run = (n) => { for (let i = 0; i < n; i++) { t += 1000 / 60; s.step(t); } };
  const ev = (type, x, y) => ov.dispatchEvent(new PointerEvent(type, { clientX: x * W, clientY: y * W, bubbles: true }));
  const up = () => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
  const wheel = (dir) => ov.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 * dir, bubbles: true, cancelable: true }));
  const glide = (x0, y0, x1, y1, steps = 20) => { for (let k = 1; k <= steps; k++) { ev('pointermove', x0 + (x1 - x0) * k / steps, y0 + (y1 - y0) * k / steps); run(2); } };
  const model = () => s.objects.list.find((o) => o.id === 'modelo');
  const pose = () => { const o = model(); return o && { x: o.x, y: o.y, angle: o.angle * 180 / Math.PI, scale: o.scale, holders: o.holders.length }; };
  // Pixeles encendidos de la escena en un cuadro alrededor de (cx, cy), y su color promedio.
  const light = (cx, cy, half = 0.09) => {
    s.step(t += 16);
    const k = sceneCanvas.width / W;
    const c = document.createElement('canvas'); const side = Math.round(2 * half * W * k); c.width = c.height = side;
    const g = c.getContext('2d'); g.drawImage(sceneCanvas, (cx - half) * W * k, (cy - half) * W * k, side, side, 0, 0, side, side);
    const d = g.getImageData(0, 0, side, side).data;
    let lit = 0, r = 0, gr = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) { lit++; r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
    return { lit, r: lit ? r / lit : 0, g: lit ? gr / lit : 0, b: lit ? b / lit : 0 };
  };
  return { s, run, ev, up, key, wheel, glide, model, pose, light };
})()`);

const darkBefore = await mesa.evaluate(`__m.light(0.5, 0.47)`);

// ---------- Subir ----------
await op.front();
const added = await op.evaluate(`(async () => {
  ${WAIT}
  const THREE = await import('three');
  const msg = () => document.getElementById('models-msg').textContent;
  const items = () => [...document.querySelectorAll('#models .image strong')].map((e) => e.textContent);
  const addBtn = document.getElementById('btn-add-model');
  const viaButton = async (files) => {
    const input = document.getElementById('model-file');
    const dt = new DataTransfer(); files.forEach((f) => dt.items.add(f));
    input.files = dt.files; input.dispatchEvent(new Event('change'));
    await wait(() => !addBtn.disabled && !/Preparando/.test(msg()));
    return msg();
  };
  // STL binario a partir de una geometría de Three.js.
  const binStl = (geometry, name) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const p = g.getAttribute('position').array; const n = p.length / 9;
    const buf = new ArrayBuffer(84 + 50 * n); const dv = new DataView(buf); dv.setUint32(80, n, true);
    let o = 84;
    for (let i = 0; i < n; i++) { o += 12; for (let k = 0; k < 9; k++) { dv.setFloat32(o, p[i * 9 + k], true); o += 4; } o += 2; }
    return new File([buf], name);
  };
  // Brida: un tubo con cantos marcados (STL binario).
  const brida = binStl(new THREE.CylinderGeometry(1, 1, 0.4, 48).toNonIndexed(), 'brida_DN50.stl');
  // Cubo en STL de texto.
  const box = new THREE.BoxGeometry(2, 2, 2).toNonIndexed().getAttribute('position').array;
  let ascii = 'solid cubo\\n';
  for (let i = 0; i < box.length; i += 9) ascii += 'facet normal 0 0 0\\nouter loop\\n' + [0, 3, 6].map((k) => 'vertex ' + box[i + k] + ' ' + box[i + k + 1] + ' ' + box[i + k + 2]).join('\\n') + '\\nendloop\\nendfacet\\n';
  ascii += 'endsolid cubo\\n';
  const cubo = new File([ascii], 'cubo texto.stl');
  // Pirámide en OBJ, con el eje y hacia arriba y la base como un cuadrilátero (2 triángulos).
  const obj = 'v -1 0 -1\\nv 1 0 -1\\nv 1 0 1\\nv -1 0 1\\nv 0 2 0\\nf 1 2 3 4\\nf 1 2 5\\nf 2 3 5\\nf 3 4 5\\nf 4 1 5\\n';
  const piramide = new File([obj], 'piramide.obj');
  const junk = new Uint8Array(3000).map(() => Math.floor(Math.random() * 256));
  const danado = new File([junk], 'dañado.stl');

  const msgButton = await viaButton([brida, cubo, piramide, danado]);

  // Demasiado pesado: un triángulo más que el máximo.
  const { MAX_TRIANGLES, listModels } = await import('/aplicacion/carga-imagenes/modelos.js');
  const n = MAX_TRIANGLES + 1; const heavyBuf = new ArrayBuffer(84 + 50 * n); new DataView(heavyBuf).setUint32(80, n, true);
  const msgHeavy = await viaButton([new File([heavyBuf], 'motor completo.stl')]);

  // Arrastrados a la ventana: un STEP (debe pedir exportarlo) y una imagen (va a las imágenes).
  const c = document.createElement('canvas'); c.width = 64; c.height = 32;
  const png = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'foto pieza.png', { type: 'image/png' });
  const drop = new DataTransfer(); drop.items.add(new File(['ISO-10303-21;'], 'ensamble.step')); drop.items.add(png);
  window.dispatchEvent(new DragEvent('drop', { dataTransfer: drop, bubbles: true, cancelable: true }));
  // El aviso de CAD y el guardado de imágenes terminan por rutas asíncronas distintas.
  await wait(() => /STL u OBJ/.test(msg()) && [...document.querySelectorAll('#images .image strong')].some((e) => e.textContent === 'foto pieza'));
  const msgStep = msg();

  // Grande pero dentro del límite, para medir: nudo de 300,000 triángulos.
  const knot = binStl(new THREE.TorusKnotGeometry(1, 0.3, 1500, 100), 'nudo pesado.stl');
  const t0 = performance.now();
  await viaButton([knot]);
  const heavyMs = Math.round(performance.now() - t0);

  const saved = Object.fromEntries((await listModels()).map((r) => [r.name, r]));
  const apex = (() => { const p = new Float32Array(saved['piramide'].positions); let best = 0; for (let i = 2; i < p.length; i += 3) if (p[i] > p[best + 2]) best = i - 2; return [p[best], p[best + 1], p[best + 2]]; })();
  const imageItems = [...document.querySelectorAll('#images .image strong')].map((e) => e.textContent);
  return {
    msgButton, msgHeavy, msgStep, heavyMs, listed: items(), imageItems, apex,
    info: Object.fromEntries(Object.entries(saved).map(([k, r]) => [k, { format: r.format, triangles: r.triangles, segments: r.segments, dims: r.dims.map((v) => +v.toFixed(3)), mb: +((r.positions.byteLength + r.edges.byteLength) / 1048576).toFixed(1) }])),
  };
})()`);

const info = added.info;
check('Agrega STL binario, STL de texto y OBJ', added.listed.length === 4 && ['brida DN50', 'cubo texto', 'piramide', 'nudo pesado'].every((n) => added.listed.includes(n)), added.listed.join(', '));
check('STL binario: cuenta bien los triángulos (brida, 192)', info['brida DN50']?.triangles === 192, JSON.stringify(info['brida DN50']));
check('STL de texto: lee los 12 triángulos del cubo', info['cubo texto']?.triangles === 12 && info['cubo texto']?.format === 'stl');
check('OBJ: la base cuadrada cuenta como 2 triángulos (6 en total)', info['piramide']?.triangles === 6 && info['piramide']?.format === 'obj');
check('OBJ: se gira para que la punta quede hacia arriba (eje z)', near(added.apex[0], 0, 1e-3) && near(added.apex[1], 0, 1e-3) && near(added.apex[2], 1 / Math.sqrt(3), 1e-3), added.apex.map((v) => v.toFixed(3)).join(', '));
check('Guarda las medidas originales del archivo', JSON.stringify(info['cubo texto']?.dims) === '[2,2,2]', JSON.stringify(info['cubo texto']?.dims));
check('Dibuja solo las aristas de los cantos (cubo: 12, sin las diagonales de las caras)', info['cubo texto']?.segments === 12, `${info['cubo texto']?.segments} segmentos`);
check('Un STL dañado avisa y no se agrega', /dañado\.stl/.test(added.msgButton) && !added.listed.includes('dañado'), added.msgButton);
check('Un modelo demasiado pesado avisa el máximo y no se agrega', /tiene 400,001 triángulos; el máximo es 400,000/.test(added.msgHeavy) && !added.listed.includes('motor completo'), added.msgHeavy);
check('Un STEP pide exportarlo a STL u OBJ', /ensamble\.step» no se puede leer aquí: expórtalo a STL u OBJ/.test(added.msgStep), added.msgStep);
check('Una imagen arrastrada junto con el STEP va a las imágenes', added.imageItems.length === 1 && added.imageItems[0] === 'foto pieza');
console.log(`     El nudo de ${info['nudo pesado']?.triangles?.toLocaleString('es-MX')} triángulos tardó ${added.heavyMs} ms en prepararse (${info['nudo pesado']?.segments} segmentos de arista, ${info['nudo pesado']?.mb} MB)`);

// ---------- Proyectar ----------
const clickOn = (name, act) => op.evaluate(`(() => {
  const li = [...document.querySelectorAll('#models .image')].find((el) => el.querySelector('strong').textContent === ${JSON.stringify(name)});
  li.querySelector('[data-act=${act}]').click();
})()`);
// Sin __m: también se usa después de recargar la mesa.
const modelState = (want) => mesa.evaluate(`(async () => {
  ${WAIT}
  const s = window.__stark;
  await wait(() => (s.app.model?.name ?? null) === ${JSON.stringify(want)});
  s.step();
  const o = s.objects.list.find((x) => x.id === 'modelo');
  return { model: s.app.model, ids: s.objects.list.map((x) => x.id), pose: o && { x: o.x, y: o.y } };
})()`);

await clickOn('brida DN50', 'show');
await mesa.front();
const shown = await modelState('brida DN50');
const litShown = await mesa.evaluate(`__m.light(0.5, 0.47)`);
check('La mesa pone el modelo después del cubo, el plano y el Mauser', JSON.stringify(shown.ids) === '["cubo","plano","mauser","modelo"]', shown.ids.join(', '));
check('Aparece abajo al centro, cerca de la persona', near(shown.pose.x, 0.5, 1e-9) && near(shown.pose.y, 0.47, 1e-9));
check('Se ve en la proyección (antes no había nada ahí)', darkBefore.lit === 0 && litShown.lit > 500, `${darkBefore.lit} → ${litShown.lit} pixeles`);
check('Suelto se ve cian', litShown.b > litShown.r, `rgb ${litShown.r.toFixed(0)}, ${litShown.g.toFixed(0)}, ${litShown.b.toFixed(0)}`);

const gest = await mesa.evaluate(`(() => {
  const { run, ev, up, glide, pose, wheel, light } = __m;
  const out = {};
  ev('pointermove', 0.5, 0.47); run(20);
  ev('pointerdown', 0.5, 0.47); run(30); out.grab = pose();
  out.heldColor = light(0.5, 0.47);
  glide(0.5, 0.47, 0.42, 0.5); run(30); out.move = pose();
  for (let k = 0; k < 4; k++) { wheel(1); run(4); } run(30); out.turn = pose();
  up(); run(30); out.release = pose();
  return out;
})()`);
check('Se agarra el modelo con un pellizco', gest.grab.holders === 1 && near(gest.grab.x, 0.5, 0.005));
check('Agarrado se ve ámbar (aristas y relleno)', gest.heldColor.r > gest.heldColor.b, `rgb ${gest.heldColor.r.toFixed(0)}, ${gest.heldColor.g.toFixed(0)}, ${gest.heldColor.b.toFixed(0)}`);
check('Se mueve con la mano', near(gest.move.x, 0.42, 0.01) && near(gest.move.y, 0.5, 0.01), `${gest.move.x.toFixed(3)}, ${gest.move.y.toFixed(3)}`);
check('Gira como perilla (~27.5°)', near(gest.turn.angle, 27.5, 4), `${gest.turn.angle.toFixed(1)}°`);
check('Se suelta y conserva su giro', gest.release.holders === 0 && near(gest.release.angle, gest.turn.angle, 2));

const zoom = await mesa.evaluate(`(() => {
  const { run, ev, up, key, glide, pose } = __m;
  key('r'); run(5);
  const p = pose(); const out = { reset: p };
  glide(0.42, 0.5, p.x - 0.06, p.y); run(10);
  key('s'); run(40);
  glide(p.x - 0.06, p.y, p.x + 0.06, p.y, 30); run(10);
  ev('pointerdown', p.x + 0.06, p.y); run(30); out.two = pose();
  glide(p.x + 0.06, p.y, p.x + 0.18, p.y, 30); run(30); out.zoom = pose();
  up(); run(30); key('s'); run(30); out.after = pose();
  return out;
})()`);
check('«Regresar objetos» lo regresa a su lugar y lo conserva', near(zoom.reset.x, 0.5, 1e-9) && near(zoom.reset.y, 0.47, 1e-9) && zoom.reset.angle === 0);
check('Dos manos lo agarran', zoom.two.holders === 2);
check('Con dos manos se agranda', zoom.zoom.scale > 1.5, `×${zoom.zoom.scale.toFixed(2)}`);
check('Al soltarlo conserva el tamaño', zoom.after.holders === 0 && near(zoom.after.scale, zoom.zoom.scale, 0.05));

await sleep(500);
await mesa.shot(join(OUT, 'mesa-modelo.png'));

await op.front();
await sleep(800);
const opView = await op.evaluate(`({
  now: document.getElementById('model-now').textContent,
  current: [...document.querySelectorAll('#models .image.is-current strong')].map((e) => e.textContent),
  objects: document.getElementById('objects').innerText,
})`);
check('El operador dice qué modelo está en la mesa', /La mesa muestra «brida DN50»/.test(opView.now), opView.now);
check('El operador marca el modelo proyectado y lo lista en Objetos', opView.current.join() === 'brida DN50' && /El modelo/.test(opView.objects));
await op.shot(join(OUT, 'operador-modelos.png'));

// ---------- Pesado: cuánto tarda la mesa en dibujar ----------
await clickOn('nudo pesado', 'show');
await mesa.front();
await modelState('nudo pesado');
const cost = await mesa.evaluate(`(() => {
  const { s } = __m; const c = document.getElementById('scene'); const g = document.createElement('canvas').getContext('2d');
  g.canvas.width = c.width; g.canvas.height = c.height;
  // Dibujar y leer la imagen obliga a esperar a la tarjeta gráfica: mide el cuadro completo.
  const frame = () => { const t0 = performance.now(); for (let i = 0; i < 60; i++) { __m.run(1); g.drawImage(c, 0, 0); g.getImageData(0, 0, 1, 1); } return (performance.now() - t0) / 60; };
  frame(); const heavy = frame();
  return { heavy, lit: __m.light(0.5, 0.47).lit };
})()`);
check('El nudo pesado (sin cantos) se ve gracias al brillo de contorno', cost.lit > 500, `${cost.lit} pixeles`);

// ---------- Recargar, cambiar, quitar ----------
await mesa.evaluate(`setTimeout(() => location.reload(), 50)`);
await sleep(2500);
const reloaded = await modelState('nudo pesado');
check('Al recargar la mesa vuelve a poner el modelo', reloaded.model?.name === 'nudo pesado' && reloaded.ids.length === 4);

await op.front();
await sleep(1500);
await clickOn('piramide', 'show');
await mesa.front();
const switched = await modelState('piramide');
await mesa.evaluate(`document.getElementById('start-window').click()`);
await sleep(300);
const cheap = await mesa.evaluate(`(() => {
  const c = document.getElementById('scene'); const g = document.createElement('canvas').getContext('2d');
  g.canvas.width = c.width; g.canvas.height = c.height;
  const frame = () => { const t0 = performance.now(); for (let i = 0; i < 60; i++) { window.__stark.step(); g.drawImage(c, 0, 0); g.getImageData(0, 0, 1, 1); } return (performance.now() - t0) / 60; };
  frame(); return frame();
})()`);
check('Cambia a otro modelo (OBJ)', switched.model?.name === 'piramide' && switched.ids.length === 4);
console.log(`     Cuadro completo de la mesa: ${cost.heavy.toFixed(1)} ms con el nudo de 300,000 triángulos, ${cheap.toFixed(1)} ms con la pirámide`);
check('Con 300,000 triángulos la mesa sigue a más de 30 cuadros por segundo', cost.heavy < 33, `${cost.heavy.toFixed(1)} ms por cuadro`);

await op.front();
await op.evaluate(`document.getElementById('btn-model-off').click()`);
await mesa.front();
const off = await mesa.evaluate(`(async () => {
  ${WAIT}
  const s = window.__stark;
  await wait(() => s.app.model === null);
  s.step();
  return { ids: s.objects.list.map((o) => o.id) };
})()`);
check('«Quitar de la mesa» deja solo el cubo, el plano y el Mauser', JSON.stringify(off.ids) === '["cubo","plano","mauser"]', off.ids.join(', '));

await op.front();
const cleaned = await op.evaluate(`(async () => {
  ${WAIT}
  for (const sel of ['#models', '#images']) {
    for (const li of [...document.querySelectorAll(sel + ' .image')]) {
      const name = li.querySelector('strong').textContent;
      li.querySelector('[data-act=remove]').click();
      await wait(() => ![...document.querySelectorAll(sel + ' .image strong')].some((e) => e.textContent === name));
    }
  }
  const m = await import('/aplicacion/carga-imagenes/modelos.js');
  const i = await import('/aplicacion/carga-imagenes/imagenes.js');
  return { models: (await m.listModels()).length, images: (await i.listImages()).length, id: m.modelId() };
})()`);
check('Quitar los borra de la lista y del navegador', cleaned.models === 0 && cleaned.images === 0 && cleaned.id === null, JSON.stringify(cleaned));

check('Sin errores en la consola', realErrors([...mesa.logs, ...op.logs]).length === 0, realErrors([...mesa.logs, ...op.logs]).join(' | '));
finish();
