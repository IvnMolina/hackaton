/*
  STARK: lo que la ventana de la escena agrega alrededor de app.js.
  - Le cuenta al menú (index.html) qué hace cada mano, para «Lo que percibe STARK».
  - Recibe del menú lo que se proyecta en el plano y se lo pasa a app.js con el evento «stark:plan».
  - Panel de gestos y detalles, y pantalla completa.
  Las dos ventanas hablan por BroadcastChannel (mismo sitio, mismo navegador). No toca la simulación:
  solo lee window.__stark y manda el mismo evento que antes mandaba la galería.
*/
(() => {
  'use strict';

  const stark = window.__stark;
  if (!stark) return;
  const { app, hands } = stark;
  const $ = (id) => document.getElementById(id);

  // ---------- Panel de gestos y detalles ----------
  const drawer = $('panel-detalles');
  const btnDrawer = $('btn-detalles');
  function setDrawer(open, refocus = true) {
    drawer.hidden = !open;
    btnDrawer.setAttribute('aria-expanded', String(open));
    if (open) $('drawer-title').focus();
    else if (refocus) btnDrawer.focus();
  }
  btnDrawer.addEventListener('click', () => setDrawer(drawer.hidden));
  $('btn-detalles-cerrar').addEventListener('click', () => setDrawer(false));
  drawer.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); setDrawer(false); } });

  // ---------- Pantalla completa (solo si el navegador la permite) ----------
  const btnFull = $('btn-pantalla');
  const root = document.documentElement;
  if (document.fullscreenEnabled && root.requestFullscreen) {
    btnFull.hidden = false;
    const label = () => { btnFull.textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa'; };
    btnFull.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else root.requestFullscreen().catch(() => {});
    });
    document.addEventListener('fullscreenchange', label);
    label();
  }

  // ---------- Lo que se proyecta en el plano ----------
  let planId = 'ejemplo';
  let planSeq = 0;   // si llegan dos cambios seguidos, gana el último
  let menuSpoke = false;   // si el menú ya dijo qué va en el plano, lo guardado no cuenta

  async function decode(blob) {
    if ('createImageBitmap' in window) return createImageBitmap(blob);
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { URL.revokeObjectURL(url); }
  }

  // El menú anuncia el cambio (ahí está la persona que lo pidió); aquí entra en silencio.
  async function showPlan(p) {
    if (!p || p.id === planId) return;
    const seq = ++planSeq;
    let image = null;
    if (p.blob) { try { image = await decode(p.blob); } catch { image = null; } }
    if (seq !== planSeq) return;
    planId = p.id;
    document.dispatchEvent(new CustomEvent('stark:plan', { detail: { id: p.id, name: p.name, image, silent: true } }));
  }

  // Si la escena se abre sin el menú, recupera lo último que se proyectó (lo guarda el menú en este navegador).
  function restoreSaved() {
    try {
      const req = indexedDB.open('stark-escena', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('plano');
      req.onsuccess = () => {
        const db = req.result;
        const get = db.transaction('plano', 'readonly').objectStore('plano').get('actual');
        get.onsuccess = () => { if (!menuSpoke && get.result) showPlan(get.result); db.close(); };
        get.onerror = () => db.close();
      };
    } catch { /* sin IndexedDB: se queda el plano de ejemplo */ }
  }
  restoreSaved();

  // ---------- Canal con el menú ----------
  if (!('BroadcastChannel' in window)) return;
  const channel = new BroadcastChannel('stark-interfaz');
  const post = (msg) => { try { channel.postMessage(msg); } catch { /* ventana cerrándose */ } };
  const hello = () => post({ tipo: 'escena-abierta', modo: app.mode, plano: planId });

  channel.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.tipo === 'hola') hello();
    else if (m.tipo === 'plano') { menuSpoke = true; showPlan(m); }
  });

  // Cada mano, resumida: lo que necesita el racimo de esferas del menú. Diez veces por segundo como mucho,
  // y solo si cambió algo (o cada segundo, para que el menú sepa que la escena sigue ahí).
  const pick = (h) => ({
    vis: h.vis,
    pinching: !!h.pinching,
    holding: h.holding ? { art: h.holding.art } : null,
    pinchPoint: h.pinchPoint ? [h.pinchPoint[0], h.pinchPoint[1]] : [0, 0],
  });
  let lastSent = '', lastAt = 0;
  setInterval(() => {
    const msg = { tipo: 'manos', modo: app.mode, L: pick(hands.L), R: pick(hands.R) };
    const key = JSON.stringify(msg);
    const now = performance.now();
    if (key === lastSent && now - lastAt < 1000) return;
    lastSent = key;
    lastAt = now;
    post(msg);
  }, 100);

  window.addEventListener('pagehide', () => post({ tipo: 'escena-cerrada' }));
  window.addEventListener('pageshow', (e) => { if (e.persisted) hello(); });
  hello();
})();
