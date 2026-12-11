// Objetos proyectados y cómo los mueven las manos.
//
// Cada objeto: { id, kind, name, x, y, angle, scale, holders, anchor }
//   x, y en unidades de mesa; angle en radianes; scale relativa (1 = tamaño original).
//   holders: ids de las manos que lo sostienen (0, 1 o 2).
//
// Reglas (decididas por el equipo):
//   - Pellizcar sobre un objeto lo agarra; separar los dedos lo suelta donde está.
//   - Con una mano: se mueve sobre la mesa y gira como perilla.
//   - Con dos manos pellizcando el mismo objeto: se mueve y cambia de tamaño (no gira).
//
// Al agarrar se guarda el estado del objeto y de las manos (anchor). Después, en cada
// cuadro, el objeto = estado guardado + lo que se movieron las manos desde entonces.
// Así el objeto no salta al agarrarlo aunque no lo pellizques justo en el centro.

import { CONFIG } from './config.js';
import { clamp, dist, mid, wrapAngle } from './geom.js';

const START = [
  { id: 'cubo', kind: 'cube', name: 'el cubo', x: 0.3, y: 0.32, size: 0.1 },
  { id: 'plano', kind: 'panel', name: 'el plano', x: 0.66, y: 0.3, w: 0.22, h: 0.14 },
];

export function createObjects(getBounds) {
  let list = START.map(fresh);

  function fresh(o) {
    return { ...o, angle: 0, scale: 1, holders: [], anchor: null };
  }

  // Radio para agarrar, sin contar el margen.
  function radius(o) {
    const base = o.kind === 'cube' ? o.size * 0.75 : Math.hypot(o.w, o.h) / 2;
    return base * o.scale;
  }

  // El objeto más cercano bajo el punto que todavía acepte otra mano.
  function pick(point, handId) {
    let best = null;
    let bestGap = Infinity;
    for (const o of list) {
      if (o.holders.length >= 2 || o.holders.includes(handId)) continue;
      const gap = dist(point, [o.x, o.y]) - radius(o);
      if (gap <= CONFIG.grabMargin && gap < bestGap) {
        best = o;
        bestGap = gap;
      }
    }
    return best;
  }

  function setAnchor(o, byId) {
    // Si alguna mano ya no tiene posición, deja de contar como sostén.
    o.holders = o.holders.filter((id) => byId.has(id));
    const hands = o.holders.map((id) => {
      const g = byId.get(id);
      return { id, grip: [...g.grip], angle: g.angle };
    });
    o.anchor = { x: o.x, y: o.y, angle: o.angle, scale: o.scale, hands };
    if (hands.length === 2) {
      o.anchor.spread = dist(hands[0].grip, hands[1].grip);
      o.anchor.mid = mid(hands[0].grip, hands[1].grip);
    }
  }

  function manipulate(o, byId) {
    const a = o.anchor;
    if (o.holders.length === 1) {
      const g = byId.get(o.holders[0]);
      if (!g?.grip) return;
      const h = a.hands[0];
      o.x = a.x + g.grip[0] - h.grip[0];
      o.y = a.y + g.grip[1] - h.grip[1];
      o.angle = a.angle + wrapAngle(g.angle - h.angle);
    } else if (o.holders.length === 2) {
      const [g1, g2] = o.holders.map((id) => byId.get(id));
      if (!g1?.grip || !g2?.grip) return;
      const m = mid(g1.grip, g2.grip);
      o.x = a.x + m[0] - a.mid[0];
      o.y = a.y + m[1] - a.mid[1];
      // Con las manos muy juntas, unos milímetros de ruido cambiarían mucho el tamaño:
      // por debajo de minScaleSpread se cuenta como si estuvieran a esa distancia.
      const min = CONFIG.minScaleSpread;
      const factor = Math.max(dist(g1.grip, g2.grip), min) / Math.max(a.spread, min);
      o.scale = clamp(a.scale * factor, ...CONFIG.scaleLimits);
    }
    const bounds = getBounds();
    o.x = clamp(o.x, 0, bounds.w);
    o.y = clamp(o.y, 0, bounds.h);
  }

  // Procesa los gestos de un cuadro y devuelve los eventos que pasaron.
  function update(gestures) {
    const events = [];
    const byId = new Map(gestures.filter((g) => g.point).map((g) => [g.id, g]));

    for (const g of gestures) {
      if (!g.ended) continue;
      const o = list.find((obj) => obj.holders.includes(g.id));
      if (!o) continue;
      o.holders = o.holders.filter((id) => id !== g.id);
      setAnchor(o, byId);
      events.push({ type: 'release', label: g.label, object: o, lost: g.lost });
    }

    for (const g of gestures) {
      if (!g.started) continue;
      const o = pick(g.point, g.id);
      if (!o) {
        events.push({ type: 'pinch-empty', label: g.label, point: g.point });
        continue;
      }
      o.holders.push(g.id);
      setAnchor(o, byId);
      events.push({ type: 'grab', label: g.label, object: o, both: o.holders.length === 2, point: g.point });
    }

    for (const o of list) if (o.holders.length) manipulate(o, byId);
    return events;
  }

  return {
    get list() {
      return list;
    },
    update,
    holderOf: (handId) => list.find((o) => o.holders.includes(handId)) ?? null,
    releaseAll() {
      for (const o of list) {
        o.holders = [];
        o.anchor = null;
      }
    },
    reset() {
      list = START.map(fresh);
    },
  };
}
