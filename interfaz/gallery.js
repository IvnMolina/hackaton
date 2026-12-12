/*
  STARK: «Mis imágenes». Ventana con las imágenes en espiral (o en lista);
  al elegir una se ve en grande y se puede proyectar en el plano.
  Las imágenes que agregas se guardan solo en este navegador (IndexedDB): no se suben a ningún lado
  y siguen ahí al recargar. Si el navegador no deja guardar, viven solo en la pestaña y se avisa.
  El cubo aparece como tarjeta, pero no se reemplaza: la demo lo necesita para agarrar, mover y girar.
  Avisa lo elegido con el evento «stark:plan»; menu.js lo lleva a la ventana de la escena (app.js).
  No toca la simulación.
*/
(() => {
  'use strict';

  const dlg = document.getElementById('gallery');
  const btnOpen = document.getElementById('btn-gallery');
  if (!dlg || !btnOpen || typeof dlg.showModal !== 'function') return;
  const btnAdd = document.getElementById('btn-add');
  const btnChange = document.getElementById('btn-plan-change');
  const countEl = document.getElementById('img-count');

  const $ = (id) => document.getElementById(id);
  const stage = $('g-stage');
  const spiralEl = $('g-spiral');
  const listEl = $('g-list');
  const peek = $('g-peek');
  const msgEl = $('g-msg');
  const hintEl = $('g-hint');
  const fileInput = $('g-file');
  const detail = $('g-detail');
  const dImg = $('g-d-img');
  const dName = $('g-d-name');
  const dKind = $('g-d-kind');
  const dNote = $('g-d-note');
  const dProject = $('g-d-project');
  const dBack = $('g-d-back');
  const dRemove = $('g-d-remove');
  const dError = $('g-d-error');
  const REMOVE_TEXT = dRemove.textContent;
  const railThumb = $('plan-thumb');
  const railName = $('plan-name');
  const viewBtns = [...dlg.querySelectorAll('[data-gview]')];

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = window.matchMedia('(pointer: coarse)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---------- Planos de ejemplo (dibujados aquí, con fondo transparente: se ven como luz proyectada) ----------
  const HOLO = '134,196,214';
  const ink = (a) => `rgba(${HOLO},${a})`;
  const FONT = '"Bricolage Grotesque", system-ui, sans-serif';

  function sheet(draw) {
    const c = document.createElement('canvas');
    c.width = 960; c.height = 600;
    const g = c.getContext('2d');
    g.lineCap = 'round';
    g.lineJoin = 'round';
    draw(g, c.width, c.height);
    return c;
  }

  function grid(g, W, H, cols, rows, a) {
    g.strokeStyle = ink(a);
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 1; i < cols; i++) { const x = (W * i) / cols; g.moveTo(x, 0); g.lineTo(x, H); }
    for (let i = 1; i < rows; i++) { const y = (H * i) / rows; g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
  }

  function dim(g, x1, y1, x2, y2, label, size = 30) {
    const tick = 14;
    const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1);
    g.strokeStyle = ink(0.6);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x1, y1); g.lineTo(x2, y2);
    if (vertical) { g.moveTo(x1 - tick, y1); g.lineTo(x1 + tick, y1); g.moveTo(x2 - tick, y2); g.lineTo(x2 + tick, y2); }
    else { g.moveTo(x1, y1 - tick); g.lineTo(x1, y1 + tick); g.moveTo(x2, y2 - tick); g.lineTo(x2, y2 + tick); }
    g.stroke();
    g.fillStyle = ink(0.9);
    g.font = `500 ${size}px ${FONT}`;
    g.textAlign = 'center';
    if (vertical) {
      g.save(); g.translate(x1 - 22, (y1 + y2) / 2); g.rotate(-Math.PI / 2); g.fillText(label, 0, 0); g.restore();
    } else {
      g.fillText(label, (x1 + x2) / 2, y1 - 22);
    }
  }

  // El mismo plano que la escena dibuja por defecto: pieza con dos barrenos y su cota.
  function drawExample(g, W, H) {
    grid(g, W, H, 10, 6, 0.14);
    g.save();
    g.translate(W / 2, H / 2);
    g.strokeStyle = ink(0.9);
    g.lineWidth = 6;
    const pw = W * 0.56, ph = H * 0.34, r = 40;
    g.beginPath();
    g.roundRect(-pw / 2, -ph / 2, pw, ph, r);
    g.stroke();
    g.beginPath(); g.arc(-pw * 0.28, 0, ph * 0.18, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(pw * 0.28, 0, ph * 0.18, 0, Math.PI * 2); g.stroke();
    g.setLineDash([30, 14, 4, 14]);
    g.strokeStyle = ink(0.5);
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(-pw / 2 - 40, 0); g.lineTo(pw / 2 + 40, 0); g.stroke();
    g.setLineDash([]);
    const cy = ph / 2 + H * 0.12;
    dim(g, -pw / 2, cy, pw / 2, cy, '', 0);
    g.fillStyle = ink(0.9);
    g.font = `500 44px ${FONT}`;
    g.textAlign = 'center';
    g.fillText('120 mm', 0, cy + 62);
    g.restore();
  }

  function drawFloorPlan(g, W, H) {
    grid(g, W, H, 16, 10, 0.08);
    const L = 150, T = 110, R = 830, B = 520;
    g.strokeStyle = ink(0.95);
    g.lineWidth = 12;
    g.lineCap = 'square';
    g.beginPath();
    g.rect(L, T, R - L, B - T);
    // Muros interiores, con huecos para las puertas.
    const walls = [[500, T, 500, 230], [L, 310, 270, 310], [350, 310, 690, 310], [760, 310, R, 310], [570, 310, 570, B]];
    for (const [x1, y1, x2, y2] of walls) { g.moveTo(x1, y1); g.lineTo(x2, y2); }
    g.stroke();
    // Ventanas en el muro de arriba.
    g.lineCap = 'butt';
    for (const [x1, x2] of [[210, 400], [600, 760]]) {
      g.clearRect(x1, T - 8, x2 - x1, 16);
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(x1, T - 6); g.lineTo(x2, T - 6); g.moveTo(x1, T + 6); g.lineTo(x2, T + 6); g.stroke();
    }
    // Puertas: hoja y recorrido.
    g.strokeStyle = ink(0.7);
    g.lineWidth = 3;
    for (const [x, y, r, a0, a1, lx, ly] of [
      [270, 310, 80, 0, Math.PI / 2, 270, 390],
      [690, 310, 70, 0, Math.PI / 2, 690, 380],
      [500, 230, 80, Math.PI / 2, Math.PI, 420, 230],
    ]) {
      g.beginPath(); g.arc(x, y, r, a0, a1); g.stroke();
      g.beginPath(); g.moveTo(x, y); g.lineTo(lx, ly); g.stroke();
    }
    g.lineCap = 'round';
    g.textAlign = 'center';
    for (const [name, area, x, y] of [['Sala', '21 m²', 325, 200], ['Cocina', '12 m²', 665, 200], ['Recámara', '16 m²', 360, 430], ['Baño', '6 m²', 700, 430]]) {
      g.fillStyle = ink(0.95);
      g.font = `600 34px ${FONT}`;
      g.fillText(name, x, y);
      g.fillStyle = ink(0.6);
      g.font = `500 24px ${FONT}`;
      g.fillText(area, x, y + 34);
    }
    dim(g, L, 62, R, 62, '8,40 m', 28);
    dim(g, 96, T, 96, B, '4,90 m', 28);
  }

  function drawBracket(g, W, H) {
    grid(g, W, H, 16, 10, 0.08);
    g.strokeStyle = ink(0.95);
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(250, 130); g.lineTo(350, 130); g.lineTo(350, 360);
    g.quadraticCurveTo(350, 380, 370, 380);
    g.lineTo(740, 380); g.lineTo(740, 470); g.lineTo(250, 470); g.closePath();
    g.stroke();
    const holes = [[300, 200], [300, 300], [500, 425], [660, 425]];
    for (const [x, y] of holes) { g.beginPath(); g.arc(x, y, 20, 0, Math.PI * 2); g.stroke(); }
    g.setLineDash([24, 10, 4, 10]);
    g.strokeStyle = ink(0.45);
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(300, 110); g.lineTo(300, 490);
    g.moveTo(230, 425); g.lineTo(760, 425);
    g.stroke();
    g.setLineDash([]);
    dim(g, 250, 540, 740, 540, '100', 30);
    dim(g, 190, 130, 190, 470, '64', 30);
    dim(g, 800, 380, 800, 470, '18', 26);
    // Llamada al barreno
    g.strokeStyle = ink(0.7);
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(674, 411); g.lineTo(740, 300); g.lineTo(800, 300); g.stroke();
    g.fillStyle = ink(0.95);
    g.font = `600 30px ${FONT}`;
    g.textAlign = 'left';
    g.fillText('4 × Ø 8', 750, 290);
  }

  function drawCube(g, W, H) {
    const rotX = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
    const rotY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };
    const v = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push(rotY(rotX([x, y, z], 0.55), 0.65));
    const s = 150;
    const P = v.map((p) => [W / 2 + p[0] * s, H / 2 + p[1] * s, p[2]]);
    const edges = [];
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) { const d = i ^ j; if (d === 1 || d === 2 || d === 4) edges.push([i, j]); }
    const back = P.reduce((m, p, i) => (p[2] < P[m][2] ? i : m), 0);
    for (const [i, j] of edges) {
      const hidden = i === back || j === back;
      g.setLineDash(hidden ? [14, 12] : []);
      g.strokeStyle = ink(hidden ? 0.4 : 0.95);
      g.lineWidth = hidden ? 3 : 6;
      g.beginPath(); g.moveTo(P[i][0], P[i][1]); g.lineTo(P[j][0], P[j][1]); g.stroke();
    }
    g.setLineDash([]);
  }

  // ---------- Contenido ----------
  // kind: 'carga' (imagen que agregaste), 'ejemplo' (plano incluido), '3d' (el cubo: no se reemplaza).
  // Orden: primero las tuyas (la más nueva primero), luego los planos incluidos y al final el cubo.
  const items = [];
  let activeId = 'ejemplo';
  let ready = false;
  let persist = false;   // ¿se pueden guardar en este navegador?

  function buildExamples() {
    const make = (draw) => { const c = sheet(draw); return { canvas: c, url: c.toDataURL('image/png') }; };
    const ex = make(drawExample), planta = make(drawFloorPlan), soporte = make(drawBracket), cubo = make(drawCube);
    items.push(
      { id: 'ejemplo', kind: 'ejemplo', name: 'Plano de ejemplo', kindText: 'Plano incluido',
        note: 'Una pieza con dos barrenos y su medida. Es lo que la demo proyecta si no eliges otra cosa.',
        thumb: ex.url, image: null },
      { id: 'planta', kind: 'ejemplo', name: 'Planta de un departamento', kindText: 'Plano incluido',
        note: 'Un plano de arquitectura con cuatro espacios y sus medidas.',
        thumb: planta.url, image: planta.canvas },
      { id: 'soporte', kind: 'ejemplo', name: 'Soporte con cotas', kindText: 'Plano incluido',
        note: 'Un plano de taller: un soporte en L con cuatro barrenos.',
        thumb: soporte.url, image: soporte.canvas },
      { id: 'cubo', kind: '3d', name: 'Cubo', kindText: 'Objeto 3D',
        note: 'El cubo siempre está sobre la mesa: la demo lo usa para agarrar, mover y girar. Lo que eliges aquí se proyecta en el plano.',
        thumb: cubo.url, image: null },
    );
  }

  const byId = (id) => items.find((it) => it.id === id);
  const isPhoto = (it) => it.kind === 'carga';
  const uploads = () => items.filter(isPhoto);

  const NOTE_SAVED = 'Guardada solo en este navegador: no se sube a ningún lado y sigue aquí aunque recargues la página.';
  const NOTE_TAB = 'Está solo en esta pestaña: no se sube a ningún lado y se pierde si recargas la página.';

  function niceName(fileName) {
    const base = fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    const name = base || 'Imagen sin nombre';
    return name.length > 48 ? `${name.slice(0, 47).trimEnd()}…` : name;
  }

  const newId = () => `carga-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  function upload(id, name, blob, saved) {
    return { id, kind: 'carga', name, kindText: 'Imagen que agregaste', note: saved ? NOTE_SAVED : NOTE_TAB,
      thumb: URL.createObjectURL(blob), image: null, blob };
  }

  // La imagen se reduce a 1600 px como máximo: se guarda más liviana y dibujarla en cada cuadro sale barato.
  async function decodeToCanvas(src) {
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    await img.decode();
    const w0 = img.naturalWidth || 1200, h0 = img.naturalHeight || 800;
    const s = Math.min(1, 1600 / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * s));
    c.height = Math.max(1, Math.round(h0 * s));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  const canvasBlob = (c) => new Promise((resolve, reject) => {
    // WebP guarda la transparencia de los planos; si el navegador no lo sabe escribir, entrega PNG.
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/webp', 0.9);
  });

  // ---------- Guardado en el navegador (IndexedDB) ----------
  const DB_NAME = 'stark-imagenes', STORE = 'imagenes', ACTIVE_KEY = 'stark-en-el-plano';
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
          req.onblocked = () => resolve(null);
        } catch { resolve(null); }
      });
    }
    return dbPromise;
  }

  async function store(mode, fn) {
    const db = await openDb();
    if (!db) throw new Error('sin IndexedDB');
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  function remember(key, value) {
    try { localStorage.setItem(key, value); } catch { /* sin almacenamiento: no pasa nada */ }
  }
  function recall(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  async function loadSaved() {
    persist = !!(await openDb());
    if (!persist) return [];
    let recs = [];
    try { recs = (await store('readonly', (s) => s.getAll())) || []; } catch { return []; }
    recs.sort((a, b) => b.added - a.added);
    const out = [];
    for (const r of recs) {
      if (!(r && r.blob)) continue;
      const it = upload(r.id, r.name, r.blob, true);
      try { it.image = await decodeToCanvas(it.thumb); out.push(it); } catch { URL.revokeObjectURL(it.thumb); }
    }
    return out;
  }

  // ---------- Agregar imágenes ----------
  async function addFiles(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return 0;
    const images = files.filter((f) => /^image\//.test(f.type));
    const pdfs = files.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)).length;
    const other = files.length - images.length - pdfs;
    const added = [];
    let failed = 0, unsaved = 0;
    const batch = Date.now();
    for (const [n, f] of images.entries()) {
      const src = URL.createObjectURL(f);
      try {
        const c = await decodeToCanvas(src);
        const blob = await canvasBlob(c);
        const id = newId();
        let saved = false;
        if (persist) {
          // La primera del lote queda primero también después de recargar.
          try { await store('readwrite', (s) => s.put({ id, name: niceName(f.name), blob, added: batch - n })); saved = true; }
          catch { unsaved += 1; }
        }
        const it = upload(id, niceName(f.name), blob, saved);
        it.image = c;
        added.push(it);
      } catch { failed += 1; }
      finally { URL.revokeObjectURL(src); }
    }
    items.unshift(...added);
    const parts = [];
    if (added.length === 1) parts.push(`Se agregó «${added[0].name}». Elígela para proyectarla.`);
    else if (added.length > 1) parts.push(`Se agregaron ${added.length} imágenes. Elige una para proyectarla.`);
    if (failed) parts.push(failed === 1 ? 'Una imagen no se pudo abrir.' : `${failed} imágenes no se pudieron abrir.`);
    if (unsaved) parts.push('El navegador no dejó guardar todas: las que no se guardaron se pierden al recargar.');
    else if (added.length && !persist) parts.push('Este navegador no deja guardarlas: se pierden al recargar.');
    if (pdfs) parts.push('Los PDF todavía no se pueden mostrar: exporta el plano como PNG o JPG.');
    if (other) parts.push('Solo se aceptan imágenes PNG, JPG, WebP, GIF o SVG.');
    say(parts.join(' '));
    updateCount();
    return added.length;
  }

  function updateCount() {
    if (!countEl) return;
    const n = uploads().length;
    countEl.textContent = String(n);
    countEl.hidden = n === 0;
  }

  // ---------- Dibujo de la ventana ----------
  let view = 'spiral';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function render() {
    spiralEl.replaceChildren();
    listEl.replaceChildren();
    items.forEach((it, i) => {
      const active = it.id === activeId;
      // Espiral
      const li = el('li', 'g-item');
      const card = el('button', `g-card ${isPhoto(it) ? 'is-photo' : 'is-drawing'}${active ? ' is-active' : ''}`);
      card.type = 'button';
      card.dataset.index = String(i);
      const img = el('img');
      img.src = it.thumb;
      img.alt = '';
      img.draggable = false;
      card.append(img, el('span', 'g-label', it.name), el('span', 'sr-only', `, ${it.kindText}${active ? ', en el plano' : ''}`));
      li.append(card);
      spiralEl.append(li);
      // Lista
      const row = el('li');
      const b = el('button', 'g-row');
      b.type = 'button';
      b.dataset.index = String(i);
      b.append(el('span', 'g-row-name', it.name));
      if (active) b.append(el('span', 'g-row-tag', 'En el plano'));
      else if (isPhoto(it)) b.append(el('span', 'g-row-tag is-mine', 'Tuya'));
      b.append(el('span', 'sr-only', `, ${it.kindText}`));
      row.append(b);
      listEl.append(row);
    });
    // Tarjeta para agregar, al final de la espiral.
    const li = el('li', 'g-item');
    const up = el('button', 'g-card is-upload');
    up.type = 'button';
    up.dataset.action = 'upload';
    up.append(el('span', 'g-up-plus', '+'), el('span', 'g-up-title', 'Agregar imágenes'), el('span', 'g-up-desc', 'PNG, JPG, WebP, GIF o SVG'));
    up.firstChild.setAttribute('aria-hidden', 'true');
    li.append(up);
    spiralEl.append(li);
    target = clamp(target, 0, spiralEl.children.length - 1);
    pos = clamp(pos, -3, spiralEl.children.length - 1);
    layout();
  }

  // ---------- Espiral ----------
  const STEP = 0.6;   // radianes entre tarjetas
  let pos = 0, target = 0, raf = 0;

  function layout() {
    const lis = spiralEl.children;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const R = Math.min(sw * 0.3, 520);
    const DY = Math.min(sh * 0.14, 120);
    for (let i = 0; i < lis.length; i++) {
      const rel = i - pos, a = rel * STEP;
      const front = Math.cos(a);
      const far = Math.abs(a) > 2.2;
      const s = lis[i].style;
      s.transform = `translate3d(${(Math.sin(a) * R).toFixed(1)}px, ${(-rel * DY).toFixed(1)}px, ${((front - 1) * R).toFixed(1)}px) rotateY(${(a * 28).toFixed(2)}deg)`;
      s.opacity = far ? '0' : (0.22 + 0.78 * Math.max(0, front)).toFixed(3);
      s.zIndex = String(500 + Math.round(front * 100));
      lis[i].classList.toggle('is-far', far);
      lis[i].classList.toggle('is-front', Math.abs(rel) < 0.5);
    }
  }

  function tick() {
    raf = 0;
    const d = target - pos;
    if (reduce.matches || Math.abs(d) < 0.002) pos = target;
    else pos += d * 0.16;
    layout();
    if (pos !== target) raf = requestAnimationFrame(tick);
  }

  function go(t) {
    target = clamp(t, 0, spiralEl.children.length - 1);
    if (!raf) raf = requestAnimationFrame(tick);
  }

  let snapTimer = 0;
  const snapSoon = () => { clearTimeout(snapTimer); snapTimer = setTimeout(() => go(Math.round(target)), 180); };

  stage.addEventListener('wheel', (e) => {
    if (view !== 'spiral' || !detail.hidden) return;
    e.preventDefault();
    const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    go(target + (raw * (e.deltaMode === 1 ? 16 : 1)) / 260);
    snapSoon();
  }, { passive: false });

  // Arrastrar recorre la espiral; un arrastre no cuenta como clic sobre la tarjeta.
  let drag = null, swallowClick = false;
  spiralEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, start: target, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 6) drag.moved = true;
    if (drag.moved) go(drag.start - dx / 170);
  });
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    if (drag.moved) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 0); go(Math.round(target)); }
    drag = null;
  });

  spiralEl.addEventListener('focusin', (e) => {
    const li = e.target.closest('.g-item');
    if (li) go([...spiralEl.children].indexOf(li));
  });

  function moveFocus(container, e) {
    const btns = [...container.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    let next = null;
    if (step) next = clamp(i + (container === spiralEl && (e.key === 'ArrowUp' || e.key === 'ArrowDown') ? -step : step), 0, btns.length - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = btns.length - 1;
    if (next == null) return;
    e.preventDefault();
    btns[next].focus({ preventScroll: true });
  }
  spiralEl.addEventListener('keydown', (e) => moveFocus(spiralEl, e));
  listEl.addEventListener('keydown', (e) => moveFocus(listEl, e));

  function onPick(e) {
    const b = e.target.closest('button');
    if (!b || swallowClick) return;
    if (b.dataset.action === 'upload') { pickFiles(); return; }
    const it = items[Number(b.dataset.index)];
    if (it) openDetail(it);
  }
  spiralEl.addEventListener('click', onPick);
  listEl.addEventListener('click', onPick);

  // ---------- Lista: vista previa junto al nombre ----------
  function showPeek(b) {
    const it = items[Number(b.dataset.index)];
    if (!it || stage.clientWidth < 720) { peek.hidden = true; return; }
    peek.src = it.thumb;
    peek.classList.toggle('is-photo', isPhoto(it));
    const sr = stage.getBoundingClientRect(), r = b.getBoundingClientRect();
    const w = 240, h = 150;
    let x = r.right - sr.left + 28;
    if (x + w > sr.width - 16) x = r.left - sr.left - w - 28;
    peek.style.left = `${Math.max(16, x)}px`;
    peek.style.top = `${clamp(r.top - sr.top + r.height / 2 - h / 2, 8, sr.height - h - 8)}px`;
    peek.hidden = false;
  }
  listEl.addEventListener('pointerover', (e) => { const b = e.target.closest('.g-row'); if (b) showPeek(b); });
  listEl.addEventListener('focusin', (e) => { const b = e.target.closest('.g-row'); if (b) showPeek(b); });
  listEl.addEventListener('pointerleave', () => { peek.hidden = true; });
  listEl.addEventListener('focusout', (e) => { if (!listEl.contains(e.relatedTarget)) peek.hidden = true; });

  // ---------- Vista ----------
  function setView(v) {
    view = v;
    viewBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.gview === v)));
    spiralEl.hidden = v !== 'spiral';
    listEl.hidden = v !== 'list';
    peek.hidden = true;
    stage.classList.toggle('is-spiral', v === 'spiral');
    const touch = coarse.matches;
    hintEl.textContent = v === 'spiral'
      ? (touch ? 'Desliza para recorrer la espiral. Toca una imagen para verla en grande.'
        : 'Recorre la espiral con la rueda, arrastrando o con las flechas. Elige una imagen para verla en grande, o suelta aquí las tuyas.')
      : (touch ? 'Toca un nombre para ver la imagen.' : 'Elige un nombre para ver la imagen, o suelta aquí las tuyas.');
    if (v === 'spiral') layout();
  }
  viewBtns.forEach((b) => b.addEventListener('click', () => {
    const i = activeIndexFor();
    setView(b.dataset.gview);
    say('');
    if (view === 'list') listEl.querySelectorAll('.g-row')[i]?.focus({ preventScroll: false });
  }));

  function activeIndexFor() { return Math.max(0, items.findIndex((it) => it.id === activeId)); }

  function focusItem(i) {
    if (view === 'spiral') {
      const b = spiralEl.children[i]?.querySelector('button');
      if (b) { b.focus({ preventScroll: true }); go(i); }
    } else {
      listEl.querySelectorAll('.g-row')[i]?.focus();
    }
  }

  // ---------- Detalle ----------
  let detailItem = null;

  function openDetail(it) {
    detailItem = it;
    dImg.src = it.thumb;
    dImg.className = isPhoto(it) ? 'is-photo' : 'is-drawing';
    dName.textContent = it.name;
    dKind.textContent = it.kindText;
    dNote.textContent = it.note;
    const active = it.id === activeId;
    dProject.hidden = it.kind === '3d';
    dProject.disabled = active;
    dProject.textContent = active ? 'Ya está en el plano' : 'Proyectar en el plano';
    dRemove.hidden = it.kind !== 'carga';
    dRemove.disabled = false;
    dRemove.textContent = REMOVE_TEXT;
    dError.hidden = true;
    spiralEl.inert = true;
    listEl.inert = true;
    peek.hidden = true;
    detail.hidden = false;
    stage.classList.add('has-detail');
    (dProject.hidden || dProject.disabled ? dBack : dProject).focus();
  }

  function closeDetail(refocus = true) {
    if (detail.hidden) return;
    detail.hidden = true;
    stage.classList.remove('has-detail');
    spiralEl.inert = false;
    listEl.inert = false;
    const i = detailItem ? items.indexOf(detailItem) : -1;
    detailItem = null;
    if (refocus && i >= 0) focusItem(i);
  }

  function emitPlan(it, silent = false) {
    document.dispatchEvent(new CustomEvent('stark:plan', { detail: { id: it.id, name: it.name, image: it.image, silent } }));
  }

  function updateRail() {
    const it = byId(activeId);
    if (!it) return;
    railThumb.src = it.thumb;
    railThumb.dataset.kind = it.kind;
    railName.textContent = it.name;
  }

  function setActive(id) {
    activeId = id;
    remember(ACTIVE_KEY, id);
    updateRail();
  }

  dProject.addEventListener('click', () => {
    const it = detailItem;
    if (!it || it.kind === '3d') return;
    setActive(it.id);
    render();
    closeDetail(false);
    dlg.close();      // el foco vuelve al botón que abrió la ventana
    emitPlan(it);     // app.js lo anuncia; la ventana ya está cerrada, así que el aviso se oye
  });
  dBack.addEventListener('click', () => closeDetail());
  // Primero se borra del navegador y solo después se quita de la lista. Si el borrado falla, la imagen
  // se queda (volvería a aparecer al recargar), se avisa y el botón ofrece reintentar.
  let removing = false;
  dRemove.addEventListener('click', async () => {
    const it = detailItem;
    if (!it || it.kind !== 'carga' || removing) return;
    if (persist) {
      removing = true;
      dRemove.disabled = true;
      dRemove.textContent = 'Quitando…';
      dError.hidden = true;
      let saved = true;
      try { await store('readwrite', (s) => s.delete(it.id)); } catch { saved = false; }
      removing = false;
      dRemove.disabled = false;
      if (!saved) {
        const text = `No se pudo quitar «${it.name}» de este navegador: sigue guardada y volvería a aparecer al recargar. Vuelve a intentarlo.`;
        // Si mientras tanto se volvió a la lista o se abrió otra imagen, el aviso va a la línea de estado.
        if (detailItem === it) {
          dRemove.textContent = 'Reintentar';
          dError.textContent = text;
          dError.hidden = false;
          dRemove.focus();
        } else say(text);
        return;
      }
      if (detailItem === it) dRemove.textContent = REMOVE_TEXT;
    }
    const i = items.indexOf(it);
    if (i < 0) return;
    items.splice(i, 1);
    URL.revokeObjectURL(it.thumb);
    let text = `Quitaste «${it.name}» de tus imágenes.`;
    if (activeId === it.id) {
      setActive('ejemplo');
      emitPlan(byId('ejemplo'));
      text += ' En el plano vuelve el plano de ejemplo.';
    }
    // Si mientras tanto se abrió otra imagen, esa se deja abierta.
    const wasOpen = detailItem === it;
    if (wasOpen) { detailItem = null; closeDetail(false); }
    render();
    updateCount();
    say(text);
    if (wasOpen) focusItem(Math.min(i, items.length - 1));
  });

  // ---------- Abrir, cerrar ----------
  function say(text) { msgEl.textContent = text; }

  let opener = btnOpen;

  function openGallery(from, focusIndex) {
    if (!ready) return;
    opener = from || btnOpen;
    render();
    closeDetail(false);
    setView(view);
    const fresh = !dlg.open;
    if (fresh) {
      if (focusIndex == null && !uploads().length && !msgEl.textContent) say(coarse.matches
        ? 'Todavía no agregas imágenes. Usa «Agregar imágenes»; mientras, están los planos incluidos.'
        : 'Todavía no agregas imágenes. Usa «Agregar imágenes» o suéltalas aquí; mientras, están los planos incluidos.');
      dlg.showModal();
    }
    const i = focusIndex ?? activeIndexFor();
    target = i;
    // La única entrada animada: las tarjetas llegan girando hasta la elegida.
    if (fresh) pos = reduce.matches ? i : i - 2.5;
    layout();
    if (!raf) raf = requestAnimationFrame(tick);
    focusItem(i);
  }

  btnOpen.addEventListener('click', () => { say(''); openGallery(btnOpen); });
  btnChange?.addEventListener('click', () => { say(''); openGallery(btnChange); });

  $('g-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('cancel', (e) => {
    if (!detail.hidden) { e.preventDefault(); closeDetail(); }   // Escape primero cierra el detalle
  });
  dlg.addEventListener('close', () => {
    closeDetail(false);
    peek.hidden = true;
    (opener && opener.isConnected ? opener : btnOpen).focus();
  });

  // Agregar: desde la barra de la escena, desde la ventana o soltando archivos en cualquier parte.
  let addFrom = null;
  function pickFiles(from) {
    if (!ready) return;
    addFrom = from || null;
    fileInput.click();
  }
  async function addAndShow(files, from) {
    const wasOpen = dlg.open;
    if (wasOpen) closeDetail(false);
    const n = await addFiles(files);
    if (wasOpen) { render(); if (n) focusItem(0); }
    else openGallery(from || btnAdd || btnOpen, n ? 0 : undefined);
  }

  btnAdd?.addEventListener('click', () => pickFiles(btnAdd));
  $('g-upload').addEventListener('click', () => pickFiles(null));
  fileInput.addEventListener('change', () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    if (files.length) addAndShow(files, addFrom);
  });

  const veil = el('div', 'drop-veil', 'Suelta tus imágenes para agregarlas');
  veil.setAttribute('aria-hidden', 'true');
  veil.hidden = true;
  document.body.append(veil);

  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  let dragDepth = 0;
  const showDrop = (on) => {
    if (dlg.open) { dlg.classList.toggle('is-drop', on); veil.hidden = true; }
    else { veil.hidden = !on; dlg.classList.remove('is-drop'); }
  };
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e) || !ready) return; dragDepth += 1; showDrop(true); });
  window.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) showDrop(false); });
  // Sin esto el navegador abriría la imagen soltada en lugar de la página.
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    showDrop(false);
    if (ready) addAndShow(e.dataTransfer.files, btnAdd);
  });

  window.addEventListener('resize', () => { if (dlg.open && view === 'spiral') layout(); });

  // ---------- Arranque ----------
  // Los planos de ejemplo usan la tipografía de la página: se dibujan cuando ya cargó.
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  Promise.all([fontsReady, loadSaved()]).then(([, saved]) => {
    buildExamples();
    items.unshift(...saved);
    ready = true;
    const last = recall(ACTIVE_KEY);
    const it = last && byId(last);
    if (it && it.kind !== '3d') activeId = it.id;
    updateRail();
    updateCount();
    // Lo que estaba en el plano la última vez vuelve sin anunciarse.
    if (activeId !== 'ejemplo') emitPlan(byId(activeId), true);
  });
})();
