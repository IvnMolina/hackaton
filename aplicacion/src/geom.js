// Funciones de geometría que usan varios módulos. Los puntos son arreglos [x, y].

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Lleva un ángulo al rango -π..π (para que girar de 179° a -179° cuente como 2°, no 358°).
export function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
