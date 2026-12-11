/*
  STARK: fondo de estrellas y estelas de luz espectral.
  Es solo decoración: no lee ni cambia la simulación de app.js.
  Las estelas nacen detrás del panel de la escena, como el rastro de algo que pasa muy rápido.
  Se dibuja una vez al cargar (con una sola entrada de las estelas, que se omite con
  prefers-reduced-motion) y se vuelve a dibujar, sin animación, cuando cambia el tamaño.
*/
(() => {
  'use strict';

  const canvas = document.getElementById('backdrop');
  const anchor = document.querySelector('.scene-col');
  if (!canvas || !anchor || !canvas.getContext) return;

  const ctx = canvas.getContext('2d');
  const trail = document.createElement('canvas');   // las estelas se dibujan aparte para poder darles brillo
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

  // Bandas de color de un borde al otro del abanico; w = ancho relativo de cada banda.
  const BANDS = [
    { rgb: '63,92,255', w: 0.12 },    // azul
    { rgb: '34,196,255', w: 0.09 },   // cian
    { rgb: '46,224,138', w: 0.11 },   // verde
    { rgb: '255,64,72', w: 0.16 },    // rojo
    { rgb: '255,128,40', w: 0.07 },   // naranja
    { rgb: '255,238,228', w: 0.04 },  // núcleo casi blanco
    { rgb: '63,92,255', w: 0.12 },    // azul
    { rgb: '124,77,255', w: 0.09 },   // violeta
    { rgb: '34,196,255', w: 0.08 },   // cian
    { rgb: '255,64,72', w: 0.12 },    // rojo
  ];
  const BAND_TOTAL = BANDS.reduce((s, b) => s + b.w, 0);
  function bandAt(u) {
    let acc = 0;
    for (const b of BANDS) {
      const w = b.w / BAND_TOTAL;
      if (u <= acc + w) return { rgb: b.rgb, edge: Math.abs((u - acc) / w - 0.5) * 2 };
      acc += w;
    }
    return { rgb: BANDS[BANDS.length - 1].rgb, edge: 1 };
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

  let W = 1, H = 1, dpr = 1, fans = [], origin = [0, 0];

  // Dónde nacen y hacia dónde van las estelas, según el panel de la escena.
  function composition(R) {
    if (W >= 960) {
      const O = [R.r - R.w * 0.1, R.t + R.h * 0.6];
      origin = O;
      return [
        // Estela principal: sale por la derecha del panel y se abre hacia la esquina inferior.
        { p: [O, [R.r + W * 0.05, O[1] + H * 0.02], [W * 0.9, H * 0.8], [W * 1.12, H * 0.95]], lanes: 90, s0: 4, s1: H * 0.5 },
        // Barrido por debajo del panel: asoma en el margen inferior y a la izquierda.
        { p: [O, [O[0] + W * 0.08, H * 1.02], [R.l + R.w * 0.5, H * 1.1], [-W * 0.18, H * 0.98]], lanes: 64, s0: 4, s1: H * 0.36 },
      ];
    }
    // Pantallas angostas: una cinta cruza por el hueco entre la cabecera y la escena.
    const y = R.t - 30;
    origin = [W * 0.9, y];
    return [{ p: [[W * 1.1, y - 34], [W * 0.7, y - 46], [W * 0.3, y + 18], [-W * 0.15, y + 6]], lanes: 80, s0: 6, s1: 64 }];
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
    const R = { l: r.left - box.left, t: r.top - box.top, w: r.width, h: r.height };
    R.r = R.l + R.w;
    R.b = R.t + R.h;
    fans = composition(R);
  }

  function drawStars(g) {
    const rand = mulberry32(11);
    const n = Math.round((W * H) / 1700);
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

  // Cada carril es un hilo de luz tenue con trazos más brillantes encima, como una exposición
  // larga de luces que parpadean. Los trazos son cortos y finos cerca del origen y largos cerca
  // de quien mira (perspectiva). Entre carriles queda aire negro para que no se vea como un tejido.
  const DEPTHS = 4;   // tramos de grosor
  function drawFan(g, fan, progress, seed) {
    const { p, lanes, s0, s1 } = fan;
    const tEnd = Math.min(1, progress);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < lanes; i++) {
      const rand = mulberry32(seed * 1000 + i);   // un azar por carril: la entrada no parpadea
      const u = (i + 0.2 + 0.6 * rand()) / lanes, off = u - 0.5;
      const { rgb, edge } = bandAt(u);
      // Pocos carriles muy brillantes y muchos apagados: así se leen como hilos sueltos.
      const laneA = (0.3 + 0.7 * Math.pow(rand(), 1.5)) * (1 - 0.85 * edge * edge);
      if (laneA < 0.07) continue;
      const rhythm = 0.6 + 0.9 * rand();          // cada carril parpadea a su ritmo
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
        const len = (1.5 + 30 * t * t) * rhythm;
        const depth = Math.min(DEPTHS - 1, Math.floor(t * DEPTHS));
        dashes[depth].moveTo(x - tx * len * 0.5, y - ty * len * 0.5);
        dashes[depth].lineTo(x + tx * len * 0.5, y + ty * len * 0.5);
        if (rand() < 0.012) sparks.rect(x, y, 1 + 1.4 * t, 1 + 1.4 * t);   // destellos sueltos
        t += (len + (2 + 14 * t) * (0.5 + rand())) / speed;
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
  }

  function compose(withGlow) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawStars(ctx);
    // Resplandor tenue detrás del panel: la luz se escapa por sus bordes.
    const [ox, oy] = origin;
    const halo = ctx.createRadialGradient(ox, oy, 0, ox, oy, Math.max(W, H) * 0.35);
    halo.addColorStop(0, 'rgba(255,214,230,0.16)');
    halo.addColorStop(1, 'rgba(255,214,230,0)');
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
      ctx.globalAlpha = 0.6;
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
  const sizeKey = () => [canvas.clientWidth, canvas.clientHeight, Math.round(anchor.getBoundingClientRect().height)].join('x');
  new ResizeObserver(() => {
    if (!started) return;
    const key = sizeKey();
    if (key === lastKey) return;
    lastKey = key;
    clearTimeout(timer);
    timer = setTimeout(redraw, 150);
  }).observe(document.body);

  // Espera a la tipografía: si no, el panel cambia de alto al cargarla y las estelas quedan mal ubicadas.
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  fontsReady.then(() => {
    started = true;
    lastKey = sizeKey();
    intro();
  });
})();
