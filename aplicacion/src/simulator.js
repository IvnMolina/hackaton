// Simulador: manos falsas manejadas con el mouse, para trabajar sin cámara ni proyector.
// Entrega cuadros con el mismo formato que Vision, así que el resto del código no
// distingue si las manos son reales o simuladas.
//
//   Mover el mouse        mano 1
//   Mantener presionado   pellizcar
//   Rueda                 girar la mano como perilla
//   Tecla S               deja una segunda mano pellizcando donde está el puntero;
//                         otra vez S la quita. Sirve para probar el zoom con dos manos.

import { clamp } from './geom.js';

// Modelo de mano (mismo orden de 21 puntos que MediaPipe), en "palmas": el largo de la
// palma mide casi 1. x a lo ancho de la mano, y hacia los dedos, z hacia arriba.
const CURL_MAX = [1.6, 1.7, 1.0];
const FINGERS = [
  { mcp: [-0.09, 0.98, 0], spread: -0.02, seg: [0.48, 0.3, 0.23] },
  { mcp: [0.12, 0.93, 0], spread: 0.07, seg: [0.45, 0.28, 0.22] },
  { mcp: [0.3, 0.82, 0], spread: 0.17, seg: [0.35, 0.22, 0.19] },
];
const INDEX = { mcp: [-0.3, 0.92, 0], spread: -0.1, seg: [0.44, 0.27, 0.21] };
const THUMB = { cmc: [-0.2, 0.2, -0.1], mcp: [-0.4, 0.56, -0.36], ip: [-0.62, 0.76, -0.42], tip: [-0.8, 0.94, -0.46] };

// Tamaño de la mano en unidades de mesa por "palma": 0.07 ≈ 10 cm con la imagen de 1.40 m.
const HAND_SIZE = 0.07;
const NOISE = 0.0015;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function finger(f, curl) {
  const points = [f.mcp];
  let p = f.mcp;
  let angle = 0;
  for (let j = 0; j < 3; j++) {
    angle += curl * CURL_MAX[j];
    const c = Math.cos(angle);
    p = add(p, scale([Math.sin(f.spread) * c, Math.cos(f.spread) * c, -Math.sin(angle)], f.seg[j]));
    points.push(p);
  }
  return points;
}

// pinch: 0 = mano abierta, 1 = pulgar e índice juntos.
function handModel(pinch) {
  const index = finger(INDEX, 0.06 + 0.44 * pinch);
  const others = FINGERS.map((f) => finger(f, 0.05 + 0.3 * pinch));
  const tip = lerp(THUMB.tip, add(index[3], [-0.03, -0.02, 0.01]), pinch);
  const ip = lerp(THUMB.ip, add(lerp(THUMB.mcp, tip, 0.55), [-0.06, -0.03, 0.02]), pinch);
  return [[0, 0, 0], THUMB.cmc, THUMB.mcp, ip, tip, ...index, ...others[0], ...others[1], ...others[2]];
}

// El punto donde se juntan pulgar e índice queda justo bajo el puntero.
const PIVOT = (() => {
  const m = handModel(1);
  return scale(add(m[4], m[8]), 0.5);
})();

export function createSimulator(target) {
  const main = { x: 0.5, y: 0.5, pinch: 0, goal: 0, yaw: 0, visible: false };
  let second = null;

  target.addEventListener('pointermove', (e) => {
    main.x = e.clientX / window.innerWidth;
    main.y = e.clientY / window.innerHeight;
    main.visible = true;
  });
  target.addEventListener('pointerleave', () => {
    main.visible = false;
  });
  target.addEventListener('pointerdown', () => {
    main.goal = 1;
  });
  window.addEventListener('pointerup', () => {
    main.goal = 0;
  });
  target.addEventListener(
    'wheel',
    (e) => {
      main.yaw += Math.sign(e.deltaY) * 0.12;
      e.preventDefault();
    },
    { passive: false },
  );
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 's' || e.repeat) return;
    second = second ? null : { x: main.x, y: main.y, pinch: 0, goal: 1, yaw: 0, visible: true };
  });

  let last = performance.now();

  // Devuelve un cuadro { t, width, height, hands } como el de Vision.
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const hands = [];
    for (const [hand, side, handedness] of [[main, 1, 'Right'], [second, -1, 'Left']]) {
      if (!hand?.visible) continue;
      // El pellizco no es instantáneo: tarda ~1/6 s en cerrarse, como una mano real.
      hand.pinch += clamp(hand.goal - hand.pinch, -dt * 6, dt * 6);
      hands.push({ landmarks: landmarks(hand, side, width / height), handedness, score: 0.99 });
    }
    return { t: now, width, height, detectMs: 0, hands };
  }

  return { frame };
}

// Puntos normalizados (0 a 1) como los entregaría la cámara, con un poco de ruido.
function landmarks(hand, side, aspect) {
  const c = Math.cos(hand.yaw);
  const s = Math.sin(hand.yaw);
  return handModel(hand.pinch).map((p) => {
    const q = [(p[0] - PIVOT[0]) * side, p[1] - PIVOT[1], p[2] - PIVOT[2]];
    // Dedos hacia arriba de la pantalla (lejos de la persona), girados por yaw.
    const dx = q[0];
    const dy = -q[1];
    const rx = dx * c - dy * s;
    const ry = dx * s + dy * c;
    return {
      x: hand.x + rx * HAND_SIZE + (Math.random() - 0.5) * NOISE,
      y: hand.y + (ry * HAND_SIZE + (Math.random() - 0.5) * NOISE) * aspect,
      z: q[2] * HAND_SIZE,
    };
  });
}
