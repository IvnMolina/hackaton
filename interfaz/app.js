/*
  STARK: vista previa del prototipo (mesa proyectada).
  Todo es simulado: no usa la cámara ni MediaPipe.
  El flujo imita al prototipo real, módulo por módulo:
    calibración (4 marcas) -> manos vistas desde arriba, 21 puntos con ruido (Vision)
    -> suavizado (Motion) -> pellizco y giro (Gesture)
    -> objetos proyectados (3D) -> textos y avisos (Interface)
  Unidades: metros sobre la mesa. x a la derecha, y hacia la persona, z = altura.
*/
(() => {
  'use strict';

  // ---------- Vectores ----------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const dist = (a, b) => len(sub(a, b));
  const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const mid2 = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const rotX = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
  const rotY = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };
  const rot2 = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

  // Números aleatorios con semilla: la demo se repite igual cada vez.
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let rand = mulberry32(7);
  function gauss() {
    let u = 0;
    while (u === 0) u = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  }

  // ---------- Ajustes ----------
  const SIM_DT = 1 / 60;
  const PROJ = { w: 1.4, h: 0.875 };   // imagen mínima del EB-725W: 65" en 16:10
  const TABLE = { w: 1.9, h: 1.2 };
  const HAND_SCALE = 0.105;            // 1 unidad del modelo = largo de la palma (~10 cm)
  const TILT = 0.35;                   // la mano se inclina con el pulgar hacia arriba
  const NOISE = 0.022;                 // temblor de la detección, relativo a la palma
  const SMOOTH_ALPHA = 0.45;           // suavizado exponencial (Motion)
  const T_GRAB = 0.25;                 // pellizco: distancia pulgar-índice / palma
  const T_RELEASE = 0.45;              // soltar: umbral más alto para evitar parpadeos
  const CALIB_END = 3;
  const HOLO = '134,196,214';          // cian apagado: luz ambiental
  const AMBER = '255,181,71';
  const BRIGHT = '228,250,255';
  const rgba = (c, a) => `rgba(${c},${a})`;

  const view = { w: 1, h: 1, dpr: 1, ox: 0, oy: 0, ppm: 1 };
  const toScreen = (p) => ({ x: view.ox + p[0] * view.ppm, y: view.oy + p[1] * view.ppm });
  const toTable = (sx, sy) => [(sx - view.ox) / view.ppm, (sy - view.oy) / view.ppm];

  // ---------- Modelo de mano (21 puntos, mismo orden que MediaPipe) ----------
  // 0 muñeca, 1-4 pulgar, 5-8 índice, 9-12 medio, 13-16 anular, 17-20 meñique
  const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
  const CHAINS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
  const TIPS = [4, 8, 12, 16, 20];
  const CURL_MAX = [1.6, 1.7, 1.0];
  const FINGERS = [
    { mcp: [-0.30, 0.92, 0], spread: -0.10, seg: [0.44, 0.27, 0.21] },
    { mcp: [-0.09, 0.98, 0], spread: -0.02, seg: [0.48, 0.30, 0.23] },
    { mcp: [0.12, 0.93, 0], spread: 0.07, seg: [0.45, 0.28, 0.22] },
    { mcp: [0.30, 0.82, 0], spread: 0.17, seg: [0.35, 0.22, 0.19] },
  ];
  const THUMB = { cmc: [-0.20, 0.20, -0.10], mcp: [-0.40, 0.56, -0.36], ip: [-0.62, 0.76, -0.42], tip: [-0.80, 0.94, -0.46] };

  function finger(f, curl, spreadK) {
    const s = f.spread * spreadK;
    const pts = [f.mcp];
    let p = f.mcp, ang = 0;
    for (let j = 0; j < 3; j++) {
      ang += curl * CURL_MAX[j];
      const ca = Math.cos(ang);
      p = add(p, scl([Math.sin(s) * ca, Math.cos(s) * ca, -Math.sin(ang)], f.seg[j]));
      pts.push(p);
    }
    return pts;
  }

  function handLocal(pinch, open) {
    const spreadK = 1 + open * 1.4;
    const idx = finger(FINGERS[0], 0.06 + 0.44 * pinch, spreadK);
    const others = [1, 2, 3].map((i) => finger(FINGERS[i], Math.max(0, 0.05 + 0.3 * pinch - 0.04 * open), spreadK));
    const target = add(idx[3], [-0.03, -0.02, 0.01]);
    const openTip = add(THUMB.tip, [-0.08 * open, 0, 0.04 * open]);
    const tip = lerp3(openTip, target, pinch);
    const ipDirect = add(lerp3(THUMB.mcp, tip, 0.55), [-0.06, -0.03, 0.02]);
    const ip = lerp3(THUMB.ip, ipDirect, pinch);
    return [[0, 0, 0], THUMB.cmc, THUMB.mcp, ip, tip, ...idx, ...others[0], ...others[1], ...others[2]];
  }

  // Punto donde se juntan pulgar e índice con el pellizco cerrado: es el pivote de la mano.
  const PINCH_LOCAL = (() => { const L = handLocal(1, 0); return scl(add(L[4], L[8]), 0.5); })();

  // Mano con la palma hacia la mesa y los dedos apuntando lejos de la persona.
  function handWorld(pose, side) {
    return handLocal(pose.pinch, pose.open).map((p) => {
      let q = sub(p, PINCH_LOCAL);
      q = [q[0] * side, q[1], q[2]];
      q = rotY(q, TILT * side);
      const [rx, ry] = rot2(q[0], -q[1], pose.yaw);
      return [pose.pos[0] + rx * HAND_SCALE, pose.pos[1] + ry * HAND_SCALE, pose.h + q[2] * HAND_SCALE];
    });
  }

  const BASE_YAW = {};
  for (const [key, side] of [['R', 1], ['L', -1]]) {
    const L = handWorld({ pos: [0, 0], h: 0, pinch: 0, open: 0, yaw: 0 }, side);
    BASE_YAW[key] = Math.atan2(L[9][1] - L[0][1], L[9][0] - L[0][0]);
  }

  // ---------- Guion de la demo ----------
  const DURATION = 27;
  const RESET_T = 24.6;
  const CHAPTERS = [
    { t: 0, name: 'Calibrar', caption: 'El proyector pinta 4 marcas y la cámara las ubica: así sabe dónde cae cada punto de la mesa.' },
    { t: 3, name: 'Detectar', caption: 'La cámara, desde arriba, encuentra tus manos: 21 puntos por mano.' },
    { t: 5.5, name: 'Agarrar', caption: 'Junta índice y pulgar sobre el cubo proyectado para agarrarlo.' },
    { t: 8.5, name: 'Mover', caption: 'Con los dedos juntos, el cubo sigue a tu mano sobre la mesa.' },
    { t: 11.5, name: 'Rotar', caption: 'Gira la mano como una perilla y el cubo gira con ella.' },
    { t: 15, name: 'Soltar', caption: 'Separa índice y pulgar: el cubo se queda donde lo dejaste.' },
    { t: 17.5, name: 'Zoom', caption: 'Pellizca el plano con las dos manos y sepáralas para agrandarlo.' },
  ];
  const RESET_CAPTION = 'La demo vuelve a empezar.';

  // [tiempo, x, y, altura, pellizco, apertura, giro, visible]
  const TRACK_R = [
    [0, 0.35, 0.78, 0.12, 0, 0.6, 0, 0],
    [3.0, 0.35, 0.78, 0.12, 0, 0.6, 0, 0],
    [4.4, 0.22, 0.30, 0.12, 0, 0.6, -0.15, 1],
    [5.5, 0.18, 0.28, 0.12, 0, 0.5, -0.1, 1],
    [7.0, -0.28, 0.06, 0.09, 0, 0.2, 0, 1],
    [7.8, -0.28, 0.06, 0.08, 1, 0, 0, 1],
    [8.5, -0.28, 0.06, 0.08, 1, 0, 0, 1],
    [10.2, -0.05, -0.14, 0.09, 1, 0, 0, 1],
    [11.5, -0.12, 0.12, 0.09, 1, 0, 0, 1],
    [12.0, -0.12, 0.12, 0.09, 1, 0, 0, 1],
    [13.2, -0.12, 0.12, 0.09, 1, 0, 0.75, 1],
    [14.3, -0.12, 0.12, 0.09, 1, 0, 0.1, 1],
    [15.0, -0.12, 0.12, 0.09, 1, 0, 0.45, 1],
    [15.9, -0.12, 0.12, 0.10, 0, 0.7, 0.45, 1],
    [16.6, -0.10, 0.16, 0.12, 0, 0.7, 0.45, 1],
    [18.0, 0.42, 0.30, 0.12, 0, 0.5, 0, 1],
    [19.3, 0.43, -0.10, 0.09, 0, 0.3, 0, 1],
    [20.1, 0.43, -0.10, 0.08, 1, 0, 0, 1],
    [21.8, 0.58, -0.12, 0.09, 1, 0, 0, 1],
    [22.8, 0.54, -0.11, 0.09, 1, 0, 0, 1],
    [23.5, 0.54, -0.11, 0.10, 0, 0.7, 0, 1],
    [24.6, 0.40, 0.78, 0.12, 0, 0.6, 0, 0],
    [27, 0.40, 0.78, 0.12, 0, 0.6, 0, 0],
  ];
  const TRACK_L = [
    [0, -0.35, 0.78, 0.12, 0, 0.6, 0, 0],
    [3.0, -0.35, 0.78, 0.12, 0, 0.6, 0, 0],
    [4.4, -0.30, 0.32, 0.12, 0, 0.6, 0.15, 1],
    [5.5, -0.32, 0.34, 0.12, 0, 0.5, 0.1, 1],
    [6.6, -0.40, 0.78, 0.12, 0, 0.6, 0, 0],
    [18.0, -0.40, 0.78, 0.12, 0, 0.6, 0, 0],
    [19.3, 0.17, -0.10, 0.09, 0, 0.3, 0, 1],
    [20.1, 0.17, -0.10, 0.08, 1, 0, 0, 1],
    [21.8, 0.02, -0.08, 0.09, 1, 0, 0, 1],
    [22.8, 0.06, -0.09, 0.09, 1, 0, 0, 1],
    [23.5, 0.06, -0.09, 0.10, 0, 0.7, 0, 1],
    [24.6, -0.40, 0.78, 0.12, 0, 0.6, 0, 0],
    [27, -0.40, 0.78, 0.12, 0, 0.6, 0, 0],
  ];

  const toPose = (r) => ({ pos: [r[1], r[2]], h: r[3], pinch: r[4], open: r[5], yaw: r[6], vis: r[7] });
  function sampleTrack(track, t) {
    if (t <= track[0][0]) return toPose(track[0]);
    for (let i = 0; i < track.length - 1; i++) {
      const a = track[i], b = track[i + 1];
      if (t <= b[0]) {
        const k = ease((t - a[0]) / (b[0] - a[0]));
        return toPose(a.map((v, j) => lerp(v, b[j], k)));
      }
    }
    return toPose(track[track.length - 1]);
  }

  // ---------- Objetos proyectados ----------
  const CUBE = (() => {
    const verts = [];
    for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) verts.push([x, y, z]);
    return {
      verts,
      faces: [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]],
      edges: [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]],
    };
  })();

  const objects = [
    { id: 'cubo', kind: 'cube', name: 'Cubo', art: 'el cubo', size: 0.16, radius: 0.13 },
    { id: 'plano', kind: 'panel', name: 'Plano', art: 'el plano', w: 0.3, h: 0.19, radius: 0.19 },
  ];
  const REST = {
    cubo: { pos: [-0.28, 0.06], rot: 0, scale: 1 },
    plano: { pos: [0.3, -0.1], rot: 0, scale: 1 },
  };

  // ---------- Estado ----------
  const app = { mode: 'demo', view: 'mesa', playing: true, t: 0, simClock: 0, releasedAt: -99, lastEvent: null, reveal: 0, frame: 0, pulses: [] };
  const manual = { target: [0.1, 0.25], pinch: 0, pinchTarget: 0, yaw: 0, inside: false, pressed: false, grabLock: false };

  function makeHand(side, label) {
    return { side, label, smooth: null, vis: 0, pinching: false, holding: null, ratio: 1, pinchPoint: [0, 9],
      roll: 0, state: 'No detectada', errRaw: 0, errSmooth: 0 };
  }
  const hands = { R: makeHand(1, 'Derecha'), L: makeHand(-1, 'Izquierda') };

  function resetScene() {
    rand = mulberry32(7);
    for (const o of objects) {
      const r = REST[o.id];
      Object.assign(o, { pos: r.pos.slice(), rot: r.rot, scale: r.scale, holders: [], a: null, hist: [], rotSpeed: 0 });
    }
    for (const key of ['R', 'L']) {
      Object.assign(hands[key], { smooth: null, vis: 0, pinching: false, holding: null, ratio: 1, pinchPoint: [0, 9],
        state: 'No detectada', errRaw: 0, errSmooth: 0 });
    }
    app.t = 0; app.simClock = 0; app.releasedAt = -99; app.lastEvent = null; app.pulses = [];
  }

  function jumpTo(t) {
    resetScene();
    while (app.t < t) step(SIM_DT);
  }

  // ---------- Interface: eventos y respuesta visual ----------
  function logEvent(text) { app.lastEvent = { text, t: app.simClock }; }
  function pulse(pos, col) { app.pulses.push({ pos: pos.slice(), t0: app.simClock, col }); }

  // ---------- 3D: agarrar, soltar, mover, girar, escalar ----------
  function onPinchStart(h, key) {
    let best = null, bestD = Infinity;
    for (const o of objects) {
      const d = dist2(h.pinchPoint, o.pos);
      if (d < o.radius * o.scale && d < bestD) { best = o; bestD = d; }
    }
    const who = h.label.toLowerCase();
    if (!best) { logEvent(`Pellizco de la mano ${who}, sin objeto cerca`); pulse(h.pinchPoint, HOLO); return; }
    best.holders.push(key);
    h.holding = best;
    anchor(best);
    pulse(h.pinchPoint, AMBER);
    logEvent(best.holders.length >= 2 ? `Dos manos en ${best.art}: zoom activo` : `La mano ${who} agarra ${best.art}`);
  }

  function onPinchEnd(h, key, lost) {
    const o = h.holding;
    const who = h.label.toLowerCase();
    if (o) {
      o.holders = o.holders.filter((k) => k !== key);
      h.holding = null;
      anchor(o);
      app.releasedAt = app.simClock;
      pulse(h.pinchPoint, HOLO);
      logEvent(lost ? `Mano ${who} perdida: suelta ${o.art}` : `La mano ${who} suelta ${o.art}`);
    } else if (!lost) {
      logEvent(`La mano ${who} separa los dedos`);
    }
  }

  // Guarda el estado al empezar a agarrar; después solo se suman las diferencias.
  function anchor(o) {
    if (o.holders.length === 1) {
      const h = hands[o.holders[0]];
      o.a = { pos: o.pos.slice(), hand: h.pinchPoint.slice(), rot: o.rot, roll: h.roll };
    } else if (o.holders.length >= 2) {
      const a = hands[o.holders[0]], b = hands[o.holders[1]];
      o.a = { pos: o.pos.slice(), mid: mid2(a.pinchPoint, b.pinchPoint), d: Math.max(0.01, dist2(a.pinchPoint, b.pinchPoint)), scale: o.scale };
    } else {
      o.a = null;
    }
  }

  function updateObjects(dt) {
    for (const o of objects) {
      if (o.holders.length === 1) {
        // Una mano: mueve sobre la mesa y gira con la mano (decidido: solo con el objeto agarrado).
        const h = hands[o.holders[0]];
        o.pos = [o.a.pos[0] + h.pinchPoint[0] - o.a.hand[0], o.a.pos[1] + h.pinchPoint[1] - o.a.hand[1]];
        o.rot = o.a.rot + wrapAngle(h.roll - o.a.roll);
      } else if (o.holders.length >= 2) {
        // Dos manos pellizcando el mismo objeto: escala según la distancia entre ellas.
        const a = hands[o.holders[0]], b = hands[o.holders[1]];
        const m = mid2(a.pinchPoint, b.pinchPoint);
        o.pos = [o.a.pos[0] + m[0] - o.a.mid[0], o.a.pos[1] + m[1] - o.a.mid[1]];
        o.scale = clamp((o.a.scale * dist2(a.pinchPoint, b.pinchPoint)) / o.a.d, 0.4, 3);
      } else if (app.mode === 'demo' && app.t >= RESET_T) {
        const r = REST[o.id], k = 1 - Math.pow(0.02, dt);
        o.pos = [lerp(o.pos[0], r.pos[0], k), lerp(o.pos[1], r.pos[1], k)];
        o.scale = lerp(o.scale, r.scale, k);
        o.rot = lerp(o.rot, r.rot, k);
      }
      o.hist.push(o.rot);
      if (o.hist.length > 18) o.hist.shift();
      o.rotSpeed = o.hist.length > 1 ? Math.abs(wrapAngle(o.hist[o.hist.length - 1] - o.hist[0])) / ((o.hist.length - 1) * dt) : 0;
    }
  }

  // ---------- Gesture (con medidas en 2D, como las vería la cámara desde arriba) ----------
  function detectGesture(h, key) {
    if (h.vis < 0.5) {
      if (h.pinching) { h.pinching = false; onPinchEnd(h, key, true); }
      h.state = 'No detectada';
      return;
    }
    const L = h.smooth;
    const palm = dist2(L[0], L[9]);
    h.ratio = dist2(L[4], L[8]) / palm;
    h.pinchPoint = mid2(L[4], L[8]);
    h.roll = Math.atan2(L[9][1] - L[0][1], L[9][0] - L[0][0]);
    const reach = [8, 12, 16, 20].reduce((s, i) => s + dist2(L[i], L[0]), 0) / 4 / palm;

    if (!h.pinching && h.ratio < T_GRAB) { h.pinching = true; onPinchStart(h, key); }
    else if (h.pinching && h.ratio > T_RELEASE) { h.pinching = false; onPinchEnd(h, key, false); }

    h.state = h.pinching ? 'Pellizco' : h.ratio > T_RELEASE && reach > 1.6 ? 'Abierta' : 'Intermedia';
  }

  // ---------- Vision + Motion ----------
  function senseHand(h, key, pose) {
    h.vis = pose.vis;
    const truth = handWorld(pose, h.side);
    const palm = dist(truth[0], truth[9]);
    const nz = NOISE * palm;
    const raw = truth.map((p) => [p[0] + gauss() * nz, p[1] + gauss() * nz, p[2] + gauss() * nz]);
    if (!h.smooth || h.vis < 0.05) h.smooth = raw.map((p) => p.slice());
    else for (let i = 0; i < 21; i++) h.smooth[i] = lerp3(h.smooth[i], raw[i], SMOOTH_ALPHA);
    let er = 0, es = 0;
    for (let i = 0; i < 21; i++) { er += dist(raw[i], truth[i]); es += dist(h.smooth[i], truth[i]); }
    h.errRaw = lerp(h.errRaw, er / (21 * palm), 0.05);
    h.errSmooth = lerp(h.errSmooth, es / (21 * palm), 0.05);
    detectGesture(h, key);
  }

  function manualPoses(dt) {
    manual.pinch += clamp(manual.pinchTarget - manual.pinch, -dt * 7, dt * 7);
    return {
      R: { pos: manual.target, h: 0.09, pinch: manual.pinch, open: (1 - manual.pinch) * 0.4, yaw: manual.yaw, vis: manual.inside ? 1 : 0 },
      L: { pos: [-0.4, 0.78], h: 0.12, pinch: 0, open: 0.6, yaw: 0, vis: 0 },
    };
  }

  function step(dt) {
    app.simClock += dt;
    let poses;
    if (app.mode === 'demo') {
      app.t += dt;
      if (app.t >= DURATION) resetScene();
      poses = { R: sampleTrack(TRACK_R, app.t), L: sampleTrack(TRACK_L, app.t) };
    } else {
      poses = manualPoses(dt);
    }
    senseHand(hands.R, 'R', poses.R);
    senseHand(hands.L, 'L', poses.L);
    updateObjects(dt);
    app.pulses = app.pulses.filter((p) => app.simClock - p.t0 < 0.6);
  }

  // ---------- Dibujo ----------
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');
  const sceneWrap = document.getElementById('scene-wrap');

  const grain = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const img = g.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return ctx.createPattern(c, 'repeat');
  })();

  function resize() {
    // Área interior del contenedor (sin su borde): es exactamente lo que ocupa el canvas.
    const rect = { width: sceneWrap.clientWidth, height: sceneWrap.clientHeight };
    if (rect.width < 2 || rect.height < 2) return;
    view.dpr = Math.min(2, window.devicePixelRatio || 1);
    view.w = rect.width;
    view.h = rect.height;
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    // El texto y los controles viven fuera del canvas: la mesa se centra en todo el espacio disponible.
    const pad = view.w < 600 ? 12 : 20;
    view.ppm = Math.min((view.w - pad * 2) / TABLE.w, (view.h - pad * 2) / TABLE.h);
    view.ox = view.w / 2;
    view.oy = view.h / 2;
  }

  function rectPath(x, y, w, h) { ctx.beginPath(); ctx.rect(x, y, w, h); }

  function drawSurroundings() {
    const { w, h, ppm } = view;
    if (app.view === 'proyector') {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      const tl = toScreen([-PROJ.w / 2, -PROJ.h / 2]);
      ctx.save();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = 'rgba(243,237,226,0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(tl.x, tl.y, PROJ.w * ppm, PROJ.h * ppm);
      ctx.restore();
      ctx.font = '500 12px "Bricolage Grotesque", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(189,182,169,0.85)';
      ctx.textAlign = 'left';
      ctx.fillText('Área proyectada: 1.40 × 0.88 m', tl.x, tl.y - 10);
      return;
    }
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    // Mesa
    const t = toScreen([-TABLE.w / 2, -TABLE.h / 2]);
    ctx.fillStyle = '#17191c';
    rectPath(t.x, t.y, TABLE.w * ppm, TABLE.h * ppm);
    ctx.fill();
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = grain;
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.strokeRect(t.x, t.y, TABLE.w * ppm, TABLE.h * ppm);
    // Zona iluminada: el "negro" de un proyector nunca es negro total.
    const p = toScreen([-PROJ.w / 2, -PROJ.h / 2]);
    ctx.fillStyle = '#1d2024';
    ctx.fillRect(p.x, p.y, PROJ.w * ppm, PROJ.h * ppm);
    // Proyector: línea punteada porque su posición todavía no está decidida.
    const pj = toScreen([-0.18, -PROJ.h / 2 - 0.15]);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(243,237,226,0.35)';
    ctx.strokeRect(pj.x, pj.y, 0.36 * ppm, 0.1 * ppm);
    ctx.restore();
    ctx.font = '500 12px "Bricolage Grotesque", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(189,182,169,0.9)';
    ctx.textAlign = 'left';
    const lx = pj.x + 0.36 * ppm + 10, ly = pj.y + 0.05 * ppm + 4;
    const pjLabel = 'Proyector EB-725W: posición por definir';
    if (lx + ctx.measureText(pjLabel).width <= w - 8) ctx.fillText(pjLabel, lx, ly);
    else {   // escena angosta: en dos renglones para que no se corte
      ctx.fillText('Proyector EB-725W:', lx, ly - 7);
      ctx.fillText('posición por definir', lx, ly + 7);
    }
    ctx.textAlign = 'center';
    ctx.fillText('Aquí está la persona', view.ox, toScreen([0, TABLE.h / 2]).y - 10);
  }

  // ----- Capa proyectada: todo lo que dibuja el proyector -----
  function drawCalibration() {
    const t = app.t;
    const appear = ease(t / 0.6);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [sx * (PROJ.w / 2 - 0.07), sy * (PROJ.h / 2 - 0.07)]);
    const r = 0.028 * view.ppm;
    corners.forEach((c, i) => {
      const found = t > 1.0 + i * 0.35;
      const col = found ? BRIGHT : HOLO;   // ámbar queda reservado para el agarre activo
      const p = toScreen(c);
      ctx.strokeStyle = rgba(col, appear);
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - r * 1.6, p.y); ctx.lineTo(p.x + r * 1.6, p.y);
      ctx.moveTo(p.x, p.y - r * 1.6); ctx.lineTo(p.x, p.y + r * 1.6);
      ctx.stroke();
      if (found) { ctx.fillStyle = rgba(BRIGHT, 1); ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill(); }
    });
    if (t > 2.3) {
      const a = (1 - (t - 2.3) / 0.7) * 0.3;
      ctx.strokeStyle = rgba(HOLO, a);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -PROJ.w / 2; x <= PROJ.w / 2 + 1e-6; x += 0.1) {
        const a1 = toScreen([x, -PROJ.h / 2]), b1 = toScreen([x, PROJ.h / 2]);
        ctx.moveTo(a1.x, a1.y); ctx.lineTo(b1.x, b1.y);
      }
      for (let y = -PROJ.h / 2; y <= PROJ.h / 2 + 1e-6; y += 0.1) {
        const a1 = toScreen([-PROJ.w / 2, y]), b1 = toScreen([PROJ.w / 2, y]);
        ctx.moveTo(a1.x, a1.y); ctx.lineTo(b1.x, b1.y);
      }
      ctx.stroke();
    }
  }

  function drawFrame(alpha) {
    const L = 0.05;
    ctx.strokeStyle = rgba(HOLO, 0.45 * alpha);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      // Esquina en L que apunta hacia adentro del área proyectada.
      const cx = sx * (PROJ.w / 2 - 0.025), cy = sy * (PROJ.h / 2 - 0.025);
      const a = toScreen([cx - sx * L, cy]), c = toScreen([cx, cy]), b = toScreen([cx, cy - sy * L]);
      ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    const p = toScreen([PROJ.w / 2 - 0.07, PROJ.h / 2 - 0.05]);
    ctx.font = '800 15px "Bricolage Grotesque", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = rgba(HOLO, 0.4 * alpha);
    ctx.fillText('STARK', p.x, p.y);
  }

  function objState(o) {
    if (o.holders.length) return 'held';
    for (const key of ['R', 'L']) {
      const h = hands[key];
      if (h.vis > 0.5 && !h.holding && dist2(h.pinchPoint, o.pos) < o.radius * o.scale) return 'near';
    }
    return 'idle';
  }

  function drawCube(o, col, st) {
    const s = o.size * o.scale;
    const pts = CUBE.verts.map((v) => {
      let q = scl(v, s);
      q = rotX(q, 0.55); q = rotY(q, 0.65);
      const [x, y] = rot2(q[0], q[1], o.rot);
      const sp = toScreen([o.pos[0] + x, o.pos[1] + y]);
      return { x: sp.x, y: sp.y, z: q[2] };
    });
    const faces = CUBE.faces.map((f) => ({ f, z: f.reduce((a, i) => a + pts[i].z, 0) / 4 })).sort((a, b) => a.z - b.z);
    ctx.fillStyle = rgba(col, st === 'held' ? 0.08 : 0.05);
    for (const { f } of faces) {
      ctx.beginPath();
      f.forEach((i, j) => (j ? ctx.lineTo(pts[i].x, pts[i].y) : ctx.moveTo(pts[i].x, pts[i].y)));
      ctx.closePath();
      ctx.fill();
    }
    for (const [lw, a] of [[6, 0.06], [3, 0.12], [1.4, 0.92]]) {
      ctx.lineWidth = lw;
      ctx.strokeStyle = rgba(col, a);
      ctx.beginPath();
      for (const [i, j] of CUBE.edges) { ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[j].x, pts[j].y); }
      ctx.stroke();
    }
    // Marca de orientación: una esquina rellena en la cara de enfrente que se ve más grande
    // (con la inclinación, la de arriba sale muy delgada). El cubo en alambre se ve casi
    // igual girado 180°; con la esquina se lee cuánto giró y hacia dónde.
    // Va en el color del estado (no ámbar fijo): ámbar ya significa "agarrado".
    const area = (f) => Math.abs(f.reduce((s, i, j) => {
      const p = pts[i], q = pts[f[(j + 1) % 4]];
      return s + p.x * q.y - q.x * p.y;
    }, 0));
    const face = faces.slice(-3).reduce((best, x) => (area(x.f) > area(best.f) ? x : best)).f;
    const [c, a, b] = [0, 1, 3].map((i) => pts[face[i]]);
    const k = 0.5;
    ctx.fillStyle = rgba(col, 0.9);
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(c.x + (a.x - c.x) * k, c.y + (a.y - c.y) * k);
    ctx.lineTo(c.x + (b.x - c.x) * k, c.y + (b.y - c.y) * k);
    ctx.closePath();
    ctx.fill();
  }

  function drawPanel(o, col, st) {
    const k = view.ppm;
    const W = o.w * o.scale * k, H = o.h * o.scale * k;
    const c = toScreen(o.pos);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(o.rot);
    ctx.fillStyle = rgba(col, st === 'held' ? 0.08 : 0.05);
    ctx.fillRect(-W / 2, -H / 2, W, H);
    if (plan.image) drawPlanImage(W, H);   // foto o plano elegido en la galería
    else drawExamplePlan(W, H, col);
    ctx.strokeStyle = rgba(col, 0.92);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-W / 2, -H / 2, W, H);
    ctx.restore();
  }

  // Imagen elegida en la galería, entera dentro del plano (sin recortar), con su nombre arriba.
  function drawPlanImage(W, H) {
    const img = plan.image;
    const iw = img.width || 1, ih = img.height || 1;
    const s = Math.min((W - 6) / iw, (H - 6) / ih);
    ctx.drawImage(img, (-iw * s) / 2, (-ih * s) / 2, iw * s, ih * s);
    if (W < 120) return;   // en escenas chicas el rótulo no cabe
    const size = Math.round(clamp(H * 0.075, 10, 16));
    ctx.font = `600 ${size}px "Bricolage Grotesque", system-ui, sans-serif`;
    let name = plan.name;
    while (name.length > 4 && ctx.measureText(name).width > W - 28) name = `${name.slice(0, -2).trimEnd()}…`;
    const tw = ctx.measureText(name).width;
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(-W / 2 + 6, -H / 2 + 6, tw + 12, size + 8);
    ctx.fillStyle = 'rgba(244,246,251,0.95)';
    ctx.textAlign = 'left';
    ctx.fillText(name, -W / 2 + 12, -H / 2 + 6 + size + 1);
  }

  function drawExamplePlan(W, H, col) {
    ctx.strokeStyle = rgba(col, 0.14);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 10; i++) { const x = -W / 2 + (W * i) / 10; ctx.moveTo(x, -H / 2); ctx.lineTo(x, H / 2); }
    for (let i = 1; i < 6; i++) { const y = -H / 2 + (H * i) / 6; ctx.moveTo(-W / 2, y); ctx.lineTo(W / 2, y); }
    ctx.stroke();
    // Pieza de ejemplo: contorno, dos barrenos y línea de centro.
    ctx.strokeStyle = rgba(col, 0.85);
    ctx.lineWidth = 1.4;
    const pw = W * 0.56, ph = H * 0.34;
    ctx.beginPath();
    ctx.moveTo(-pw / 2 + 8, -ph / 2);
    ctx.lineTo(pw / 2 - 8, -ph / 2); ctx.quadraticCurveTo(pw / 2, -ph / 2, pw / 2, -ph / 2 + 8);
    ctx.lineTo(pw / 2, ph / 2 - 8); ctx.quadraticCurveTo(pw / 2, ph / 2, pw / 2 - 8, ph / 2);
    ctx.lineTo(-pw / 2 + 8, ph / 2); ctx.quadraticCurveTo(-pw / 2, ph / 2, -pw / 2, ph / 2 - 8);
    ctx.lineTo(-pw / 2, -ph / 2 + 8); ctx.quadraticCurveTo(-pw / 2, -ph / 2, -pw / 2 + 8, -ph / 2);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(-pw * 0.28, 0, ph * 0.18, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(pw * 0.28, 0, ph * 0.18, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([6, 3, 1, 3]);
    ctx.strokeStyle = rgba(col, 0.5);
    ctx.beginPath(); ctx.moveTo(-pw / 2 - 10, 0); ctx.lineTo(pw / 2 + 10, 0); ctx.stroke();
    ctx.setLineDash([]);
    // Cota
    const cy = ph / 2 + H * 0.07, tick = H * 0.035;
    const dimSize = Math.round(clamp(H * 0.09, 9, 18));
    ctx.strokeStyle = rgba(col, 0.6);
    ctx.beginPath();
    ctx.moveTo(-pw / 2, cy); ctx.lineTo(pw / 2, cy);
    ctx.moveTo(-pw / 2, cy - tick); ctx.lineTo(-pw / 2, cy + tick);
    ctx.moveTo(pw / 2, cy - tick); ctx.lineTo(pw / 2, cy + tick);
    ctx.stroke();
    ctx.fillStyle = rgba(col, 0.85);
    ctx.textAlign = 'center';
    ctx.font = `500 ${dimSize}px "Bricolage Grotesque", system-ui, sans-serif`;
    const roomy = W >= 120;   // en escenas chicas los rótulos no caben dentro del plano: se omiten
    if (roomy) ctx.fillText('120 mm', 0, cy + tick + dimSize);
    ctx.textAlign = 'left';
    ctx.font = `600 ${Math.round(clamp(H * 0.085, 10, 20))}px "Bricolage Grotesque", system-ui, sans-serif`;
    if (roomy) ctx.fillText('Plano de ejemplo', -W / 2 + 8, -H / 2 + clamp(H * 0.11, 12, 24));
  }

  function drawObjects(alpha) {
    for (const o of objects) {
      const st = objState(o);
      const col = st === 'held' ? AMBER : st === 'near' ? BRIGHT : HOLO;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (o.kind === 'cube') drawCube(o, col, st); else drawPanel(o, col, st);
      ctx.restore();
    }
  }

  function drawReticles() {
    for (const key of ['R', 'L']) {
      const h = hands[key];
      if (h.vis < 0.5) continue;
      const engaged = h.ratio < 0.9 || h.holding;
      if (!engaged) continue;
      const c = toScreen(h.pinchPoint);
      const k = view.ppm;
      ctx.save();
      ctx.setLineDash([2, 3]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(HOLO, 0.55);
      ctx.beginPath(); ctx.arc(c.x, c.y, T_GRAB * 0.06 * k, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = rgba(h.pinching ? AMBER : HOLO, 0.9);
      ctx.beginPath(); ctx.arc(c.x, c.y, clamp(h.ratio, 0.04, 1) * 0.06 * k, 0, Math.PI * 2); ctx.stroke();
      if (h.holding) {
        // Arcos que giran mientras sostienes algo: el sistema "siente" el agarre.
        const a0 = reduceMotion ? 0 : app.simClock * 2.2;
        ctx.strokeStyle = rgba(AMBER, 0.75);
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, 0.032 * k, a0 + (i * Math.PI * 2) / 3, a0 + (i * Math.PI * 2) / 3 + 0.9);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  function drawPulses() {
    for (const p of app.pulses) {
      const age = (app.simClock - p.t0) / 0.6;
      const c = toScreen(p.pos);
      ctx.strokeStyle = rgba(p.col, (1 - age) * 0.8);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, (0.02 + 0.07 * age) * view.ppm, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function drawScaleGuides() {
    for (const o of objects) {
      if (o.holders.length < 2) continue;
      const a = toScreen(hands[o.holders[0]].pinchPoint);
      const b = toScreen(hands[o.holders[1]].pinchPoint);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rgba(AMBER, 0.8);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '600 15px "Bricolage Grotesque", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = `rgb(${AMBER})`;
      ctx.fillText(`×${o.scale.toFixed(2)}`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 12);
      ctx.restore();
    }
  }

  function drawProjected() {
    const alpha = ease((app.reveal - 0.2) / 0.6);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const calibrating = app.mode === 'demo' && app.t < CALIB_END;
    if (calibrating) drawCalibration();
    else drawFrame(alpha);
    if (!calibrating) {
      drawObjects(alpha);
      drawReticles();
      drawPulses();
      drawScaleGuides();
    }
    ctx.restore();
  }

  // ----- Manos físicas (no las pinta el proyector) -----
  function handShape(P, fill, edge) {
    const S = P.map(toScreen);
    const k = view.ppm;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [style, extra] of [[edge, 2.5], [fill, 0]]) {
      ctx.fillStyle = style;
      ctx.strokeStyle = style;
      ctx.lineWidth = extra;
      ctx.beginPath();
      [0, 1, 2, 5, 9, 13, 17].forEach((i, j) => (j ? ctx.lineTo(S[i].x, S[i].y) : ctx.moveTo(S[i].x, S[i].y)));
      ctx.closePath();
      ctx.fill();
      if (extra) ctx.stroke();
      CHAINS.forEach((chain, ci) => {
        ctx.lineWidth = (ci === 0 ? 0.021 : ci === 4 ? 0.015 : 0.018) * k + extra;
        ctx.beginPath();
        chain.forEach((i, j) => (j ? ctx.lineTo(S[i].x, S[i].y) : ctx.moveTo(S[i].x, S[i].y)));
        ctx.stroke();
      });
      ctx.lineWidth = 0.05 * k + extra;
      ctx.beginPath(); ctx.moveTo(S[0].x, S[0].y); ctx.lineTo(S[0].x - (S[9].x - S[0].x) * 0.5, S[0].y - (S[9].y - S[0].y) * 0.5); ctx.stroke();
    }
  }

  function drawHands() {
    for (const key of ['L', 'R']) {
      const h = hands[key];
      if (!h.smooth || h.vis < 0.02) continue;
      ctx.save();
      ctx.globalAlpha = h.vis;
      // Sombra: el proyector está del lado opuesto a la persona, así que la sombra cae hacia ella.
      handShape(h.smooth.map((p) => [p[0], p[1] + p[2] * 0.9, 0]), 'rgba(0,0,0,0.38)', 'rgba(0,0,0,0.38)');
      handShape(h.smooth, 'rgb(176,156,146)', 'rgb(112,96,90)');
      // Puntos que detecta la cámara.
      const S = h.smooth.map(toScreen);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rgba(HOLO, 0.85);
      ctx.beginPath();
      for (const [i, j] of BONES) { ctx.moveTo(S[i].x, S[i].y); ctx.lineTo(S[j].x, S[j].y); }
      ctx.stroke();
      for (let i = 0; i < 21; i++) {
        const hot = h.pinching && (i === 4 || i === 8);
        ctx.fillStyle = hot ? `rgb(${AMBER})` : 'rgb(7,19,29)';
        ctx.strokeStyle = hot ? `rgb(${AMBER})` : rgba(HOLO, 1);
        ctx.beginPath(); ctx.arc(S[i].x, S[i].y, TIPS.includes(i) ? 3 : 2.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.font = '500 12px "Bricolage Grotesque", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(243,237,226,0.85)';
      const w = toScreen([h.smooth[0][0], h.smooth[0][1] + 0.07]);
      ctx.fillText(h.label, w.x, w.y);
      ctx.restore();
    }
  }

  function render() {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    drawSurroundings();
    drawProjected();
    if (app.view === 'mesa') drawHands();
  }

  // ---------- Textos de la interfaz ----------
  const captionEl = document.getElementById('caption');
  const cueEl = document.getElementById('cue');
  const cueEyebrow = document.getElementById('cue-eyebrow');
  const cueSub = document.getElementById('cue-sub');
  const rotationHint = document.getElementById('rotation-hint');
  const manualNote = document.getElementById('manual-note');
  const modeStatus = document.getElementById('mode-status');
  const srStatus = document.getElementById('sr-status');
  const timelineEl = document.getElementById('timeline');
  const viewTag = document.getElementById('cam-tag');
  const btnPlay = document.getElementById('btn-play');
  const btnRestart = document.getElementById('btn-restart');
  const btnDemo = document.getElementById('btn-demo');
  const btnManual = document.getElementById('btn-manual');
  const viewButtons = [...document.querySelectorAll('button[data-view]')];
  const manualBar = document.getElementById('manual-bar');
  const manualKeys = document.getElementById('manual-keys');
  const btnGrab = document.getElementById('btn-grab');
  const btnTurnLeft = document.getElementById('btn-turn-left');
  const btnTurnRight = document.getElementById('btn-turn-right');
  const SCENE_LABEL = canvas.getAttribute('aria-label');

  // Frase de rotación: la mantiene el chat de rotación. Aquí solo se decide dónde y cuándo se muestra.
  const ROTATION_HINT = 'Usa la rueda para girarla.';
  rotationHint.textContent = ROTATION_HINT;
  // La nota del modo manual nombra el puntero que se está usando.
  const MANUAL_NOTE_MOUSE = manualNote.textContent.trim();
  const MANUAL_NOTE_TOUCH = 'Con un dedo solo mueves una mano: el zoom con dos manos se ve en la demo.';
  const MANUAL_NOTE_KEYS = 'Con el teclado solo mueves una mano: el zoom con dos manos se ve en la demo.';

  // Avisos para lectores de pantalla: solo cambios significativos (modo, capítulo, agarre, liberación),
  // nunca valores por cuadro ni diagnósticos.
  let announceTimer = 0;
  function announce(text) {
    clearTimeout(announceTimer);
    srStatus.textContent = '';
    announceTimer = setTimeout(() => { srStatus.textContent = text; }, 60);
  }
  // Lo que se proyecta en el plano. Lo elige la galería (gallery.js) con el evento «stark:plan».
  // Sin imagen se dibuja el plano de ejemplo de siempre. Solo cambia el dibujo: el plano se agarra,
  // se mueve y se agranda igual que antes.
  const plan = { name: 'Plano de ejemplo', image: null };
  document.addEventListener('stark:plan', (e) => {
    plan.name = e.detail.name;
    plan.image = e.detail.image || null;
    // «silent»: al abrir la página se restaura lo que había; eso no se anuncia.
    if (!e.detail.silent) announce(`En el plano: ${plan.name}.`);
  });

  const gestureItems = Object.fromEntries([...document.querySelectorAll('[data-gesture]')].map((el) => [el.dataset.gesture, el]));
  const out = {
    vision: document.getElementById('v-vision'),
    motion: document.getElementById('v-motion'),
    gesture: document.getElementById('v-gesture'),
    obj: document.getElementById('v-3d'),
    ui: document.getElementById('v-ui'),
  };

  const tlButtons = CHAPTERS.map((c, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = `<span class="num">${i + 1}</span>${c.name}<span class="fill"></span>`;
    b.addEventListener('click', () => {
      if (app.mode !== 'demo') return;
      jumpTo(c.t + 0.0001);
      app.playing = true;
      syncButtons();
      updateHud();
      announce(`Capítulo ${i + 1} de ${CHAPTERS.length}: ${c.name}.`);
    });
    li.appendChild(b);
    timelineEl.appendChild(li);
    return b;
  });

  function chapterAt(t) {
    let idx = 0;
    CHAPTERS.forEach((c, i) => { if (t >= c.t) idx = i; });
    return idx;
  }

  const pct = (v) => `${(v * 100).toFixed(1)}%`;
  const deg = (r) => Math.round((r * 180) / Math.PI);
  const setHtml = (el, html) => { if (el.innerHTML !== html) el.innerHTML = html; };

  // ----- Instrucción contextual del modo manual -----
  // Sale del estado real de la simulación, no de lo que hace el puntero:
  // «agarrado» solo cuando 3D ya sostiene el objeto; «soltado» solo cuando Gesture confirmó la liberación.
  const RELEASE_NOTICE_S = 1.8;   // cuánto tiempo se muestra «Objeto soltado»
  const STAGE_DWELL_MS = 300;     // evita parpadeos entre «acércate» y «pulsa» en el borde del objeto
  let pointerKind = window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
  let cueStage = { id: 'approach', since: 0 };
  const isSoft = (s) => s === 'approach' || s === 'ready';

  function manualStageNow() {
    if (objects.some((o) => o.holders.includes('R'))) return 'held';
    if (app.simClock - app.releasedAt < RELEASE_NOTICE_S) return 'released';
    if (hands.R.vis > 0.5 && hands.R.pinching) return 'pressed-empty';   // pulsa, pero no hay objeto bajo la mano
    if (objects.some((o) => objState(o) === 'near')) return 'ready';      // la mano puede agarrar un objeto
    return 'approach';
  }

  const MANUAL_STAGES = ['approach', 'ready', 'pressed-empty', 'held', 'released'];
  const INPUT_KINDS = ['mouse', 'touch', 'keyboard'];
  // kind: cómo se mueve la mano. lock: el agarre está sostenido con «Agarrar» o Espacio (no hace falta
  // mantener pulsado; se suelta con «Soltar» o Espacio otra vez).
  function manualCueText(stage, kind, art, lock) {
    const keys = kind === 'keyboard';
    const touch = kind === 'touch';
    switch (stage) {
      case 'held':
        if (keys) return ['Muévelo con las flechas', 'Pulsa Espacio para dejarlo aquí'];
        return ['Arrastra para moverlo', lock ? 'Pulsa «Soltar» para dejarlo aquí' : touch ? 'Levanta el dedo para dejarlo aquí' : 'Suelta el botón para dejarlo aquí'];
      case 'released':
        return ['Objeto soltado', ''];
      case 'pressed-empty':
        if (keys) return ['Aquí no hay objeto', 'Pulsa Espacio y lleva la mano al cubo'];
        return ['Aquí no hay objeto', lock ? 'Pulsa «Soltar» y lleva la mano al cubo' : touch ? 'Levanta el dedo y ponlo sobre el cubo' : 'Suelta el botón y pulsa sobre el cubo'];
      case 'ready':
        return [keys ? `Pulsa Espacio para agarrar ${art}` : `Mantén pulsado sobre ${art}`, ''];
      default:
        return [keys ? 'Lleva la mano al cubo con las flechas' : touch ? 'Pon el dedo sobre el cubo' : 'Mueve el mouse hacia el cubo', ''];
    }
  }
  function manualCue(stage) {
    const near = objects.find((o) => objState(o) === 'near');
    return manualCueText(stage, pointerKind, near ? near.art : 'el cubo', manual.grabLock);
  }

  // Alto reservado para la instrucción: copias invisibles de todas las frases posibles de cada modo,
  // apiladas en la misma celda que la frase visible. El bloque mide lo que la frase más larga a ese
  // ancho, así los controles de abajo no se mueven al cambiar de capítulo o de estado.
  (function buildCueSizers() {
    const manualPairs = [];
    for (const s of MANUAL_STAGES) for (const kind of INPUT_KINDS) for (const lock of [false, true]) for (const o of objects) manualPairs.push(manualCueText(s, kind, o.art, lock));
    const sets = {
      demo: { main: [...CHAPTERS.map((c) => c.caption), RESET_CAPTION], sub: [] },
      manual: { main: manualPairs.map((p) => p[0]), sub: manualPairs.map((p) => p[1]) },
    };
    for (const [slot, el, cls] of [['main', captionEl, 'cue-main'], ['sub', cueSub, 'cue-sub']]) {
      for (const [mode, set] of Object.entries(sets)) {
        for (const text of new Set(set[slot].filter(Boolean))) {
          const p = document.createElement('p');
          p.className = `${cls} cue-sizer`;
          p.dataset.for = mode;
          p.setAttribute('aria-hidden', 'true');
          p.textContent = text;
          el.parentElement.appendChild(p);
        }
      }
    }
  })();

  function setCue(stage, eyebrow, main, sub) {
    cueEl.dataset.stage = stage;
    if (cueEyebrow.textContent !== eyebrow) cueEyebrow.textContent = eyebrow;
    if (cueSub.textContent !== sub) cueSub.textContent = sub;
    if (captionEl.textContent !== main) {
      captionEl.textContent = main;
      captionEl.classList.remove('is-swap');   // transición breve; el CSS la quita con prefers-reduced-motion
      void captionEl.offsetWidth;
      captionEl.classList.add('is-swap');
    }
  }

  function updateHud() {
    let chIdx = -1;
    const holding = objects.some((x) => x.holders.length);
    if (app.mode === 'manual') {
      const now = performance.now();
      let stage = manualStageNow();
      if (stage !== cueStage.id) {
        if (isSoft(stage) && isSoft(cueStage.id) && now - cueStage.since < STAGE_DWELL_MS) stage = cueStage.id;
        else {
          cueStage = { id: stage, since: now };
          if (stage === 'held') announce(`Objeto agarrado. ${manualCue('held')[0]}.`);
          else if (stage === 'released') announce('Objeto soltado.');
        }
      }
      const [main, sub] = manualCue(stage);
      // Indicador de estado: solo cuando hay algo que confirmar (el modo ya se ve en las rutas).
      const state = stage === 'held' ? 'Agarre activo' : stage === 'ready' ? 'Listo para agarrar' : '';
      setCue(stage, state, main, sub);
    } else {
      chIdx = chapterAt(app.t);
      const main = app.t >= RESET_T ? RESET_CAPTION : CHAPTERS[chIdx].caption;
      // El capítulo ya se ve en la línea de tiempo; aquí solo se marca el agarre activo.
      setCue(holding ? 'held' : 'demo', holding ? 'Agarre activo' : '', main, '');
    }
    rotationHint.hidden = !(app.mode === 'manual' && pointerKind === 'mouse');   // la rueda no existe en táctil
    const note = pointerKind === 'touch' ? MANUAL_NOTE_TOUCH : pointerKind === 'keyboard' ? MANUAL_NOTE_KEYS : MANUAL_NOTE_MOUSE;
    if (manualNote.textContent !== note) manualNote.textContent = note;

    tlButtons.forEach((b, i) => {
      const start = CHAPTERS[i].t;
      const end = i + 1 < CHAPTERS.length ? CHAPTERS[i + 1].t : DURATION;
      const p = app.t <= start ? 0 : app.t >= end ? 1 : (app.t - start) / (end - start);
      b.style.setProperty('--p', p.toFixed(3));   // el CSS descubre la estela espectral sin comprimirla
      if (i === chIdx) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });

    const calibrating = app.mode === 'demo' && app.t < CALIB_END;
    const found = calibrating ? clamp(Math.floor((app.t - 1.0) / 0.35) + 1, 0, 4) : 4;
    const seen = ['R', 'L'].filter((k) => hands[k].vis > 0.5);
    const visionTail = calibrating ? `Calibrando: ${found} de 4 marcas` : 'Cámara calibrada con la mesa';
    setHtml(out.vision, seen.length
      ? `${seen.length === 2 ? '2 manos' : '1 mano'}, ${seen.length * 21} puntos<br><span class="dim">${visionTail}</span>`
      : `Sin manos a la vista<br><span class="dim">${visionTail}</span>`);

    if (seen.length) {
      const raw = seen.reduce((s, k) => s + hands[k].errRaw, 0) / seen.length;
      const sm = seen.reduce((s, k) => s + hands[k].errSmooth, 0) / seen.length;
      setHtml(out.motion, `Crudo ${pct(raw)}, suavizado ${pct(sm)}<br><span class="dim">Error medio respecto a la palma</span>`);
    } else {
      setHtml(out.motion, 'Sin datos<br><span class="dim">Esperando a Vision</span>');
    }

    const line = (k) => {
      const h = hands[k];
      if (h.vis <= 0.5) return `<span class="dim">${h.label}: no detectada</span>`;
      const text = `${h.label}: ${h.state.toLowerCase()} (${h.ratio.toFixed(2)})`;
      return h.pinching ? `<span class="hi">${text}</span>` : text;
    };
    setHtml(out.gesture, `${line('R')}<br>${line('L')}`);

    const o = objects.find((x) => x.holders.length) || objects[0];
    const stText = o.holders.length >= 2 ? 'con dos manos' : o.holders.length === 1 ? 'agarrado' : 'libre';
    const head = `${o.name} ${stText}`;
    setHtml(out.obj, `${o.holders.length ? `<span class="hi">${head}</span>` : head}<br><span class="dim">Giro ${deg(wrapAngle(o.rot))}°, tamaño ${o.scale.toFixed(2)}×</span>`);

    const ev = app.lastEvent;
    setHtml(out.ui, ev
      ? `${ev.text}<br><span class="dim">Hace ${Math.max(0, app.simClock - ev.t).toFixed(1)} s</span>`
      : 'Esperando gestos<br><span class="dim">Sin eventos todavía</span>');

    const held1 = objects.some((x) => x.holders.length === 1);
    const held2 = objects.some((x) => x.holders.length >= 2);
    const rotating = objects.some((x) => x.holders.length === 1 && x.rotSpeed > 0.35);
    const active = {
      seleccion: held1 && !rotating,
      rotacion: rotating,
      escalado: held2,
      liberacion: app.simClock - app.releasedAt < 1.0,
    };
    for (const [id, el] of Object.entries(gestureItems)) el.classList.toggle('is-active', !!active[id]);
  }

  function syncButtons() {
    const manualOn = app.mode === 'manual';
    btnPlay.textContent = app.playing ? 'Pausar' : 'Reproducir';
    btnPlay.disabled = manualOn;
    // Los controles de la demo se quedan en su sitio y se desactivan en modo manual: así nada se mueve.
    tlButtons.forEach((b) => { b.disabled = manualOn; });
    btnDemo.textContent = manualOn ? 'Volver a la demo' : 'Ver la demo';
    btnDemo.setAttribute('aria-pressed', String(!manualOn));
    btnManual.setAttribute('aria-pressed', String(manualOn));
    modeStatus.innerHTML = manualOn
      ? 'Modo actual: <strong>Manual</strong>, tú mueves la mano'
      : 'Modo actual: <strong>Demo guiada</strong>';
    viewButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === app.view)));
    viewTag.hidden = app.view !== 'proyector';
    manualNote.hidden = !manualOn;
    canvas.classList.toggle('is-manual', manualOn);
    // En modo manual la escena se maneja también con el teclado: se puede enfocar y dice cómo.
    manualBar.hidden = !manualOn;
    if (manualOn) {
      canvas.tabIndex = 0;
      canvas.setAttribute('role', 'application');
      canvas.setAttribute('aria-label', 'Mesa en modo manual: mueves la mano simulada');
      canvas.setAttribute('aria-describedby', 'manual-keys');
    } else {
      canvas.removeAttribute('tabindex');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', SCENE_LABEL);
      canvas.removeAttribute('aria-describedby');
    }
    document.body.dataset.mode = app.mode;
  }

  // ---------- Controles ----------
  btnPlay.addEventListener('click', () => {
    if (app.mode !== 'demo') return;
    app.playing = !app.playing;
    syncButtons();
    announce(app.playing ? 'Demo en reproducción.' : 'Demo en pausa.');
  });
  btnRestart.addEventListener('click', () => {
    if (app.mode === 'manual') { resetScene(); setGrabLock(false); }
    else { jumpTo(0); app.playing = true; }
    syncButtons();
    updateHud();
    announce(app.mode === 'manual' ? 'Escena reiniciada.' : 'Demo reiniciada.');
  });

  // Dos rutas siempre visibles: «Ver la demo» / «Volver a la demo» y «Mover la mano».
  function setMode(next) {
    if (next === app.mode) return;
    if (next === 'manual') {
      app.mode = 'manual';
      resetScene();
      Object.assign(manual, { inside: false, pinch: 0, pinchTarget: 0, yaw: 0, pressed: false });
      setGrabLock(false);
      cueStage = { id: 'approach', since: 0 };
      syncButtons();
      updateHud();
      announce(`Modo manual. ${manualCue('approach')[0]}.`);
    } else {
      app.mode = 'demo';
      jumpTo(0);
      app.playing = true;
      syncButtons();
      updateHud();
      announce(`Demo guiada. Capítulo 1 de ${CHAPTERS.length}: ${CHAPTERS[0].name}.`);
    }
  }
  btnDemo.addEventListener('click', () => setMode('demo'));
  btnManual.addEventListener('click', () => setMode('manual'));
  // Al abrir «Detalles de la simulación» en escritorio, el riel se desplaza lo justo para verlos.
  // La escena no se toca: el panel vive dentro del riel.
  const simDetails = document.getElementById('sim-details');
  simDetails.addEventListener('toggle', () => {
    if (simDetails.open && window.matchMedia('(min-width: 960px)').matches) {
      simDetails.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  });
  viewButtons.forEach((b) => b.addEventListener('click', () => {
    app.view = b.dataset.view;
    syncButtons();
    announce(`Escena: ${b.querySelector('.opt-title').textContent}.`);
  }));

  function pointerToTarget(e) {
    const [x, y] = toTable(e.offsetX, e.offsetY);
    manual.target = [clamp(x, -PROJ.w / 2, PROJ.w / 2), clamp(y, -PROJ.h / 2, PROJ.h / 2 + 0.1)];
    manual.inside = true;
  }
  // Pellizca mientras el botón o el dedo están apretados, o mientras el agarre está sostenido
  // con «Agarrar» o Espacio (así se puede agarrar y girar sin mantener nada pulsado).
  function syncPinch() { manual.pinchTarget = manual.pressed || manual.grabLock ? 1 : 0; }
  function setGrabLock(on) {
    manual.grabLock = on;
    if (on) manual.inside = true;
    syncPinch();
    btnGrab.textContent = on ? 'Soltar' : 'Agarrar';
  }

  canvas.addEventListener('pointermove', (e) => { if (app.mode === 'manual') pointerToTarget(e); });
  canvas.addEventListener('pointerdown', (e) => {
    if (app.mode !== 'manual') return;
    canvas.setPointerCapture(e.pointerId);
    pointerToTarget(e);
    manual.pressed = true;
    syncPinch();
  });
  // Recuerda si el último puntero fue táctil, para no ofrecer en el texto lo que el táctil no tiene
  // (pasar el mouse por encima, la rueda). El teclado se anota en su propio evento.
  const noteKind = (e) => { pointerKind = e.pointerType === 'touch' ? 'touch' : 'mouse'; manualKeys.hidden = true; };
  canvas.addEventListener('pointerdown', noteKind, true);
  canvas.addEventListener('pointermove', noteKind, true);
  const lift = () => { manual.pressed = false; syncPinch(); };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  // Con el mouse, la mano se va al salir de la escena. Con el dedo se queda donde lo levantaste: así
  // «Agarrar» y los botones de giro tienen sobre qué actuar.
  canvas.addEventListener('pointerleave', (e) => {
    if (manual.pinchTarget === 0 && e.pointerType !== 'touch') manual.inside = false;
  });

  // Giro de la mano: la fórmula es la de la rueda, que mantiene el chat de rotación. El teclado y los
  // botones solo la reutilizan, con el paso de una muesca de la rueda.
  const WHEEL_NOTCH = 100;
  function turnHand(deltaY) { manual.yaw = clamp(manual.yaw + deltaY * 0.0025, -1.3, 1.3); }
  canvas.addEventListener('wheel', (e) => {
    if (app.mode !== 'manual') return;
    e.preventDefault();
    turnHand(e.deltaY);
  }, { passive: false });

  // Teclado, con la escena enfocada: flechas para mover (con Mayús, más rápido), Espacio o Enter para
  // agarrar y soltar, Q y E para girar.
  const MOVE_STEP = PROJ.w / 50;   // 2,8 cm de mesa por pulsación
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  canvas.addEventListener('keydown', (e) => {
    if (app.mode !== 'manual' || e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (ARROWS[key]) {
      const step = MOVE_STEP * (e.shiftKey ? 4 : 1);
      const [x, y] = manual.target;
      manual.target = [clamp(x + ARROWS[key][0] * step, -PROJ.w / 2, PROJ.w / 2), clamp(y + ARROWS[key][1] * step, -PROJ.h / 2, PROJ.h / 2 + 0.1)];
      manual.inside = true;
    } else if (key === ' ' || key === 'Enter') {
      if (!e.repeat) setGrabLock(!manual.grabLock);
    } else if (key === 'q') {
      manual.inside = true;
      turnHand(-WHEEL_NOTCH);
    } else if (key === 'e') {
      manual.inside = true;
      turnHand(WHEEL_NOTCH);
    } else {
      return;
    }
    e.preventDefault();
    pointerKind = 'keyboard';
    manualKeys.hidden = false;
  });
  // Al enfocar la escena con el teclado (no con un clic) aparecen la guía de teclas y la mano, y los
  // textos pasan a hablar de teclas.
  canvas.addEventListener('focus', () => {
    if (app.mode !== 'manual' || !canvas.matches(':focus-visible')) return;
    pointerKind = 'keyboard';
    manual.inside = true;
    manualKeys.hidden = false;
  });
  canvas.addEventListener('blur', () => { manualKeys.hidden = true; });

  // Botones sobre la escena: lo mismo que el teclado, para el dedo y para quien no usa la rueda.
  btnGrab.addEventListener('click', () => { if (app.mode === 'manual') setGrabLock(!manual.grabLock); });
  btnTurnLeft.addEventListener('click', () => { if (app.mode === 'manual') { manual.inside = true; turnHand(-WHEEL_NOTCH); } });
  btnTurnRight.addEventListener('click', () => { if (app.mode === 'manual') { manual.inside = true; turnHand(WHEEL_NOTCH); } });

  // ---------- Bucle principal ----------
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let last = 0, acc = 0, hudAt = 0;

  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    app.frame++;
    if (app.reveal < 1) app.reveal = Math.min(1, app.reveal + dt / 1.2);
    if (app.mode === 'manual' || app.playing) {
      acc += dt;
      while (acc >= SIM_DT) { step(SIM_DT); acc -= SIM_DT; }
    }
    render();
    if (now - hudAt > 100) { updateHud(); hudAt = now; }
    requestAnimationFrame(frame);
  }

  resize();
  new ResizeObserver(resize).observe(sceneWrap);
  resetScene();
  // ?t=8.2 abre la demo pausada en ese segundo; ?vista=proyector cambia la vista.
  const params = new URLSearchParams(location.search);
  const startAt = parseFloat(params.get('t'));
  if (params.get('vista') === 'proyector') app.view = 'proyector';
  if (Number.isFinite(startAt)) {
    app.reveal = 1;
    jumpTo(clamp(startAt, 0, DURATION - 0.1));
    app.playing = false;
  } else if (reduceMotion) {
    app.reveal = 1;
    jumpTo(8.2);
    app.playing = false;
  }
  syncButtons();
  updateHud();
  requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });

  // Acceso para depurar desde la consola.
  window.__stark = { app, hands, objects, jumpTo };
})();
