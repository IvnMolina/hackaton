// Gesture: decide si cada mano está pellizcando y calcula dónde y con qué ángulo.
//
// Entrada: las manos de Motion. Salida, una entrada por mano:
//   { id, label, seen, lost, ratio, pinching, started, ended, point, angle }
//   ratio     distancia pulgar-índice ÷ largo de la palma (0 = dedos juntos)
//   started   empezó a pellizcar en este cuadro
//   ended     dejó de pellizcar en este cuadro (o la mano se perdió)
//   lost      la mano desapareció del todo (ended también es true)
//   point     punto medio entre pulgar e índice, en unidades de mesa. Sirve para decidir
//             qué objeto se agarra y para dibujar la retícula.
//   grip      centro de la palma, en unidades de mesa. Sirve para mover el objeto: no se
//             desplaza al abrir o cerrar los dedos, así el objeto no se corre al soltarlo.
//   angle     dirección muñeca → nudillo del medio en la mesa, en radianes.
//             Girar la mano como perilla cambia este ángulo.

import { CONFIG } from './config.js';
import { dist, mid } from './geom.js';

export function createGesture() {
  const memory = new Map(); // id → { pinching, label }

  function update(tracks) {
    const out = [];
    const present = new Set();

    for (const track of tracks) {
      present.add(track.id);
      const state = memory.get(track.id) ?? { pinching: false, label: track.label };
      const palm = dist(track.image[0], track.image[9]);
      const ratio = palm > 0 ? dist(track.image[4], track.image[8]) / palm : Infinity;

      let started = false;
      let ended = false;
      // Solo se decide con manos vistas en este cuadro; si está perdida se mantiene el estado.
      if (track.seen) {
        if (!state.pinching && ratio < CONFIG.pinch.grab) {
          state.pinching = true;
          started = true;
        } else if (state.pinching && ratio > CONFIG.pinch.release) {
          state.pinching = false;
          ended = true;
        }
      }
      memory.set(track.id, state);

      const t = track.table;
      out.push({
        id: track.id,
        label: track.label,
        seen: track.seen,
        lost: false,
        ratio,
        pinching: state.pinching,
        started,
        ended,
        point: mid(t[4], t[8]),
        grip: palmCenter(t),
        angle: Math.atan2(t[9][1] - t[0][1], t[9][0] - t[0][0]),
      });
    }

    // Manos que desaparecieron del todo: si estaban pellizcando, sueltan.
    for (const [id, state] of memory) {
      if (present.has(id)) continue;
      if (state.pinching) {
        out.push({ id, label: state.label, seen: false, lost: true, ratio: Infinity, pinching: false, started: false, ended: true, point: null, grip: null, angle: 0 });
      }
      memory.delete(id);
    }
    return out;
  }

  return {
    update,
    reset() {
      memory.clear();
    },
  };
}

// Promedio de la muñeca y los cuatro nudillos (0, 5, 9, 13, 17).
function palmCenter(t) {
  const ids = [0, 5, 9, 13, 17];
  let x = 0;
  let y = 0;
  for (const i of ids) {
    x += t[i][0];
    y += t[i][1];
  }
  return [x / ids.length, y / ids.length];
}
