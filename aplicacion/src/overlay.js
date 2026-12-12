// Capa 2D encima de la escena 3D: retículas bajo las manos, pulsos, marcas de
// calibración y mensajes. Es la respuesta visual: la persona ve dónde cree el
// sistema que está su mano y cuánto le falta para agarrar.

import { CONFIG } from './config.js';
import { clamp } from './geom.js';

const HOLO = '159,227,247';
const AMBER = '255,181,71';
const FONT = 'Bahnschrift, "Segoe UI", system-ui, sans-serif';

export function createOverlay(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 1;
  let H = 1;
  let dpr = 1;
  const pulses = [];

  // Unidades de mesa → píxeles (1 unidad = ancho de la ventana).
  const px = (p) => [p[0] * W, p[1] * W];

  function resize(width, height) {
    dpr = Math.min(window.devicePixelRatio, 2);
    W = width;
    H = height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }

  function pulse(point, color = HOLO) {
    if (point) pulses.push({ point, color, t0: performance.now() });
  }

  // state: { phase, marker, gestures, holding, tracks, debug, message, flash }
  //   phase: 'run' | 'calibrating' | 'manual' | 'idle'
  //   marker: índice de la marca a pintar durante la calibración automática, o null
  function draw(state, now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    if (state.phase === 'calibrating') {
      // Solo negro y una marca: cualquier otra luz confundiría a la cámara.
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      if (state.marker !== null) drawMarker(state.marker, '#fff', false);
      return;
    }
    if (state.phase === 'manual') {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      CONFIG.calibration.markers.forEach((_, i) => drawMarker(i, '#fff', true));
      return;
    }

    drawFrame();
    if (now < state.flash) drawCalibratedFlash(now, state.flash);
    if (state.debug) drawDebugPoints(state.tracks);
    for (const g of state.gestures) if (g.point) drawReticle(g, state.holding.has(g.id), now);
    drawPulses(now);
    if (state.message) drawMessage(state.message);
  }

  function drawMarker(i, color, numbered) {
    const [u, v] = CONFIG.calibration.markers[i];
    const x = u * W;
    const y = v * H;
    const r = CONFIG.calibration.markerRadius * W;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (numbered) {
      ctx.font = `700 ${Math.round(r * 1.6)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), x + (u < 0.5 ? r * 2.4 : -r * 2.4), y);
    }
  }

  // Esquinas que marcan el área útil y la palabra STARK.
  function drawFrame() {
    const m = W * 0.025;
    const len = W * 0.04;
    ctx.strokeStyle = `rgba(${HOLO},0.55)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [x, y, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [W - m, H - m, -1, -1], [m, H - m, 1, -1]]) {
      ctx.moveTo(x + sx * len, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + sy * len);
    }
    ctx.stroke();
    ctx.fillStyle = `rgba(${HOLO},0.5)`;
    ctx.font = `700 ${Math.round(W * 0.016)}px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('STARK', W - m - W * 0.012, H - m - W * 0.012);
  }

  // Retícula: el aro punteado es el umbral; el aro sólido se cierra al juntar los dedos
  // y coincide con el punteado justo cuando se agarra.
  function drawReticle(g, holding, now) {
    const [x, y] = px(g.point);
    const r0 = W * 0.028;
    const alpha = g.seen ? 1 : 0.35;
    const color = g.pinching ? AMBER : HOLO;

    ctx.lineWidth = 2;
    ctx.setLineDash([2, 6]);
    ctx.strokeStyle = `rgba(${HOLO},${0.5 * alpha})`;
    circle(x, y, r0);
    ctx.setLineDash([]);

    if (Number.isFinite(g.ratio)) {
      const r = r0 * clamp(g.ratio / CONFIG.pinch.grab, 0.35, 2.4);
      ctx.strokeStyle = `rgba(${color},${0.9 * alpha})`;
      ctx.lineWidth = g.pinching ? 3 : 2;
      circle(x, y, g.pinching ? r0 : r);
    }

    ctx.fillStyle = `rgba(${color},${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, 2.5, 0, Math.PI * 2);
    ctx.fill();

    if (holding) {
      const spin = (now / 1000) * 2.2;
      ctx.strokeStyle = `rgba(${AMBER},${0.85 * alpha})`;
      ctx.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        const a = spin + (k * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(x, y, r0 * 1.55, a, a + 0.7);
        ctx.stroke();
      }
    }
  }

  function drawPulses(now) {
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      const k = (now - p.t0) / 450;
      if (k >= 1) {
        pulses.splice(i, 1);
        continue;
      }
      const [x, y] = px(p.point);
      ctx.strokeStyle = `rgba(${p.color},${1 - k})`;
      ctx.lineWidth = 2;
      circle(x, y, W * 0.028 * (1 + 2 * k));
    }
  }

  // Después de calibrar: la cuadrícula aparece un momento sobre toda la mesa.
  function drawCalibratedFlash(now, until) {
    const k = clamp((until - now) / 1200, 0, 1);
    ctx.strokeStyle = `rgba(${HOLO},${0.35 * k})`;
    ctx.lineWidth = 1;
    const step = W / 20;
    ctx.beginPath();
    for (let x = step; x < W; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = step; y < H; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();
    CONFIG.calibration.markers.forEach(([u, v]) => {
      ctx.strokeStyle = `rgba(${AMBER},${k})`;
      ctx.lineWidth = 2;
      circle(u * W, v * H, CONFIG.calibration.markerRadius * W);
    });
  }

  // Tecla D: pinta los 21 puntos de cada mano. Si la calibración está bien,
  // caen sobre tus dedos reales.
  function drawDebugPoints(tracks) {
    ctx.fillStyle = `rgba(${AMBER},0.9)`;
    for (const t of tracks) {
      for (const p of t.table) {
        const [x, y] = px(p);
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawMessage(text) {
    ctx.font = `600 ${Math.round(W * 0.02)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(${HOLO},0.85)`;
    ctx.fillText(text, W / 2, H * 0.9);
  }

  function circle(x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  return { resize, draw, pulse, AMBER, HOLO };
}
