/*
  STARK: el menú (index.html).
  - «Abrir la escena» abre escena.html como ventana aparte; si ya está abierta, la trae al frente.
  - Lo que la galería pone en el plano (evento «stark:plan») se manda a la escena y se guarda en este
    navegador, para que la escena lo recupere aunque se abra después o sola.
  - Lo que la escena cuenta de cada mano llena window.starkManos, que lee brain.js.
  Las dos ventanas hablan por BroadcastChannel (mismo sitio, mismo navegador).
*/
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  // Nombre de esta ventana: el enlace «Menú» de la escena apunta aquí.
  window.name = 'stark-menu';

  // ---------- Manos que ve la escena (para brain.js) ----------
  const asleep = () => ({ vis: 0, pinching: false, holding: null, pinchPoint: [0, 0] });
  const manos = { L: asleep(), R: asleep() };
  window.starkManos = manos;
  const sleepHands = () => { Object.assign(manos.L, asleep()); Object.assign(manos.R, asleep()); };

  // ---------- Avisos ----------
  const srStatus = $('sr-status');
  let announceTimer = 0;
  function announce(text) {
    clearTimeout(announceTimer);
    srStatus.textContent = '';
    announceTimer = setTimeout(() => { srStatus.textContent = text; }, 60);
  }

  // ---------- Estado de la escena ----------
  const tileScene = $('btn-escena');
  const sceneTitle = $('escena-titulo');
  const sceneState = $('escena-estado');
  const mindNote = $('mind-note');
  let open = false;
  let sceneMode = 'demo';
  let lastSeen = 0;

  function setOpen(next, mode = sceneMode) {
    // Tras un error al abrir, quien usa lector de pantalla también se entera de que ya abrió.
    if (next && sceneState.dataset.state === 'error') announce('La escena se abrió en otra ventana.');
    open = next;
    if (open) clearTimeout(openTimer);
    sceneMode = mode;
    sceneTitle.textContent = open ? 'Ir a la escena' : 'Abrir la escena';
    sceneState.dataset.state = open ? 'open' : 'closed';
    sceneState.textContent = !open ? 'Cerrada'
      : mode === 'manual' ? 'Abierta en otra ventana, en modo manual'
        : 'Abierta en otra ventana, en la demo guiada';
    mindNote.hidden = open;
    if (!open) sleepHands();
  }

  // ---------- Abrir la escena ----------
  let sceneWin = null;
  const features = () => {
    const sw = window.screen.availWidth || 1440, sh = window.screen.availHeight || 900;
    const w = Math.min(1600, Math.round(sw * 0.86)), h = Math.min(1000, Math.round(sh * 0.86));
    return `popup,width=${w},height=${h},left=${Math.round((sw - w) / 2)},top=${Math.round((sh - h) / 2)}`;
  };

  tileScene.addEventListener('click', (e) => {
    // Con Ctrl, Mayús o el botón del medio, el navegador hace lo de siempre (pestaña nueva).
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    // Si la escena está hablando por el canal, solo se trae al frente, sin recargarla. Si no, se carga
    // de nuevo en la ventana «stark-escena»: así se recupera también una ventana que quedó en una
    // página de error (por ejemplo, porque el servidor estaba apagado cuando se abrió).
    const alive = open && performance.now() - lastSeen < 4000;
    let w = null;
    try {
      w = alive && sceneWin && !sceneWin.closed ? sceneWin
        : window.open(alive ? '' : tileScene.href, 'stark-escena', features());
    } catch { w = null; }
    if (!w) return;   // el navegador bloqueó la ventana: el enlace la abre en otra pestaña
    e.preventDefault();
    if (alive) {
      // Viva pero en otra pestaña: window.open('') creó una ventana vacía, y ahí se carga la escena.
      let blank = false;
      try { blank = w.location.href === 'about:blank'; } catch { /* es otra página: se deja */ }
      if (blank) w.location.href = tileScene.href;
    }
    sceneWin = w;
    w.focus();
    if (!alive) watchOpening();
  });

  // Si la escena no avisa que abrió, el acceso dice por qué, en vez de dejar solo la ventana en error.
  let openTimer = 0;
  function watchOpening() {
    if (!channel) return;   // sin canal, la escena nunca avisaría
    clearTimeout(openTimer);
    sceneState.dataset.state = 'opening';
    sceneState.textContent = 'Abriendo…';
    openTimer = setTimeout(async () => {
      if (open) return;
      let up = false;
      try { up = (await fetch(tileScene.href, { method: 'HEAD', cache: 'no-store' })).ok; } catch { /* apagado */ }
      if (open) return;
      sceneState.dataset.state = 'error';
      sceneState.textContent = up
        ? 'La escena no respondió. Vuelve a intentarlo.'
        : 'No se pudo abrir: el servidor de STARK está apagado. Enciéndelo y vuelve a intentarlo.';
      announce(sceneState.textContent);
    }, 6000);
  }

  // ---------- Lo que se proyecta en el plano ----------
  // El dibujo llega como canvas (o nada, para el plano de ejemplo); a la otra ventana se manda como archivo.
  const blobs = new Map();
  let plan = { tipo: 'plano', id: 'ejemplo', name: 'Plano de ejemplo', blob: null };
  let planSeq = 0;

  const toBlob = (c) => new Promise((resolve) => {
    try { c.toBlob((b) => resolve(b), 'image/webp', 0.92); } catch { resolve(null); }
  });

  function savePlan(p) {
    try {
      const req = indexedDB.open('stark-escena', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('plano');
      req.onsuccess = () => {
        const db = req.result;
        const t = db.transaction('plano', 'readwrite');
        t.objectStore('plano').put({ id: p.id, name: p.name, blob: p.blob }, 'actual');
        t.oncomplete = () => db.close();
        t.onerror = () => db.close();
      };
    } catch { /* sin IndexedDB: la escena lo recibe igual si está abierta */ }
  }

  document.addEventListener('stark:plan', async (e) => {
    const d = e.detail || {};
    const seq = ++planSeq;
    // Aquí está la persona que eligió la imagen: el aviso va en esta ventana.
    if (!d.silent) announce(`En el plano: ${d.name}.`);
    let blob = null;
    if (d.image) {
      blob = blobs.get(d.id) || await toBlob(d.image);
      if (blob) blobs.set(d.id, blob);
    }
    if (seq !== planSeq) return;
    plan = { tipo: 'plano', id: d.id, name: d.name, blob };
    savePlan(plan);
    post(plan);
  });

  // ---------- Canal con la escena ----------
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('stark-interfaz') : null;
  function post(msg) { if (channel) { try { channel.postMessage(msg); } catch { /* nada */ } } }

  if (!channel) {
    mindNote.textContent = 'Este navegador no conecta las dos ventanas: lo que percibe STARK se ve solo en la escena.';
  } else {
    channel.addEventListener('message', (e) => {
      const m = e.data || {};
      if (m.tipo === 'escena-abierta') {
        lastSeen = performance.now();
        setOpen(true, m.modo);
        post(plan);   // siempre: así la escena sabe que el menú está y no usa lo guardado
      } else if (m.tipo === 'manos') {
        lastSeen = performance.now();
        if (!open || m.modo !== sceneMode) setOpen(true, m.modo);
        Object.assign(manos.L, m.L);
        Object.assign(manos.R, m.R);
      } else if (m.tipo === 'escena-cerrada') {
        setOpen(false);
      }
    });
    // Si la escena deja de hablar (se cerró sin avisar), las manos se apagan; la escena manda algo cada segundo.
    setInterval(() => { if (open && performance.now() - lastSeen > 4000) sleepHands(); }, 1000);
    post({ tipo: 'hola' });
  }
  setOpen(false);

  // ---------- App principal: solo existe si la maqueta corre desde el repositorio ----------
  const appTile = $('btn-app');
  fetch(appTile.href, { method: 'HEAD', cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); })
    .catch(() => {
      appTile.removeAttribute('href');
      appTile.setAttribute('aria-disabled', 'true');
      appTile.classList.add('is-unavailable');
      $('app-desc').textContent = 'Disponible cuando STARK corre desde el repositorio, con servidor.py.';
      $('app-foot').hidden = true;
    });
})();
