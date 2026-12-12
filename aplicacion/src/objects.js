// Objetos proyectados y cómo los mueven las manos.
//
// Cada objeto: { id, kind, name, x, y, angle, scale, holders, anchor }
//   x, y en unidades de mesa; angle en radianes; scale relativa (1 = tamaño original).
//   holders: ids de las manos que lo sostienen (0, 1 o 2).
//   El plano además tiene w y h: cambian con la proporción de la imagen que muestre
//   (ver setPanelAspect).
//   El Mauser 98K es fijo, como el cubo y el plano (ver mauser.js). Su size es medio
//   largo y box, el rectángulo que ocupa visto desde arriba (ver gap).
//   El modelo 3D del operador solo existe mientras hay uno cargado (ver setModel). Su
//   size es el radio de la esfera que lo contiene.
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
  // Acostado de perfil al fondo de la mesa, arriba del cubo y del plano. size 0.2 = 0.4 de
  // largo ≈ 56 cm con el EB-725W a 65" (el de verdad mide 1.11 m).
  // box: medio largo y medio alto de lo que se ve con MAUSER_TILT, en unidades de size.
  { id: 'mauser', kind: 'model', name: 'el Mauser', x: 0.5, y: 0.11, size: 0.2, box: [0.98, 0.21] },
];

// Modelo 3D: aparece abajo al centro, cerca de la persona, sin tapar al cubo ni al plano.
// size 0.08 ≈ 11 cm de radio con el EB-725W a 65"; con las dos manos se puede agrandar.
const MODEL = { id: 'modelo', kind: 'model', name: 'el modelo', x: 0.5, y: 0.47, size: 0.08 };

// Una imagen en el plano ocupa la misma área que el plano de ejemplo, con su proporción,
// sin pasar de este largo por lado (0.36 ≈ 50 cm). Con las dos manos se puede agrandar.
const PANEL = START.find((o) => o.id === 'plano');
const PANEL_MAX_SIDE = 0.36;

function panelSize(aspect) {
  let w = Math.sqrt(PANEL.w * PANEL.h * aspect);
  let h = w / aspect;
  const fit = Math.min(1, PANEL_MAX_SIDE / Math.max(w, h));
  w *= fit;
  h *= fit;
  return { w, h };
}

export function createObjects(getBounds) {
  let panel = { w: PANEL.w, h: PANEL.h };
  let hasModel = false;
  const startList = () => [...START, ...(hasModel ? [MODEL] : [])].map(fresh);
  let list = startList();

  function fresh(o) {
    return { ...o, ...(o.id === PANEL.id ? panel : {}), angle: 0, scale: 1, holders: [], anchor: null };
  }

  // Radio para agarrar, sin contar el margen.
  function radius(o) {
    const base = o.kind === 'cube' ? o.size * 0.75 : o.kind === 'model' ? o.size * 0.9 : Math.hypot(o.w, o.h) / 2;
    return base * o.scale;
  }

  // Distancia del punto a la orilla del objeto (negativa si está dentro). Un objeto con box
  // (el Mauser) es largo y delgado: se mide a su rectángulo, girado con él, para que no se
  // agarre desde muy lejos de su orilla. Los demás, a un círculo.
  function gap(o, point) {
    if (!o.box) return dist(point, [o.x, o.y]) - radius(o);
    const dx = point[0] - o.x;
    const dy = point[1] - o.y;
    const cos = Math.cos(o.angle);
    const sin = Math.sin(o.angle);
    const qx = Math.abs(dx * cos + dy * sin) - o.box[0] * o.size * o.scale;
    const qy = Math.abs(dy * cos - dx * sin) - o.box[1] * o.size * o.scale;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
  }

  // El objeto más cercano bajo el punto que todavía acepte otra mano.
  function pick(point, handId) {
    let best = null;
    let bestGap = Infinity;
    for (const o of list) {
      if (o.holders.length >= 2 || o.holders.includes(handId)) continue;
      const g = gap(o, point);
      if (g <= CONFIG.grabMargin && g < bestGap) {
        best = o;
        bestGap = g;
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
      list = startList();
    },
    // Pone (true) o quita (false) el modelo 3D. Al cambiar de modelo sigue siendo el mismo
    // objeto: conserva dónde está, su giro y su tamaño.
    setModel(on) {
      const o = list.find((obj) => obj.id === MODEL.id);
      if (on && !o) list.push(fresh(MODEL));
      if (!on && o) list = list.filter((obj) => obj !== o);
      hasModel = on;
    },
    // Ajusta el plano a la proporción (ancho ÷ alto) de la imagen que muestra; null lo
    // regresa al tamaño del plano de ejemplo. Conserva dónde está, su giro y su escala.
    setPanelAspect(aspect) {
      panel = aspect > 0 ? panelSize(aspect) : { w: PANEL.w, h: PANEL.h };
      const o = list.find((obj) => obj.id === PANEL.id);
      if (o) Object.assign(o, panel);
    },
  };
}
