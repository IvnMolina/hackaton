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
    const alpha = CONFIG.smoothing;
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
      track.image = blend(track.image, hand.image, alpha);
      track.table = blend(track.table, hand.table, alpha);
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

// Suavizado exponencial: se acerca una fracción `alpha` al valor nuevo en cada cuadro.
function blend(previous, next, alpha) {
  return next.map((p, i) => [
    previous[i][0] + alpha * (p[0] - previous[i][0]),
    previous[i][1] + alpha * (p[1] - previous[i][1]),
  ]);
}
