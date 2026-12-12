import * as modelos from './modelos.js';

// Controles del operador para cargar, guardar y proyectar modelos 3D (STL u OBJ).
// Los archivos arrastrados a la ventana llegan aquí desde galeria.js (addFiles).
export function createModelGallery({ send, getModel, mesaConnected }) {
  const $ = (id) => document.getElementById(id);
  const el = {
    section: $('models-section'),
    list: $('models'),
    now: $('model-now'),
    msg: $('models-msg'),
    file: $('model-file'),
    add: $('btn-add-model'),
    off: $('btn-model-off'),
  };
  let gallery = []; // registros de modelos.js, del más viejo al más nuevo
  const thumbs = new Map(); // id → URL de la miniatura
  let canSave = true;
  let adding = false;
  let shownKey = null;

  el.file.accept = modelos.ACCEPT;
  el.add.addEventListener('click', () => el.file.click());
  el.file.addEventListener('change', () => {
    addFiles([...el.file.files]);
    el.file.value = '';
  });
  el.off.addEventListener('click', () => takeOff());

  async function load() {
    try {
      gallery = await modelos.listModels();
    } catch {
      canSave = false;
    }
    render();
  }

  async function addFiles(files) {
    if (!files.length) return;
    if (adding) return say('Espera a que terminen de cargarse los anteriores.', true);
    const { models, cad } = modelos.sortModelFiles(files);
    adding = true;
    el.add.disabled = true;
    el.section.scrollIntoView({ block: 'nearest' });
    const added = [];
    const problems = [];
    let unsaved = 0;
    for (const file of models) {
      say(`Preparando «${file.name}»…`);
      // Deja que el aviso se pinte antes de leer el archivo, que puede tardar unos segundos.
      await new Promise((resolve) => setTimeout(resolve, 30));
      let record;
      try {
        record = await modelos.prepareModel(file);
      } catch (error) {
        console.warn(file.name, error);
        problems.push(error instanceof modelos.ModelError ? error.message : `No pude abrir «${file.name}».`);
        continue;
      }
      if (canSave) {
        try {
          await modelos.saveModel(record);
        } catch {
          unsaved++;
        }
      }
      gallery.push(record);
      added.push(record);
      render();
    }
    adding = false;
    el.add.disabled = false;

    const parts = [];
    if (added.length === 1) parts.push(`Se agregó «${added[0].name}». Presiona Proyectar para verlo en la mesa.`);
    else if (added.length > 1) parts.push(`Se agregaron ${added.length} modelos. Presiona Proyectar en el que quieras ver en la mesa.`);
    parts.push(...problems);
    if (added.length && (unsaved || !canSave)) parts.push('El navegador no dejó guardarlos: se pierden si recargas esta ventana.');
    if (cad.length) parts.push(`${cad.length === 1 ? `«${cad[0].name}» no se puede leer aquí` : `${cad.length} archivos no se pueden leer aquí`}: expórtalo a STL u OBJ desde tu programa de CAD.`);
    say(parts.join(' '), !added.length);
    render();
  }

  function project(record) {
    modelos.setModelId(canSave ? record.id : null);
    send('model', { model: forMesa(record) });
    if (mesaConnected()) say('');
    else if (canSave) say(`«${record.name}» aparecerá en la mesa cuando la abras.`);
    else say('La mesa no está abierta: ábrela y vuelve a presionar Proyectar.', true);
    render();
  }

  function takeOff() {
    modelos.setModelId(null);
    send('model', { model: null });
    render();
  }

  async function remove(record) {
    if (canSave) {
      try {
        await modelos.deleteModel(record.id);
      } catch {
        return say(`No pude quitar «${record.name}».`, true);
      }
    }
    const wasShown = record.id === shownId() || record.id === modelos.modelId();
    gallery = gallery.filter((r) => r.id !== record.id);
    URL.revokeObjectURL(thumbs.get(record.id));
    thumbs.delete(record.id);
    if (wasShown) takeOff();
    say(`Se quitó «${record.name}».`);
    render();
  }

  // Lo que necesita la mesa para dibujarlo (sin la miniatura).
  const forMesa = (r) => ({ id: r.id, name: r.name, triangles: r.triangles, positions: r.positions, edges: r.edges });

  function say(text, isError = false) {
    el.msg.textContent = text;
    el.msg.classList.toggle('is-error', isError);
  }

  function shownId() {
    return mesaConnected() ? (getModel()?.id ?? null) : modelos.modelId();
  }

  // Solo se vuelve a dibujar si algo cambió (el estado llega 30 veces por segundo).
  function render() {
    const connected = mesaConnected();
    const current = shownId();
    const model = getModel();
    const key = JSON.stringify([connected, current, model?.name ?? null, gallery.map((r) => r.id)]);
    if (key === shownKey) return;
    shownKey = key;

    const record = gallery.find((r) => r.id === current);
    const name = record?.name ?? (connected ? model?.name : null);
    el.now.textContent = !current
      ? connected
        ? 'No hay modelo en la mesa.'
        : 'Cuando abras la mesa, no habrá modelo.'
      : connected
        ? `La mesa muestra «${name ?? 'un modelo'}».`
        : `Cuando abras la mesa, mostrará «${name ?? 'un modelo'}».`;
    el.off.disabled = !current;

    el.list.replaceChildren(
      ...(gallery.length
        ? [...gallery].reverse().map((r) => item(r, r.id === current))
        : [Object.assign(document.createElement('li'), { className: 'empty', textContent: 'Todavía no hay modelos.' })]),
    );
  }

  function item(record, isCurrent) {
    const li = document.createElement('li');
    li.className = 'image';
    li.classList.toggle('is-current', isCurrent);
    if (!thumbs.has(record.id) && record.thumb) thumbs.set(record.id, URL.createObjectURL(record.thumb));
    li.innerHTML = `
      <img alt="">
      <div class="image-text"><strong></strong><span></span></div>
      <div class="image-actions">
        <button class="button is-small" type="button" data-act="show">Proyectar</button>
        <button class="button is-small" type="button" data-act="remove">Quitar</button>
      </div>`;
    if (thumbs.has(record.id)) li.querySelector('img').src = thumbs.get(record.id);
    li.querySelector('strong').textContent = record.name;
    li.querySelector('span').textContent = `${record.format.toUpperCase()} · ${modelos.fmt(record.triangles)} triángulos${isCurrent ? ' · en la mesa' : ''}`;
    const show = li.querySelector('[data-act="show"]');
    show.disabled = isCurrent;
    show.setAttribute('aria-label', `Proyectar ${record.name} en la mesa`);
    show.addEventListener('click', () => project(record));
    const del = li.querySelector('[data-act="remove"]');
    del.setAttribute('aria-label', `Quitar ${record.name}`);
    del.addEventListener('click', () => remove(record));
    return li;
  }

  load();
  return { render, addFiles };
}
