/*
  STARK: el fondo del menú. Un cielo de estrellas y, en la mitad de abajo, estelas de luz de colores
  hechas de puntos que pasan por «Lo que percibe STARK»: llegan desde la izquierda, se juntan en los
  racimos de esferas y salen abiertas hacia la derecha y hacia abajo.
  Es solo decoración (aria-hidden). Se dibuja una vez, con una sola entrada de las estelas al cargar
  (sin ella con prefers-reduced-motion), y se vuelve a dibujar, sin animación, si cambia el tamaño.
*/
(() => {
  'use strict';

  const canvas = document.getElementById('fondo');
  const anchor = document.getElementById('mind');
  if (!canvas || !anchor || !canvas.getContext) return;

  const ctx = canvas.getContext('2d');
  const trail = document.createElement('canvas');   // las estelas van aparte para poder darles brillo
  const tctx = trail.getContext('2d');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Azar con semilla: el fondo sale igual en cada carga.
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Bandas de color de un borde al otro de cada estela; w = ancho relativo de cada banda.
  const RAINBOW = [
    { rgb: '63,92,255', w: 0.14 },    // azul
    { rgb: '34,196,255', w: 0.1 },    // cian
    { rgb: '46,224,138', w: 0.12 },   // verde
    { rgb: '255,238,228', w: 0.04 },  // casi blanco
    { rgb: '255,64,72', w: 0.18 },    // rojo
    { rgb: '255,128,40', w: 0.08 },   // naranja
    { rgb: '255,64,72', w: 0.08 },    // rojo
    { rgb: '63,92,255', w: 0.12 },    // azul
  ];
  const BLUES = [
    { rgb: '63,92,255', w: 0.3 },
    { rgb: '34,196,255', w: 0.2 },
    { rgb: '124,77,255', w: 0.15 },
    { rgb: '63,92,255', w: 0.35 },
  ];
  function bandAt(bands, u) {
    const total = bands.reduce((s, b) => s + b.w, 0);
    let acc = 0;
    for (const b of bands) {
      const w = b.w / total;
      if (u <= acc + w) return { rgb: b.rgb, edge: Math.abs((u - acc) / w - 0.5) * 2 };
      acc += w;
    }
    return { rgb: bands[bands.length - 1].rgb, edge: 1 };
  }

  // Curva de Bézier cúbica y su derivada.
  function bez(p, t) {
    const m = 1 - t, a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
    return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
  }
  function bezD(p, t) {
    const m = 1 - t, a = 3 * m * m, b = 6 * m * t, c = 3 * t * t;
    return [
      a * (p[1][0] - p[0][0]) + b * (p[2][0] - p[1][0]) + c * (p[3][0] - p[2][0]),
      a * (p[1][1] - p[0][1]) + b * (p[2][1] - p[1][1]) + c * (p[3][1] - p[2][1]),
    ];
  }
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  let W = 1, H = 1, dpr = 1, fans = [], origin = [0, 0], glowR = 300, fadeY = 0;

  // Las estelas nacen entre los dos racimos y se abren hacia los bordes.
  function composition(ox, oy, top) {
    const RH = Math.max(240, H - top);          // alto de la zona de abajo
    const reach = Math.min(W, 1600);
    origin = [ox, oy];
    glowR = Math.min(W, RH) * 0.55;
    const s0 = 8;
    return [
      // Llega desde la izquierda, ancha, y se angosta al entrar en los racimos.
      { p: [[ox, oy], [ox - reach * 0.22, oy + 6], [W * 0.18, oy - RH * 0.06], [-W * 0.1, oy - RH * 0.16]], lanes: 96, s0, s1: RH * 0.42, bands: RAINBOW },
      // Sale por la derecha, subiendo.
      { p: [[ox, oy], [ox + reach * 0.2, oy - 10], [W * 0.82, oy - RH * 0.22], [W * 1.12, oy - RH * 0.3]], lanes: 80, s0, s1: RH * 0.36, bands: RAINBOW },
      // Barrido grande hacia la esquina de abajo a la derecha.
      { p: [[ox, oy], [ox + reach * 0.08, oy + RH * 0.3], [W * 0.78, H + RH * 0.06], [W * 1.15, H - RH * 0.02]], lanes: 72, s0, s1: RH * 0.5, bands: RAINBOW },
      // Arco azul hacia abajo a la izquierda.
      { p: [[ox, oy], [ox - reach * 0.06, oy + RH * 0.32], [W * 0.26, H + RH * 0.04], [-W * 0.16, H - RH * 0.04]], lanes: 60, s0, s1: RH * 0.36, bands: BLUES },
    ];
  }

  function measure() {
    W = Math.max(1, canvas.clientWidth);
    H = Math.max(1, canvas.clientHeight);
    dpr = Math.min(1.5, window.devicePixelRatio || 1);
    for (const c of [canvas, trail]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    const box = canvas.getBoundingClientRect();
    const r = anchor.getBoundingClientRect();
    const section = anchor.closest('.mind') || anchor;
    const top = section.getBoundingClientRect().top - box.top;
    // Las estelas se apagan antes de llegar al título de la sección: no pasan detrás de ningún texto.
    const bar = section.querySelector('.mind-bar');
    fadeY = bar ? bar.getBoundingClientRect().bottom - box.top : top;
    fans = composition(r.left - box.left + r.width / 2, r.top - box.top + r.height / 2, top);
  }

  function drawStars(g) {
    const rand = mulberry32(11);
    const n = Math.round((W * H) / 1500);
    for (let i = 0; i < n; i++) {
      const x = rand() * W, y = rand() * H;
      const big = rand() < 0.06;
      const s = big ? 1.1 + rand() * 0.9 : 0.5 + rand() * 0.6;
      g.globalAlpha = big ? 0.55 + rand() * 0.45 : 0.18 + rand() * 0.5;
      g.fillStyle = rand() < 0.15 ? '#b9c8ff' : '#ffffff';
      g.fillRect(x, y, s, s);
    }
    g.globalAlpha = 1;
  }

  // Cada carril es un hilo tenue con trazos cortos encima, como una exposición larga de luces que
  // parpadean: cortos y finos cerca del origen, más largos hacia los bordes. Entre carriles queda aire.
  const DEPTHS = 4;
  function drawFan(g, fan, progress, seed) {
    const { p, lanes, s0, s1, bands } = fan;
    const tEnd = Math.min(1, progress);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < lanes; i++) {
      const rand = mulberry32(seed * 1000 + i);   // un azar por carril: la entrada no parpadea
      const u = (i + 0.2 + 0.6 * rand()) / lanes, off = u - 0.5;
      const { rgb, edge } = bandAt(bands, u);
      const laneA = (0.3 + 0.7 * Math.pow(rand(), 1.5)) * (1 - 0.85 * edge * edge);
      if (laneA < 0.07) continue;
      const rhythm = 0.6 + 0.9 * rand();
      const dashes = Array.from({ length: DEPTHS }, () => new Path2D());
      const thread = new Path2D();
      const sparks = new Path2D();
      let t = rand() * 0.04, first = true;
      while (t < tEnd) {
        const b = bez(p, t), d = bezD(p, t);
        const speed = Math.hypot(d[0], d[1]) || 1;
        const tx = d[0] / speed, ty = d[1] / speed;
        const spread = s0 + (s1 - s0) * Math.pow(t, 1.3);
        const x = b[0] - ty * off * spread;
        const y = b[1] + tx * off * spread;
        if (first) { thread.moveTo(x, y); first = false; } else thread.lineTo(x, y);
        const len = (1.5 + 22 * t * t) * rhythm;
        const depth = Math.min(DEPTHS - 1, Math.floor(t * DEPTHS));
        dashes[depth].moveTo(x - tx * len * 0.5, y - ty * len * 0.5);
        dashes[depth].lineTo(x + tx * len * 0.5, y + ty * len * 0.5);
        if (rand() < 0.012) sparks.rect(x, y, 1 + 1.4 * t, 1 + 1.4 * t);   // destellos sueltos
        t += (len + (2 + 12 * t) * (0.5 + rand())) / speed;
      }
      g.strokeStyle = `rgb(${rgb})`;
      g.lineWidth = 0.7;
      g.globalAlpha = laneA * 0.22;
      g.stroke(thread);
      for (let k = 0; k < DEPTHS; k++) {
        const tMid = (k + 0.5) / DEPTHS;
        g.lineWidth = 0.5 + 1.2 * tMid;
        g.globalAlpha = laneA * smooth(0, 0.15, tMid);
        g.stroke(dashes[k]);
      }
      g.globalAlpha = Math.min(1, laneA + 0.3);
      g.fillStyle = '#ffffff';
      g.fill(sparks);
    }
    g.globalAlpha = 1;
  }

  function renderTrail(progress) {
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.clearRect(0, 0, trail.width, trail.height);
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fans.forEach((f, k) => drawFan(tctx, f, progress, 101 + k));
    const fade = tctx.createLinearGradient(0, fadeY - 6, 0, fadeY + 40);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.globalCompositeOperation = 'destination-out';
    tctx.fillStyle = fade;
    tctx.fillRect(0, 0, W, fadeY + 40);
    tctx.globalCompositeOperation = 'source-over';
  }

  function compose(withGlow) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStars(ctx);
    // Resplandor tenue donde se juntan las estelas.
    const [ox, oy] = origin;
    const halo = ctx.createRadialGradient(ox, oy, 0, ox, oy, glowR);
    halo.addColorStop(0, 'rgba(214,226,255,0.14)');
    halo.addColorStop(1, 'rgba(214,226,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    if (withGlow && 'filter' in ctx) {
      // Dos pasadas de brillo: una ceñida que satura las bandas y otra amplia que ilumina el aire.
      ctx.filter = `blur(${Math.round(5 * dpr)}px)`;
      ctx.globalAlpha = 1;
      ctx.drawImage(trail, 0, 0);
      ctx.filter = `blur(${Math.round(26 * dpr)}px)`;
      ctx.globalAlpha = 0.55;
      ctx.drawImage(trail, 0, 0);
      ctx.filter = 'none';
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(trail, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }

  function redraw() {
    measure();
    renderTrail(1);
    compose(true);
  }

  // La única animación que no pide la persona: las estelas entran una vez al cargar.
  function intro() {
    measure();
    if (reduceMotion) { renderTrail(1); compose(true); return; }
    const t0 = performance.now(), dur = 1500;
    let done = false;
    const finish = () => { if (done) return; done = true; renderTrail(1); compose(true); };
    const frame = (now) => {
      if (done) return;
      const k = Math.min(1, (now - t0) / dur);
      if (k >= 1) { finish(); return; }
      renderTrail(1 - Math.pow(1 - k, 3));
      compose(false);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // Respaldo: si el navegador pausa las animaciones (pestaña oculta), el fondo final igual se dibuja.
    setTimeout(finish, dur + 400);
  }

  let started = false, timer = 0, lastKey = '';
  const sizeKey = () => {
    const r = anchor.getBoundingClientRect();
    return [canvas.clientWidth, canvas.clientHeight, Math.round(r.top + window.scrollY), Math.round(r.left)].join('x');
  };
  new ResizeObserver(() => {
    if (!started) return;
    const key = sizeKey();
    if (key === lastKey) return;
    lastKey = key;
    clearTimeout(timer);
    timer = setTimeout(redraw, 150);
  }).observe(document.body);

  // Espera a la tipografía: si no, el contenido cambia de alto al cargarla y las estelas quedan corridas.
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  fontsReady.then(() => {
    started = true;
    lastKey = sizeKey();
    intro();
  });
})();
