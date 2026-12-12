import * as imagenes from './imagenes.js';
import { isModelFile } from './modelos.js';

// Controles del operador para cargar, guardar y proyectar imágenes.
// Los modelos 3D y archivos de CAD que lleguen (arrastrados a la ventana) se pasan a
// onModelFiles, que los maneja galeria-modelos.js.
export function createGallery({ send, getPlan, mesaConnected, onModelFiles = () => {} }) {
  const $ = (id) => document.getElementById(id);
  const img = {
    section: $('images-section'),
    list: $('images'),
    now: $('plan-now'),
    msg: $('images-msg'),
    file: $('image-file'),
    add: $('btn-add-image'),
    example: $('btn-plan-example'),
  };
  let gallery = []; // registros { id, name, blob, width, height, at }, del más viejo al más nuevo
  const thumbs = new Map(); // id → URL de la miniatura
  let canSave = true; // false si el navegador no deja guardar: viven solo en esta ventana
  let adding = false;
  let shownKey = null;

  img.file.accept = imagenes.ACCEPT;
  img.add.addEventListener('click', () => img.file.click());
  img.file.addEventListener('change', () => {
    addFiles([...img.file.files]);
    img.file.value = ''; // para poder elegir otra vez el mismo archivo
  });
  img.example.addEventListener('click', () => backToExample());

  // Arrastrar archivos a cualquier parte de la ventana. Sin esto, el navegador abriría el
  // archivo en lugar del operador.
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    dragDepth++;
    document.body.classList.add('is-drop');
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove('is-drop');
  });
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('is-drop');
    addFiles([...e.dataTransfer.files]);
  });

  async function loadGallery() {
    try {
      gallery = await imagenes.listImages();
    } catch {
      canSave = false;
    }
    renderImages();
  }

  async function addFiles(files) {
    const models = files.filter(isModelFile);
    if (models.length) onModelFiles(models);
    files = files.filter((f) => !isModelFile(f));
    if (!files.length) return;
    if (adding) return say('Espera a que terminen de cargarse las anteriores.', true);
    const { images, pdfs, other } = imagenes.sortFiles(files);
    adding = true;
    img.add.disabled = true;
    img.section.scrollIntoView({ block: 'nearest' });
    if (images.length) say(images.length === 1 ? 'Preparando la imagen…' : `Preparando ${images.length} imágenes…`);
    const added = [];
    const failed = [];
    let unsaved = 0;
    for (const file of images) {
      let record;
      try {
        record = await imagenes.prepareImage(file);
      } catch (error) {
        console.warn(file.name, error);
        failed.push(file.name);
        continue;
      }
      if (canSave) {
        try {
          await imagenes.saveImage(record);
        } catch {
          unsaved++;
        }
      }
      gallery.push(record);
      added.push(record);
      renderImages();
    }
    adding = false;
    img.add.disabled = false;

    const parts = [];
    if (added.length === 1) parts.push(`Se agregó «${added[0].name}». Presiona Proyectar para verla en la mesa.`);
    else if (added.length > 1) parts.push(`Se agregaron ${added.length} imágenes. Presiona Proyectar en la que quieras ver en la mesa.`);
    if (failed.length === 1) parts.push(`No pude abrir «${failed[0]}».`);
    else if (failed.length > 1) parts.push(`No pude abrir ${failed.length} archivos.`);
    if (added.length && (unsaved || !canSave)) parts.push('El navegador no dejó guardarlas: se pierden si recargas esta ventana.');
    if (pdfs) parts.push('Los PDF todavía no se pueden proyectar: expórtalos a PNG o JPG.');
    if (other) parts.push('Solo se aceptan imágenes PNG, JPG, WebP, GIF o SVG, y modelos 3D STL u OBJ.');
    say(parts.join(' '), !added.length);
    renderImages();
  }

  function project(record) {
    // Solo se anota si quedó guardada: si no, la mesa no la encontraría al recargar.
    imagenes.setPlanId(canSave ? record.id : null);
    send('plan', { image: { id: record.id, name: record.name, blob: record.blob } });
    if (mesaConnected()) say('');
    else if (canSave) say(`«${record.name}» se mostrará en el plano cuando abras la mesa.`);
    else say('La mesa no está abierta: ábrela y vuelve a presionar Proyectar.', true);
    renderImages();
  }

  function backToExample() {
    imagenes.setPlanId(null);
    send('plan', { image: null });
    renderImages();
  }

  async function removeImage(record) {
    if (canSave) {
      try {
        await imagenes.deleteImage(record.id);
      } catch {
        return say(`No pude quitar «${record.name}».`, true);
      }
    }
    const wasShown = record.id === shownId() || record.id === imagenes.planId();
    gallery = gallery.filter((r) => r.id !== record.id);
    URL.revokeObjectURL(thumbs.get(record.id));
    thumbs.delete(record.id);
    if (wasShown) backToExample();
    say(`Se quitó «${record.name}».`);
    renderImages();
  }

  function say(text, isError = false) {
    img.msg.textContent = text;
    img.msg.classList.toggle('is-error', isError);
  }

  // Lo que muestra el plano: lo que dice la mesa si está abierta; si no, lo que mostrará al abrirla.
  function shownId() {
    return mesaConnected() ? (getPlan()?.id ?? null) : imagenes.planId();
  }

  // Se vuelve a dibujar solo si algo cambió: el estado llega 30 veces por segundo y
  // rehacer la lista a ese ritmo se comería los clics en los botones.
  function renderImages() {
    const connected = mesaConnected();
    const plan = getPlan();
    const current = shownId();
    const key = JSON.stringify([connected, current, plan?.name ?? null, gallery.map((r) => r.id)]);
    if (key === shownKey) return;
    shownKey = key;

    const record = gallery.find((r) => r.id === current);
    const name = record?.name ?? (connected ? plan?.name : null);
    img.now.textContent = !current
      ? connected
        ? 'El plano muestra el plano de ejemplo.'
        : 'Cuando abras la mesa, el plano mostrará el plano de ejemplo.'
      : connected
        ? `El plano muestra «${name ?? 'una imagen'}».`
        : `Cuando abras la mesa, el plano mostrará «${name ?? 'una imagen'}».`;
    img.example.disabled = !current;

    img.list.replaceChildren(
      ...(gallery.length
        ? [...gallery].reverse().map((r) => imageItem(r, r.id === current))
        : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Todavía no hay imágenes.' })]),
    );
  }

  function imageItem(record, isCurrent) {
    const li = document.createElement('li');
    li.className = 'image';
    li.classList.toggle('is-current', isCurrent);
    if (!thumbs.has(record.id)) thumbs.set(record.id, URL.createObjectURL(record.blob));
    li.innerHTML = `
      <img alt="">
      <div class="image-text"><strong></strong><span></span></div>
      <div class="image-actions">
        <button class="button is-small" type="button" data-act="show">Proyectar</button>
        <button class="button is-small" type="button" data-act="remove">Quitar</button>
      </div>`;
    li.querySelector('img').src = thumbs.get(record.id);
    li.querySelector('strong').textContent = record.name;
    li.querySelector('span').textContent = `${record.width} × ${record.height} px${isCurrent ? ' · en el plano' : ''}`;
    const show = li.querySelector('[data-act="show"]');
    show.disabled = isCurrent;
    show.setAttribute('aria-label', `Proyectar ${record.name} en el plano`);
    show.addEventListener('click', () => project(record));
    const remove = li.querySelector('[data-act="remove"]');
    remove.setAttribute('aria-label', `Quitar ${record.name}`);
    remove.addEventListener('click', () => removeImage(record));
    return li;
  }

  loadGallery();
  return renderImages;
}
