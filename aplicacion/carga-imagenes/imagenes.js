// Imágenes para el plano: se agregan en el operador y se proyectan en el plano de la mesa.
//
// Se guardan solo en este navegador (IndexedDB): no se suben a ningún lado. Las dos ventanas
// se abren desde la misma dirección (http://localhost:8000), así que comparten la base:
// el operador agrega y quita imágenes; la mesa, al abrir, vuelve a poner la que estaba en
// el plano. Cuál está en el plano se guarda en localStorage («stark.plano»).
//
// Formatos: PNG, JPG, WebP, GIF (solo el primer cuadro) y SVG. Se reducen a 1600 px por lado
// como máximo: pesan menos al pasar de una ventana a otra y la laptop las dibuja sin esfuerzo.
// Los PDF no: hay que exportarlos a PNG o JPG.

export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml';
const TYPES = ACCEPT.split(',');
const MAX_SIDE = 1600;
const DB_NAME = 'stark';
const STORE = 'imagenes';
const PLAN_KEY = 'stark.plano';

// ---------- Cuál está en el plano ----------

export function planId() {
  try {
    return localStorage.getItem(PLAN_KEY);
  } catch {
    return null;
  }
}

export function setPlanId(id) {
  try {
    if (id) localStorage.setItem(PLAN_KEY, id);
    else localStorage.removeItem(PLAN_KEY);
  } catch {
    // Sin almacenamiento: la mesa simplemente no la recuerda al recargar.
  }
}

// ---------- Base de datos ----------
// Cada registro: { id, name, blob, width, height, at }. Si el navegador no deja usar
// IndexedDB, openDb() da null y quien llama guarda las imágenes solo en memoria.

let dbPromise = null;

export function openDb() {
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
  if (!db) throw new Error('Este navegador no deja guardar imágenes');
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listImages() {
  const all = (await run('readonly', (s) => s.getAll())) ?? [];
  return all.filter((r) => r?.blob).sort((a, b) => a.at - b.at);
}
export const getImage = (id) => run('readonly', (s) => s.get(id));
export const saveImage = (record) => run('readwrite', (s) => s.put(record));
export const deleteImage = (id) => run('readwrite', (s) => s.delete(id));

// ---------- Preparar un archivo ----------

// Separa lo que se puede usar de lo que no, para dar un aviso claro.
export function sortFiles(files) {
  const images = [];
  let pdfs = 0;
  let other = 0;
  for (const file of files) {
    if (TYPES.includes(file.type) || (!file.type && /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name))) images.push(file);
    else if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) pdfs++;
    else other++;
  }
  return { images, pdfs, other };
}

export function niceName(fileName) {
  const base = fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const name = base || 'Imagen sin nombre';
  return name.length > 48 ? `${name.slice(0, 47).trimEnd()}…` : name;
}

// Abre el archivo, lo reduce a 1600 px por lado y lo vuelve WebP (guarda la transparencia
// de los planos). Los SVG se dibujan a 1600 px por lado, aunque vengan más chicos.
export async function prepareImage(file) {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  const url = isSvg ? await svgUrl(file) : URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error('La imagen no tiene tamaño');
    const s = isSvg ? MAX_SIDE / Math.max(w, h) : Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * s));
    canvas.height = Math.max(1, Math.round(h * s));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    if (!blob) throw new Error('No se pudo convertir la imagen');
    return {
      id: `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: niceName(file.name),
      blob,
      width: canvas.width,
      height: canvas.height,
      at: Date.now(),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Un SVG sin ancho y alto no tiene tamaño propio y el navegador lo dibujaría chico o
// recortado. Se le pone un tamaño de 1600 px por lado, con la proporción de su viewBox.
const UNITS = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };

function length(value) {
  const m = /^\s*([\d.]+)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(value ?? '');
  if (!m) return 0;
  return Number(m[1]) * UNITS[(m[2] ?? '').toLowerCase()];
}

async function svgUrl(file) {
  const doc = new DOMParser().parseFromString(await file.text(), 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('El SVG no se puede leer');
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const hasBox = box.length === 4 && box[2] > 0 && box[3] > 0;
  let w = hasBox ? box[2] : length(svg.getAttribute('width'));
  let h = hasBox ? box[3] : length(svg.getAttribute('height'));
  if (w > 0 && h > 0) {
    // Sin viewBox, el contenido usa el tamaño original: se agrega para que escale en vez de recortarse.
    if (!hasBox) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const s = MAX_SIDE / Math.max(w, h);
    w *= s;
    h *= s;
    svg.setAttribute('width', String(Math.round(w)));
    svg.setAttribute('height', String(Math.round(h)));
  }
  const text = new XMLSerializer().serializeToString(doc);
  return URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
}

// En la mesa: de los bytes guardados a un canvas que Three.js puede usar como textura.
export async function decodeImage(blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}
