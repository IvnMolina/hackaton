// Motion: sigue cada mano entre cuadros (le da un número fijo) y suaviza sus puntos.
//
// Entrada: un cuadro de Vision o del simulador
//   { t, width, height, hands: [{ landmarks: 21 × { x, y, z }, handedness, score }] }
// Salida: lista de manos seguidas
//   { id, label, handedness, score, seen, lastSeen, width, height,
//     image: 21 × [x, y] en píxeles de la cámara (para medir el pellizco sin deformarlo),
//     table: 21 × [x, y] en unidades de mesa (para agarrar y dibujar) }
//   seen = false si la mano no apareció en este cuadro pero sigue dentro del margen
//   CONFIG.lostGraceMs (MediaPipe a veces pierde la mano uno o dos cuadros).
//   label = 1 o 2, el número que ve la gente ("Mano 1"). id es interno y nunca se repite.

import { CONFIG } from './config.js';
import { dist } from './geom.js';

export function createMotion() {
  let tracks = [];
  let nextId = 1;

  function update(frame, toTable) {
    const now = frame.t;
    const incoming = frame.hands.map((hand) => ({
      handedness: hand.handedness,
      score: hand.score,
      image: hand.landmarks.map((p) => [p.x * frame.width, p.y * frame.height]),
      table: hand.landmarks.map((p) => toTable(p.x, p.y)),
    }));

    // Empareja cada mano detectada con la mano seguida más cercana (por la muñeca).
    const pairs = [];
    incoming.forEach((hand, i) => {
      for (const track of tracks) pairs.push({ i, track, d: dist(hand.table[0], track.table[0]) });
    });
    pairs.sort((a, b) => a.d - b.d);

    const usedHands = new Set();
    const usedTracks = new Set();
    for (const { i, track, d } of pairs) {
      if (d > CONFIG.matchDistance || usedHands.has(i) || usedTracks.has(track.id)) continue;
      usedHands.add(i);
      usedTracks.add(track.id);
      const hand = incoming[i];
      smooth(track, hand, now);
      track.handedness = hand.handedness;
      track.score = hand.score;
      track.seen = true;
      track.lastSeen = now;
    }

    for (const track of tracks) if (!usedTracks.has(track.id)) track.seen = false;
    tracks = tracks.filter((track) => track.seen || now - track.lastSeen <= CONFIG.lostGraceMs);

    incoming.forEach((hand, i) => {
      if (usedHands.has(i)) return;
      tracks.push({ id: nextId++, label: freeLabel(), ...hand, seen: true, lastSeen: now });
    });

    for (const track of tracks) {
      track.width = frame.width;
      track.height = frame.height;
    }
    return tracks;
  }

  // El número más bajo que no esté en uso: así casi siempre se ven "Mano 1" y "Mano 2".
  function freeLabel() {
    const used = new Set(tracks.map((t) => t.label));
    let label = 1;
    while (used.has(label)) label++;
    return label;
  }

  return {
    update,
    reset() {
      tracks = [];
    },
  };
}

// Suavizado con el filtro «One Euro» (Casiez, Roussel y Vogel, 2012), punto por punto.
// Con el punto quieto suaviza mucho (quita el temblor de la detección) y, cuanto más rápido
// se mueve, menos suaviza (no se queda atrás). Usa el tiempo real entre cuadros: se comporta
// igual con la cámara a 15 o a 30 cuadros por segundo. Ajustes en CONFIG.smoothing.
// El mismo factor se aplica al punto en la mesa y en la imagen, así el pellizco (que se mide
// en la imagen) y la posición (en la mesa) van juntos.
function smooth(track, hand, now) {
  const { minCutoff, beta, dCutoff } = CONFIG.smoothing;
  const dt = Math.max(0.001, (now - track.lastSeen) / 1000);
  const speedAlpha = alpha(dt, dCutoff);
  const speed = track.speed ?? new Array(hand.table.length).fill(0);
  const table = [];
  const image = [];
  for (let i = 0; i < hand.table.length; i++) {
    const f = track.table[i];
    const r = hand.table[i];
    // Velocidad del punto en unidades de mesa por segundo, también suavizada.
    speed[i] += speedAlpha * (Math.hypot(r[0] - f[0], r[1] - f[1]) / dt - speed[i]);
    const a = alpha(dt, minCutoff + beta * speed[i]);
    table.push([f[0] + a * (r[0] - f[0]), f[1] + a * (r[1] - f[1])]);
    const fi = track.image[i];
    const ri = hand.image[i];
    image.push([fi[0] + a * (ri[0] - fi[0]), fi[1] + a * (ri[1] - fi[1])]);
  }
  track.speed = speed;
  track.table = table;
  track.image = image;
}

// Fracción que se acerca al valor nuevo un filtro de paso bajo con esa frecuencia de corte (Hz).
function alpha(dt, cutoff) {
  return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
}
