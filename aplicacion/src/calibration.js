// Calibración cámara ↔ proyector.
//
// La cámara y el proyector no ven la mesa igual: la cámara está en otro lugar, con otro
// ángulo y otra resolución. Una homografía (una matriz de 3×3) convierte un punto de la
// imagen de la cámara en el punto correspondiente de la imagen proyectada. Para
// calcularla basta con 4 puntos conocidos en las dos imágenes: las 4 marcas.
//
// Coordenadas: cámara de 0 a 1 (x, y), proyector de 0 a 1 (x, y).

import { CONFIG } from './config.js';

const STORAGE_KEY = 'stark.calibracion';

export const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// Para probar en casa con la webcam de la laptop mirándote: la imagen como espejo.
export const MIRROR = [-1, 0, 1, 0, 1, 0, 0, 0, 1];

// Calcula la homografía que lleva los 4 puntos `src` a los 4 puntos `dst`.
export function computeHomography(src, dst) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

export function applyHomography(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

// Resuelve A·x = b por eliminación gaussiana. Devuelve null si no tiene solución.
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

// Las marcas encontradas deben formar un cuadrilátero convexo en el orden 1-2-3-4.
// Si dos marcas quedaron cruzadas, la calibración está mal.
export function isConvexQuad(points) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % 4];
    const [cx, cy] = points[(i + 2) % 4];
    const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

// A partir de los 4 puntos vistos por la cámara arma la calibración completa.
export function calibrationFromPoints(cameraPoints, mode, viewport) {
  if (!isConvexQuad(cameraPoints)) {
    throw new Error('Las marcas quedaron en un orden que no tiene sentido. Repite la calibración.');
  }
  const H = computeHomography(cameraPoints, CONFIG.calibration.markers);
  if (!H) throw new Error('No pude calcular la calibración con esas marcas. Repite la calibración.');
  return { H, mode, viewport, cameraPoints, at: Date.now() };
}

export function saveCalibration(calibration) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(calibration));
}

export function loadCalibration() {
  try {
    const c = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return c && Array.isArray(c.H) && c.H.length === 9 ? c : null;
  } catch {
    return null;
  }
}

export function clearCalibration() {
  localStorage.removeItem(STORAGE_KEY);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Calibración automática. La mesa pinta una marca a la vez sobre negro; en la cámara se
// busca la zona que más subió de brillo respecto a la imagen sin marcas.
// `show(i)` pinta la marca i (o nada con null). Devuelve los 4 puntos en la cámara.
// Mientras corre no se debe pintar nada más en la mesa ni poner las manos encima.
export async function findMarkers(video, show, onProgress) {
  const { markers, settleMs, minContrast } = CONFIG.calibration;
  if (!video.videoWidth || !video.videoHeight) {
    throw new Error('La cámara todavía no entrega imagen. Espera un momento y vuelve a calibrar.');
  }
  const w = 320;
  const h = Math.round((w * video.videoHeight) / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const grab = () => {
    ctx.drawImage(video, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
      gray[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
    }
    return gray;
  };
  const grabAverage = async (count) => {
    const sum = new Float32Array(w * h);
    for (let k = 0; k < count; k++) {
      const gray = grab();
      for (let i = 0; i < sum.length; i++) sum[i] += gray[i];
      await wait(40);
    }
    for (let i = 0; i < sum.length; i++) sum[i] /= count;
    return sum;
  };

  show(null);
  await wait(settleMs);
  const dark = await grabAverage(3);
  const found = [];

  for (let m = 0; m < markers.length; m++) {
    show(m);
    await wait(settleMs);
    const lit = await grabAverage(2);

    let max = 0;
    const diff = new Float32Array(w * h);
    for (let i = 0; i < diff.length; i++) {
      diff[i] = lit[i] - dark[i];
      if (diff[i] > max) max = diff[i];
    }
    if (max < minContrast) {
      show(null);
      throw new Error(`No encuentro la marca ${m + 1}. Revisa que la cámara vea toda la imagen proyectada y que no haya manos encima.`);
    }

    // Centro de la zona iluminada, ponderado por cuánto cambió cada píxel.
    const threshold = max * 0.5;
    let sx = 0;
    let sy = 0;
    let sw = 0;
    let count = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = diff[y * w + x];
        if (d >= threshold) {
          sx += (x + 0.5) * d;
          sy += (y + 0.5) * d;
          sw += d;
          count++;
        }
      }
    }
    if (count > w * h * 0.05) {
      show(null);
      throw new Error(`Con la marca ${m + 1} cambió el brillo de toda la imagen: la cámara está ajustando su exposición. Fíjala o baja la luz y repite.`);
    }
    found.push([sx / sw / w, sy / sw / h]);
    onProgress?.(m, found);
  }

  show(null);
  return found;
}
