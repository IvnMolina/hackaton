// Mauser 98K: modelo 3D fijo de la mesa, junto al cubo y el plano.
//
// El archivo (aplicacion/modelos/mauser-98k.obj) está en metros, con el eje y hacia arriba,
// el cañón hacia +z y el cerrojo del lado -x. Aquí se acuesta de perfil sobre la mesa: el
// cañón hacia la derecha, la mira hacia el fondo de la mesa y el lado del cerrojo hacia el
// proyector. Se centra y se escala para que mida 2 de largo (de -1 a 1): en la mesa, el
// tamaño del objeto (size) es medio largo.
//
// Entrega lo mismo que el operador manda para un modelo cargado (ver
// carga-imagenes/modelos.js): los triángulos y las aristas de los cantos, listos para la
// tarjeta gráfica, más la inclinación con la que se dibuja.

import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

const FILE = new URL('../modelos/mauser-98k.obj', import.meta.url);
// Aristas que se dibujan: las de los cantos, igual que en los modelos del operador.
const EDGE_ANGLE = 30;
// Inclinación leve para que se lea como 3D visto desde arriba sin perder el perfil: primero
// la mira se asoma hacia la cámara y luego la culata se aleja un poco. En ese orden (YXZ) el
// rifle sigue derecho sobre la mesa; en el orden normal (XYZ) quedaría en diagonal.
// objects.js usa el rectángulo que ocupa así (box) para agarrarlo: si cambia esto, hay que
// medirlo otra vez.
export const MAUSER_TILT = [0.35, 0.25, 0, 'YXZ'];

// Archivo → mesa: x = z del archivo, y = y del archivo, z = −x del archivo.
const LAY_DOWN = new THREE.Matrix4().set(
  0, 0, 1, 0,
  0, 1, 0, 0,
  -1, 0, 0, 0,
  0, 0, 0, 1,
);

export async function loadMauser() {
  const response = await fetch(FILE);
  if (!response.ok) throw new Error(`el servidor respondió ${response.status}`);
  const group = new OBJLoader().parse(await response.text());
  const mesh = group.children.find((node) => node.isMesh);
  if (!mesh) throw new Error('el archivo no tiene triángulos');

  const geometry = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry).applyMatrix4(LAY_DOWN);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const center = box.getCenter(new THREE.Vector3());
  const halfLength = (box.max.x - box.min.x) / 2;
  geometry.translate(-center.x, -center.y, -center.z).scale(1 / halfLength, 1 / halfLength, 1 / halfLength);

  const positions = new Float32Array(geometry.getAttribute('position').array);
  const edgesGeometry = new THREE.EdgesGeometry(geometry, EDGE_ANGLE);
  const edges = new Float32Array(edgesGeometry.getAttribute('position').array);
  geometry.dispose();
  edgesGeometry.dispose();
  mesh.geometry.dispose();

  return { positions: positions.buffer, edges: edges.buffer, tilt: MAUSER_TILT, triangles: positions.length / 9 };
}
