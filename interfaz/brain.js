/*
  STARK: «Lo que percibe STARK». Dos racimos de esferas, uno por mano.
  El izquierdo responde a la mano izquierda y el derecho a la derecha:
    sin mano      → apagado (gris), respira despacio
    mano a la vista → se enciende y se agita un poco
    pellizco      → se contrae
    sostiene algo → una onda lo recorre
  Solo lee el estado de las manos; no cambia nada en la simulación. En el menú, las manos llegan de la
  ventana de la escena (window.starkManos, lo llena menu.js); en la misma página, de window.__stark.
  Es decorativo para lectores de pantalla: el texto «Mano izquierda / Mano derecha» dice lo mismo.
*/
(() => {
  'use strict';

  const canvas = document.getElementById('mind');
  const hands = (window.__stark && window.__stark.hands) || window.starkManos;
  if (!canvas || !hands || !canvas.getContext) return;

  const ctx = canvas.getContext('2d');
  const stateEls = { L: document.getElementById('mind-L'), R: document.getElementById('mind-R') };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

  // ---------- Esferas pre-dibujadas: 4 colores × 6 niveles de encendido ----------
  const COLORS = [
    [80, 116, 240],    // azul
    [76, 210, 208],    // turquesa
    [82, 218, 146],    // verde
    [170, 238, 168],   // verde claro
  ];
  const ASLEEP = [196, 199, 207];   // gris claro: la mano no está
  const LEVELS = 6;
  const SPR = 96;

  // Esfera suave: brillo arriba a la izquierda y una orilla apenas más oscura,
  // para que el racimo se lea como volumen y no como manchas.
  function makeSprite(rgb) {
    const c = document.createElement('canvas');
    c.width = c.height = SPR;
    const g = c.getContext('2d');
    const r = SPR / 2 - 3;
    const lift = mix(rgb, [255, 255, 255], 0.5);
    const deep = mix(rgb, [40, 52, 96], 0.1);
    const grad = g.createRadialGradient(SPR / 2 - r * 0.3, SPR / 2 - r * 0.34, 0, SPR / 2, SPR / 2, r);
    grad.addColorStop(0, `rgb(${lift})`);
    grad.addColorStop(0.5, `rgb(${rgb})`);
    grad.addColorStop(0.88, `rgba(${deep},0.92)`);
    grad.addColorStop(1, `rgba(${deep},0)`);
    if ('filter' in g) g.filter = 'blur(1.2px)';
    g.fillStyle = grad;
    g.beginPath();
    g.arc(SPR / 2, SPR / 2, r, 0, Math.PI * 2);
    g.fill();
    return c;
  }

  const sprites = COLORS.map((rgb) => {
    const row = [];
    for (let k = 0; k < LEVELS; k++) row.push(makeSprite(mix(rgb, ASLEEP, 0.93 * (1 - k / (LEVELS - 1)))));
    return row;
  });

  // ---------- Racimos ----------
  // Puntos repartidos sobre una esfera (Fibonacci) más un núcleo para que no quede hueco.
  function cluster(side) {
    const pts = [];
    const shell = 104, core = 22;
    const golden = Math.PI * (3 - Math.sqrt(5));
    let seed = side > 0 ? 7 : 3;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const add = (x, y, z, rad) => {
      const facing = z + (rnd() - 0.5) * 0.35;
      // Izquierdo: centro azul-turquesa, orilla verde. Derecho: centro verde claro, orilla azul.
      let color;
      if (side < 0) color = facing > 0.72 ? 1 : facing > 0.15 ? 0 : (rnd() < 0.6 ? 2 : 3);
      else color = facing > 0.72 ? 3 : facing > 0.15 ? 2 : (rnd() < 0.7 ? 0 : 1);
      pts.push({ x, y, z, rad, color, phase: rnd() * Math.PI * 2, speed: 0.7 + rnd() * 0.6, size: 0.9 + rnd() * 0.22 });
    };
    for (let i = 0; i < shell; i++) {
      const y = 1 - (i / (shell - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = golden * i;
      add(Math.cos(th) * r, y, Math.sin(th) * r, 0.84);
    }
    for (let i = 0; i < core; i++) {
      const y = 1 - (i / (core - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = golden * i * 1.7;
      add(Math.cos(th) * r, y, Math.sin(th) * r, 0.46);
    }
    // Lo que la mano está haciendo, suavizado para que el racimo no salte.
    return { side, pts, on: 0, pinch: 0, hold: 0, lx: 0, ly: 0, order: pts.map((_, i) => i), zs: new Float32Array(pts.length) };
  }

  const groups = { L: cluster(-1), R: cluster(1) };

  function targetsFor(h) {
    const seen = h.vis > 0.5;
    const p = h.pinchPoint || [0, 0];
    return {
      on: seen ? 1 : 0,
      pinch: seen && h.pinching ? 1 : 0,
      hold: seen && h.holding ? 1 : 0,
      lx: seen ? clamp(p[0] / 0.7, -1, 1) : 0,
      ly: seen ? clamp(p[1] / 0.44, -1, 1) : 0,
    };
  }

  // ---------- Dibujo ----------
  let W = 0, H = 0, dpr = 1;

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    draw(lastT);
  }

  function drawCluster(g, t, cx, cy, R) {
    const yaw = 0.32 * Math.sin(t * 0.21 + g.side) + g.lx * 0.12;
    const pitch = 0.22 + 0.12 * Math.sin(t * 0.17 + g.side * 2);
    const cyaw = Math.cos(yaw), syaw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // Respira siempre; se agranda al ver la mano, se contrae al pellizcar.
    const scale = R * (1 + 0.025 * Math.sin(t * 0.8 + g.side) + 0.06 * g.on - 0.1 * g.pinch);
    const jitter = 0.012 + 0.05 * g.on;
    const ox = cx + g.lx * R * 0.1, oy = cy + g.ly * R * 0.08;
    const level = Math.round(g.on * (LEVELS - 1));
    const n = g.pts.length;
    const sx = new Float32Array(n), sy = new Float32Array(n), sr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = g.pts[i];
      const wave = g.hold * 0.07 * Math.sin(t * 4.2 - p.y * 3.2);
      const k = p.rad * (1 + jitter * Math.sin(t * 1.9 * p.speed + p.phase) + wave);
      // Giro en Y y luego en X (solo un balanceo leve, nunca una vuelta completa).
      const x1 = p.x * cyaw + p.z * syaw;
      const z1 = -p.x * syaw + p.z * cyaw;
      const y2 = p.y * cp - z1 * sp;
      const z2 = p.y * sp + z1 * cp;
      const persp = 1 + z2 * k * 0.16;
      sx[i] = ox + x1 * k * scale * persp;
      sy[i] = oy + y2 * k * scale * persp;
      // Apagado, cada esfera es un poco más chica: el racimo se ve más quieto y más ligero.
      sr[i] = R * (0.17 + 0.025 * g.on) * p.size * persp;
      g.zs[i] = z2 * k;
    }
    g.order.sort((a, b) => g.zs[a] - g.zs[b]);
    for (const i of g.order) {
      const z = g.zs[i];
      ctx.globalAlpha = clamp(0.62 + 0.38 * (z + 1) / 2, 0, 1);
      const s = sr[i] * (SPR / (SPR / 2 - 3)) / 2;
      ctx.drawImage(sprites[g.pts[i].color][level], sx[i] - s, sy[i] - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
  }

  function draw(t) {
    if (!W || !H) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = Math.min(H * 0.4, W * 0.2);
    const gap = R * 1.12;
    drawCluster(groups.L, t, W / 2 - gap, H / 2, R);
    drawCluster(groups.R, t, W / 2 + gap, H / 2, R);
  }

  // ---------- Bucle: solo cuando se ve ----------
  let lastT = 0, prev = 0, raf = 0, onScreen = true;

  function ease(dt) {
    for (const key of ['L', 'R']) {
      const g = groups[key], tg = targetsFor(hands[key]);
      const a = reduce.matches ? 1 : 1 - Math.exp(-dt * 5);
      for (const f of ['on', 'pinch', 'hold', 'lx', 'ly']) g[f] += (tg[f] - g[f]) * a;
    }
  }

  function frame(now) {
    raf = 0;
    const dt = Math.min(0.1, (now - prev) / 1000 || 0);
    prev = now;
    lastT = now / 1000;
    ease(dt);
    draw(lastT);
    if (running()) raf = requestAnimationFrame(frame);
  }

  const running = () => onScreen && !document.hidden && !reduce.matches;

  function wake() {
    if (running() && !raf) { prev = performance.now(); raf = requestAnimationFrame(frame); }
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      onScreen = entries.some((e) => e.isIntersecting);
      wake();
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', wake);
  reduce.addEventListener?.('change', () => { wake(); ease(1); draw(lastT); });
  new ResizeObserver(resize).observe(canvas);

  // ---------- Texto de cada mano (4 veces por segundo; no es una región «aria-live») ----------
  function handText(h) {
    if (!(h.vis > 0.5)) return ['No detectada', 'off'];
    if (h.holding) return [`Sostiene ${h.holding.art}`, 'hold'];
    if (h.pinching) return ['Pellizca', 'pinch'];
    return ['Detectada', 'on'];
  }

  let lastKey = '';
  function tickText() {
    let key = '';
    for (const k of ['L', 'R']) {
      const el = stateEls[k];
      if (!el) continue;
      const [text, st] = handText(hands[k]);
      key += st;
      if (el.textContent !== text) el.textContent = text;
      if (el.dataset.state !== st) el.dataset.state = st;
    }
    // Con movimiento reducido no hay bucle: se redibuja una imagen fija cuando algo cambia.
    if (reduce.matches && key !== lastKey) { ease(1); draw(lastT); }
    lastKey = key;
  }
  setInterval(tickText, 250);

  resize();
  ease(1);
  tickText();
  draw(lastT);
  wake();
})();
