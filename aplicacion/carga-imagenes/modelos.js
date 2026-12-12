// Modelos 3D para la mesa: se agregan en el operador y se proyectan como un objeto más,
// junto al cubo y el plano.
//
// Formatos: STL (de texto o binario) y OBJ, que exporta cualquier programa de CAD. Los
// archivos nativos (SolidWorks, Fusion, DWG, STEP…) no se pueden leer en el navegador:
// hay que exportarlos a STL u OBJ.
//
// El trabajo pesado lo hace el operador: leer el archivo, centrarlo, ajustarlo a un tamaño
// fijo, calcular las aristas que se dibujan y la miniatura. A la mesa le llegan dos listas
// de números listas para la tarjeta gráfica, así que cargar un modelo no la frena mientras
// sigue las manos.
//
// Se guardan solo en este navegador (IndexedDB, base «stark-modelos»), aparte de las
// imágenes: así subir esta base de versión nunca afecta a la de imágenes. Cuál está en la
// mesa se guarda en localStorage («stark.modelo»), para que la mesa lo vuelva a poner si
// se recarga.
//
// Convenciones:
//   - STL no guarda unidades: el modelo se ajusta a un tamaño fijo en la mesa.
//   - En STL el eje z apunta hacia arriba (lo normal en CAD). En OBJ suele ser el eje y:
//     se gira para que también quede hacia arriba.
//   - El OBJ trae sus colores en un .mtl aparte, que no se lee: se ve como holograma.

import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

export const ACCEPT = '.stl,.obj';
// Más triángulos frenan la mesa y el cálculo de aristas. Medido en la laptop de desarrollo;
// hay que confirmarlo en la laptop de la demo.
export const MAX_TRIANGLES = 400_000;
const MAX_FILE_MB = 120;
// Aristas que se dibujan: las de los cantos (donde las caras forman más de este ángulo),
// no la malla completa de triángulos, que se vería como una mancha.
const EDGE_ANGLE = 30;
// Inclinación fija, igual que el cubo de la escena, para que se lea como 3D desde arriba.
export const TILT = [0.55, 0.7, 0];

const DB_NAME = 'stark-modelos';
const STORE = 'modelos';
const MODEL_KEY = 'stark.modelo';

// ---------- Qué archivos son modelos ----------

const MODEL_RE = /\.(stl|obj)$/i;
// Formatos de CAD que la gente intenta subir y que no se pueden leer aquí.
const CAD_RE = /\.(step|stp|iges|igs|dwg|dxf|sldprt|sldasm|f3d|ipt|iam|skp|3dm|catpart|x_t|fbx|3mf|ply|glb|gltf|blend)$/i;

export const isModelFile = (file) => MODEL_RE.test(file.name) || CAD_RE.test(file.name);

export function sortModelFiles(files) {
  const models = [];
  const cad = [];
  for (const file of files) {
    if (MODEL_RE.test(file.name)) models.push(file);
    else if (CAD_RE.test(file.name)) cad.push(file);
  }
  return { models, cad };
}

export function niceName(fileName) {
  const base = fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const name = base || 'Modelo sin nombre';
  return name.length > 48 ? `${name.slice(0, 47).trimEnd()}…` : name;
}

// ---------- Cuál está en la mesa ----------

export function modelId() {
  try {
    return localStorage.getItem(MODEL_KEY);
  } catch {
    return null;
  }
}

export function setModelId(id) {
  try {
    if (id) localStorage.setItem(MODEL_KEY, id);
    else localStorage.removeItem(MODEL_KEY);
  } catch {
    // Sin almacenamiento: la mesa simplemente no lo recuerda al recargar.
  }
}

// ---------- Base de datos ----------
// Cada registro: { id, name, format, triangles, segments, dims, positions, edges, thumb, at }
//   positions: ArrayBuffer con los triángulos (x, y, z de cada vértice), centrados y
//              dentro de una esfera de radio 1.
//   edges:     ArrayBuffer con los segmentos de las aristas (dos puntos por segmento).
//   dims:      ancho, fondo y alto originales, en las unidades del archivo.

let dbPromise = null;

function openDb() {
  dbPromise ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function run(mode, action) {
  const db = await openDb();
  if (!db) throw new Error('Este navegador no deja guardar modelos');
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listModels() {
  const all = (await run('readonly', (s) => s.getAll())) ?? [];
  return all.filter((r) => r?.positions).sort((a, b) => a.at - b.at);
}
export const getModel = (id) => run('readonly', (s) => s.get(id));
export const saveModel = (record) => run('readwrite', (s) => s.put(record));
export const deleteModel = (id) => run('readwrite', (s) => s.delete(id));

// ---------- Preparar un archivo ----------

export class ModelError extends Error {}

export async function prepareModel(file) {
  if (file.size > MAX_FILE_MB * 1024 * 1024) {
    throw new ModelError(`«${file.name}» pesa ${Math.round(file.size / 1048576)} MB; el máximo es ${MAX_FILE_MB} MB. Expórtalo con menos detalle o en STL binario.`);
  }
  const format = /\.obj$/i.test(file.name) ? 'obj' : 'stl';
  const positions = format === 'stl' ? readStl(await file.arrayBuffer(), file.name) : readObj(await file.text(), file.name);

  const triangles = positions.length / 9;
  if (!triangles) throw new ModelError(`No encontré triángulos en «${file.name}». ¿Está dañado o vacío?`);
  if (triangles > MAX_TRIANGLES) {
    throw new ModelError(`«${file.name}» tiene ${fmt(triangles)} triángulos; el máximo es ${fmt(MAX_TRIANGLES)}. Expórtalo con menos detalle (resolución más baja).`);
  }
  for (let i = 0; i < positions.length; i++) {
    if (!Number.isFinite(positions[i])) throw new ModelError(`«${file.name}» tiene puntos inválidos. ¿Está dañado?`);
  }

  // Centrar y meter dentro de una esfera de radio 1.
  const box = new THREE.Box3().setFromArray(positions);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  let r2 = 0;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] -= center.x;
    positions[i + 1] -= center.y;
    positions[i + 2] -= center.z;
    r2 = Math.max(r2, positions[i] ** 2 + positions[i + 1] ** 2 + positions[i + 2] ** 2);
  }
  const radius = Math.sqrt(r2);
  if (!(radius > 0)) throw new ModelError(`«${file.name}» no tiene volumen: todos sus puntos están en el mismo lugar.`);
  for (let i = 0; i < positions.length; i++) positions[i] /= radius;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const edgesGeometry = new THREE.EdgesGeometry(geometry, EDGE_ANGLE);
  const edges = edgesGeometry.getAttribute('position').array;
  geometry.dispose();
  edgesGeometry.dispose();

  return {
    id: `mod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: niceName(file.name),
    format,
    triangles,
    segments: edges.length / 6,
    dims: [size.x, size.y, size.z],
    positions: positions.buffer,
    edges: edges.buffer,
    thumb: await thumbnail(edges, positions),
    at: Date.now(),
  };
}

function readStl(buffer, fileName) {
  let geometry;
  try {
    geometry = new STLLoader().parse(buffer);
  } catch {
    throw new ModelError(`«${fileName}» no se puede leer como STL. ¿Está dañado?`);
  }
  const array = geometry.getAttribute('position')?.array ?? new Float32Array();
  geometry.dispose();
  return new Float32Array(array);
}

function readObj(text, fileName) {
  let group;
  try {
    group = new OBJLoader().parse(text);
  } catch {
    throw new ModelError(`«${fileName}» no se puede leer como OBJ. ¿Está dañado?`);
  }
  group.updateMatrixWorld(true);
  const parts = [];
  group.traverse((node) => {
    if (!node.isMesh) return; // líneas y puntos sueltos del OBJ no se dibujan
    const geometry = (node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()).applyMatrix4(node.matrixWorld);
    parts.push(geometry.getAttribute('position').array);
    geometry.dispose();
  });
  const positions = new Float32Array(parts.reduce((n, a) => n + a.length, 0));
  let offset = 0;
  for (const a of parts) {
    positions.set(a, offset);
    offset += a.length;
  }
  // OBJ suele venir con el eje y hacia arriba: se gira 90° para que quede z hacia arriba.
  for (let i = 0; i < positions.length; i += 3) {
    const y = positions[i + 1];
    positions[i + 1] = -positions[i + 2];
    positions[i + 2] = y;
  }
  return positions;
}

// Miniatura: las aristas vistas con la misma inclinación que en la mesa, en cian sobre negro.
// Una pieza curva casi no tiene cantos: entonces se dibuja una muestra de sus triángulos.
async function thumbnail(edges, positions) {
  const W = 160;
  const H = 120;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...TILT)).elements;
  const k = Math.min(W, H) * 0.44;
  const sx = (x, y, z) => W / 2 + (m[0] * x + m[4] * y + m[8] * z) * k;
  const sy = (x, y, z) => H / 2 - (m[1] * x + m[5] * y + m[9] * z) * k;
  // Con muchas aristas basta una muestra: la miniatura mide 160 px.
  const segments = edges.length / 6;
  const stride = Math.max(1, Math.ceil(segments / 40_000)) * 6;
  ctx.strokeStyle = 'rgba(159,227,247,0.9)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < edges.length; i += stride) {
    ctx.moveTo(sx(edges[i], edges[i + 1], edges[i + 2]), sy(edges[i], edges[i + 1], edges[i + 2]));
    ctx.lineTo(sx(edges[i + 3], edges[i + 4], edges[i + 5]), sy(edges[i + 3], edges[i + 4], edges[i + 5]));
  }
  ctx.stroke();
  if (segments < 50) {
    const step = Math.max(1, Math.ceil(positions.length / 9 / 6000)) * 9;
    ctx.strokeStyle = 'rgba(159,227,247,0.35)';
    ctx.beginPath();
    for (let i = 0; i < positions.length; i += step) {
      const p = positions;
      ctx.moveTo(sx(p[i], p[i + 1], p[i + 2]), sy(p[i], p[i + 1], p[i + 2]));
      ctx.lineTo(sx(p[i + 3], p[i + 4], p[i + 5]), sy(p[i + 3], p[i + 4], p[i + 5]));
      ctx.lineTo(sx(p[i + 6], p[i + 7], p[i + 8]), sy(p[i + 6], p[i + 7], p[i + 8]));
      ctx.closePath();
    }
    ctx.stroke();
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
}

export const fmt = (n) => Math.round(n).toLocaleString('es-MX');
