// 3D: dibuja los objetos con Three.js para el proyector.
//
// Cámara ortográfica mirando la mesa desde arriba, en unidades de mesa:
// x de 0 a 1 (ancho de la imagen), y de 0 al alto. En Three.js el eje y apunta hacia
// arriba, así que un punto de la mesa (x, y) se dibuja en (x, -y).
// El fondo es negro porque en un proyector el negro es luz apagada.
//
// El plano muestra el plano de ejemplo o una imagen que se agregó en el operador
// (setPanelImage). Al cambiar la imagen o el tamaño del plano, su vista se vuelve a armar.

import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const HOLO = 0x9fe3f7;
const AMBER = 0xffb547;
// Inclinación fija del cubo y del modelo 3D, para que se lean como 3D vistos desde arriba.
const TILT = [0.55, 0.7, 0];

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setClearColor(0x000000, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, 1, 0, -0.625, -10, 10);
  const views = new Map();
  let example = null; // canvas del plano de ejemplo, se dibuja una sola vez
  let panelImage = null; // canvas de la imagen elegida, o null para el plano de ejemplo
  let panelVersion = 0;
  let model = null; // { positions, edges } del modelo 3D cargado (ver setModel)
  let modelVersion = 0;

  function edges(geometry, width) {
    const lines = new LineSegments2(
      new LineSegmentsGeometry().fromEdgesGeometry(new THREE.EdgesGeometry(geometry)),
      new LineMaterial({ color: HOLO, linewidth: width, transparent: true, depthTest: false }),
    );
    return lines;
  }

  function makeCube(o) {
    const group = new THREE.Group();
    // Inclinado fijo para que se lea como cubo visto desde arriba; el giro de la mano
    // lo hace rotar alrededor del eje vertical de la mesa (group.rotation.z).
    const tilt = new THREE.Group();
    tilt.rotation.set(...TILT);
    const box = new THREE.BoxGeometry(o.size, o.size, o.size);
    const fill = new THREE.Mesh(
      box,
      new THREE.MeshBasicMaterial({ color: HOLO, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    const lines = edges(box, 3);
    const mark = orientationMark(o.size);
    tilt.add(fill, lines, mark);
    group.add(tilt);
    return { group, tinted: [lines.material, mark.material] };
  }

  // Marca de orientación: un triángulo relleno en una esquina de una cara del cubo.
  // El cubo en alambre visto desde arriba se ve igual girado 180°, así que sin la marca
  // no se sabe cuánto giró ni hacia dónde. Con la inclinación de makeCube, la cara +z es
  // la que más se ve, y su esquina (+x, +y) es una punta del contorno.
  // Lleva el color del estado, como las aristas: un ámbar fijo se perdería al agarrarlo,
  // porque ámbar ya quiere decir "agarrado".
  function orientationMark(size) {
    const h = size / 2;
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([h, h, h, 0, h, h, h, 0, h], 3));
    return new THREE.Mesh(
      triangle,
      new THREE.MeshBasicMaterial({ color: HOLO, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide }),
    );
  }

  function makePanel(o) {
    const group = new THREE.Group();
    example ??= drawPlan();
    const texture = new THREE.CanvasTexture(panelImage ?? example);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const plane = new THREE.PlaneGeometry(o.w, o.h);
    const mesh = new THREE.Mesh(
      plane,
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const outline = edges(plane, 2.5);
    group.add(mesh, outline);
    return { group, tinted: [outline.material] };
  }

  // Modelo 3D: llega centrado y dentro de una esfera de radio 1 (ver carga-imagenes/modelos.js),
  // con sus aristas ya calculadas. Se dibuja como holograma:
  //   - las aristas de los cantos, como las del cubo;
  //   - un relleno que brilla más donde la superficie queda de canto a la vista. Sin esto,
  //     una pieza curva (un eje, una esfera) casi no tiene cantos y no se vería.
  // Todo toma el color del estado: cian suelto, ámbar agarrado.
  function makeModel(o) {
    const group = new THREE.Group();
    const tilt = new THREE.Group();
    tilt.rotation.set(...TILT);
    tilt.scale.setScalar(o.size);
    const tinted = [];
    if (model) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(model.positions), 3));
      geometry.computeVertexNormals();
      const fill = new THREE.Mesh(geometry, hologramMaterial());
      const lines = new LineSegments2(
        new LineSegmentsGeometry().setPositions(new Float32Array(model.edges)),
        new LineMaterial({ color: HOLO, linewidth: 2, transparent: true, depthTest: false }),
      );
      tilt.add(fill, lines);
      tinted.push(fill.material, lines.material);
    }
    group.add(tilt);
    return { group, tinted };
  }

  // Brillo de contorno: 1 − |normal · vista|. La cámara es ortográfica y mira a lo largo
  // de z, así que basta la componente z de la normal en el espacio de la vista.
  // Suma luz (AdditiveBlending): lo negro no se proyecta.
  function hologramMaterial() {
    const color = new THREE.Color(HOLO);
    const material = new THREE.ShaderMaterial({
      uniforms: { color: { value: color } },
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 color;
        varying vec3 vNormal;
        void main() {
          float rim = 1.0 - abs(normalize(vNormal).z);
          // Tenue de frente y brillante de canto: el interior queda como el relleno del
          // cubo aunque se encimen varias capas de caras, y el contorno resalta.
          gl_FragColor = vec4(color * (0.015 + 0.45 * rim * rim * rim), 1.0);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    material.color = color; // render() cambia el color del estado con material.color
    return material;
  }

  // Lo que, si cambia, obliga a volver a armar la vista del objeto.
  const keyOf = (o) => (o.kind === 'panel' ? `${o.w}×${o.h}#${panelVersion}` : o.kind === 'model' ? `#${modelVersion}` : '');

  function viewFor(o) {
    let view = views.get(o.id);
    const key = keyOf(o);
    if (view && view.key !== key) {
      dispose(view);
      view = null;
    }
    if (!view) {
      view = o.kind === 'cube' ? makeCube(o) : o.kind === 'model' ? makeModel(o) : makePanel(o);
      view.key = key;
      scene.add(view.group);
      views.set(o.id, view);
    }
    return view;
  }

  function dispose(view) {
    scene.remove(view.group);
    view.group.traverse((node) => {
      node.geometry?.dispose();
      node.material?.map?.dispose();
      node.material?.dispose();
    });
  }

  // canvas con la imagen para el plano, o null para volver al plano de ejemplo.
  function setPanelImage(canvas) {
    panelImage = canvas;
    panelVersion++;
  }

  // { positions, edges } (ArrayBuffer) del modelo 3D, o null si no hay.
  function setModel(data) {
    model = data;
    modelVersion++;
  }

  function render(objects, { hidden = false } = {}) {
    // Las vistas de objetos que ya no están (el modelo que se quitó) se liberan.
    for (const [id, view] of views) {
      if (objects.some((o) => o.id === id)) continue;
      dispose(view);
      views.delete(id);
    }
    for (const o of objects) {
      const view = viewFor(o);
      view.group.visible = !hidden;
      view.group.position.set(o.x, -o.y, 0);
      view.group.rotation.z = -o.angle;
      view.group.scale.setScalar(o.scale);
      const color = o.holders.length ? AMBER : HOLO;
      for (const material of view.tinted) material.color.setHex(color);
    }
    renderer.render(scene, camera);
  }

  function resize(width, height) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.right = 1;
    camera.bottom = -height / width;
    camera.updateProjectionMatrix();
  }

  return { render, resize, setPanelImage, setModel };
}

// Textura del plano de ejemplo: cuadrícula, una pieza con dos barrenos y una cota.
// Lo negro no se ve: el material suma luz (AdditiveBlending).
function drawPlan() {
  const W = 1100;
  const H = 700;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(159,227,247,0.16)';
  ctx.lineWidth = 2;
  for (let x = 50; x < W; x += 50) line(ctx, x, 0, x, H);
  for (let y = 50; y < H; y += 50) line(ctx, 0, y, W, y);

  ctx.fillStyle = '#9fe3f7';
  ctx.font = '600 44px Bahnschrift, "Segoe UI", system-ui, sans-serif';
  ctx.fillText('Plano de ejemplo', 40, 76);

  const cx = W / 2;
  const cy = H / 2 + 30;
  const pw = W * 0.56;
  const ph = H * 0.34;
  ctx.strokeStyle = '#9fe3f7';
  ctx.lineWidth = 6;
  roundRect(ctx, cx - pw / 2, cy - ph / 2, pw, ph, ph / 2);
  ctx.stroke();
  for (const dx of [-pw * 0.3, pw * 0.3]) {
    ctx.beginPath();
    ctx.arc(cx + dx, cy, ph * 0.22, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.setLineDash([26, 12, 6, 12]);
  ctx.lineWidth = 3;
  line(ctx, cx - pw / 2 - 40, cy, cx + pw / 2 + 40, cy);
  ctx.setLineDash([]);

  const dy = cy + ph / 2 + 70;
  ctx.lineWidth = 3;
  line(ctx, cx - pw * 0.3, dy, cx + pw * 0.3, dy);
  line(ctx, cx - pw * 0.3, dy - 18, cx - pw * 0.3, dy + 18);
  line(ctx, cx + pw * 0.3, dy - 18, cx + pw * 0.3, dy + 18);
  ctx.font = '600 40px Bahnschrift, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('120 mm', cx, dy - 22);
  return canvas;
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
