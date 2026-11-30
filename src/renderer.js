'use strict';

/* global api -- exposed by preload.js (contextBridge), already a global: redeclaring it is a SyntaxError */
const $ =(id) => document.getElementById(id);

const MEDIA_LABELS = {
  VolumeUp: 'Volume +', VolumeDown: 'Volume −', VolumeMute: 'Couper le son',
  MediaPlayPause: 'Lecture / pause', MediaNext: 'Piste suivante', MediaPrev: 'Piste précédente', MediaStop: 'Stop',
};
const OBS_LABELS = {
  SetCurrentProgramScene: 'Changer de scène', ToggleInputMute: 'Couper / rétablir une source',
  ToggleRecord: 'Enregistrement on/off', ToggleStream: 'Stream on/off',
};
const REFRESH_MS = 3000;
const TOAST_MS = 5000;
const PRESS_FLASH_MS = 260;

let state = null;
let editing = null; // { id, keyLabel, isNew }
let identifying = false;
let installing = false;

/** Small DOM builder: user text always goes through textContent, never innerHTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

function toast(message, kind = 'info') {
  const item = el('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  $('toasts').append(item);
  setTimeout(() => item.remove(), TOAST_MS);
}

/** Runs an async UI task: disables the button meanwhile and shows any error. */
async function guarded(task, button) {
  if (button) button.disabled = true;
  try {
    return await task();
  } catch (error) {
    toast(error.message, 'error');
    return undefined;
  } finally {
    if (button) button.disabled = false;
  }
}

function describe(action) {
  switch (action.type) {
    case 'shortcut': return action.keys;
    case 'media': return MEDIA_LABELS[action.key] || action.key;
    case 'sound': return action.file.split(/[\\/]/).pop();
    case 'obs':
      if (action.scene) return `Scène « ${action.scene} »`;
      if (action.input) return `Muet « ${action.input} »`;
      return OBS_LABELS[action.request];
    default: return '';
  }
}

function setChip(id, text, kind) {
  const chip = $(id);
  chip.textContent = text;
  chip.dataset.kind = kind;
}

function renderStatus() {
  const { driver, keyboard, keyboardConnected, obs } = state;
  setChip('status-driver', driver.status === 'ok' ? 'Pilote actif' : 'Pilote absent', driver.status === 'ok' ? 'ok' : 'bad');
  if (!keyboard) setChip('status-keyboard', 'Aucun clavier', 'warn');
  else setChip('status-keyboard', keyboardConnected ? 'Clavier branché' : 'Clavier débranché', keyboardConnected ? 'ok' : 'bad');
  setChip('status-obs', obs.connected ? 'OBS connecté' : 'OBS non connecté', obs.connected ? 'ok' : 'idle');
  const installButton = $('install-update');
  installButton.hidden = !state.updateReady;
  if (state.updateReady) {
    installButton.textContent = `Mettre à jour (v${state.updateReady})`;
    installButton.title = 'Installer la mise à jour téléchargée : l\'application redémarre';
  }
}

function setupStep(title, text, ...actions) {
  return [el('p', { class: 'setup-step' }, title), el('p', {}, text), el('div', { class: 'row' }, ...actions)];
}

const isSetupDone = () => state.driver.status === 'ok' && Boolean(state.keyboard) && !identifying;

/** Main screen: a banner leading to Settings while the driver or the keyboard is missing. */
function renderSetupNotice() {
  const notice = $('setup-notice');
  notice.hidden = isSetupDone();
  $('setup-notice-text').textContent = state.driver.status === 'ok'
    ? 'Choisis ton clavier Stream Deck pour commencer.'
    : 'Installe le pilote Interception pour commencer : il bloque les touches du clavier Stream Deck dans les autres programmes.';
}

/** Settings: driver install, then keyboard choice. */
function renderSetup() {
  const { driver, keyboard, keyboardConnected } = state;
  const panel = $('setup');
  let content;
  if (driver.status === 'error') {
    content = setupStep('Pilote Interception', `Le pilote n'a pas pu être chargé : ${driver.error}`);
  } else if (driver.status !== 'ok') {
    content = setupStep(
      '1 · Installer le pilote',
      installing
        ? 'Installation en cours… Windows va te demander l\'autorisation.'
        : "Pour que les touches de ton clavier Stream Deck n'arrivent dans aucun autre programme, Appli Racourci a besoin du pilote gratuit Interception. Il s'installe une seule fois, puis il faut redémarrer le PC.",
      el('button', { class: 'primary', type: 'button', disabled: installing, onclick: installDriver }, 'Installer le pilote'),
    );
  } else if (!keyboard || identifying) {
    content = setupStep(
      '2 · Choisir ton clavier Stream Deck',
      identifying
        ? 'Appuie maintenant sur une touche de ton clavier Stream Deck (surtout pas sur ton clavier principal).'
        : 'Branche le clavier qui servira de Stream Deck, puis clique sur le bouton et appuie sur une de ses touches.',
      identifying ? el('span', { class: 'pulse', 'aria-hidden': 'true' }) : el('button', { class: 'primary', type: 'button', onclick: identifyKeyboard }, 'Choisir mon clavier'),
    );
  } else {
    content = setupStep(
      keyboardConnected ? 'Clavier branché' : 'Clavier débranché',
      keyboardConnected
        ? 'Ses touches sont réservées à Appli Racourci : aucun autre programme ne les reçoit.'
        : "Le clavier n'est pas branché. Rebranche-le : il sera reconnu automatiquement.",
      el('button', { type: 'button', onclick: identifyKeyboard }, 'Changer de clavier'),
      el('button', { type: 'button', class: 'ghost', onclick: forgetKeyboard }, 'Oublier'),
    );
    const hwid = el('code', { class: 'hwid', title: keyboard.hardwareId }, keyboard.hardwareId || `Clavier n° ${keyboard.device}`);
    content.splice(2, 0, hwid); // own line, above the buttons
  }
  panel.dataset.done = String(isSetupDone());
  panel.replaceChildren(...content);
  renderSetupNotice();
}

// One page per action type, in this order.
const PAGES = [
  { type: 'obs', title: 'OBS', empty: 'Aucune touche OBS : change de scène, coupe ton micro, lance le stream…' },
  { type: 'sound', title: 'Sons', empty: 'Aucune touche son : joue un mp3, un wav… à la volée.' },
  { type: 'shortcut', title: 'Raccourcis clavier', empty: 'Aucun raccourci clavier : Ctrl+Z, Alt+Tab, une touche pour Discord…' },
  { type: 'media', title: 'Média et volume', empty: 'Aucune touche média : volume, lecture/pause, piste suivante…' },
];
const PAGE_STORAGE_KEY = 'page';
const isPage = (type) => PAGES.some((page) => page.type === type);
let currentPage = isPage(localStorage.getItem(PAGE_STORAGE_KEY)) ? localStorage.getItem(PAGE_STORAGE_KEY) : PAGES[0].type;

function showPage(type) {
  currentPage = type;
  localStorage.setItem(PAGE_STORAGE_KEY, type);
  renderKeys();
}

function keyCard(binding) {
  return el('li', {},
    el('button', { class: 'key-card', type: 'button', 'data-id': binding.id, 'data-type': binding.action.type, onclick: () => openEditor(binding.id, binding.keyLabel) },
      el('kbd', { class: 'keycap' }, binding.keyLabel),
      el('span', { class: 'key-name' }, binding.label || describe(binding.action)),
      binding.label ? el('span', { class: 'key-action' }, describe(binding.action)) : null));
}

/** Tabs with a count per action type, and the keys of the current page only. */
function renderKeys() {
  const sorted = [...state.bindings].sort((a, b) => a.keyLabel.localeCompare(b.keyLabel, 'fr', { numeric: true }));
  const countOf = (type) => sorted.filter((binding) => binding.action.type === type).length;
  $('page-tabs').replaceChildren(...PAGES.map((page) => el('button', {
    class: 'page-tab',
    type: 'button',
    role: 'tab',
    'data-type': page.type,
    'aria-selected': String(page.type === currentPage),
    onclick: () => showPage(page.type),
  }, page.title, el('span', { class: 'key-count' }, String(countOf(page.type))))));

  const page = PAGES.find((candidate) => candidate.type === currentPage);
  const onPage = sorted.filter((binding) => binding.action.type === currentPage);
  $('key-grid').dataset.type = currentPage;
  $('key-grid').replaceChildren(...onPage.map(keyCard));
  $('keys-empty').textContent = `${page.empty} Clique sur « Ajouter une touche », puis appuie sur une touche de ton clavier Stream Deck.`;
  $('keys-empty').hidden = onPage.length > 0;
}

function render() {
  renderStatus();
  renderSetup();
  renderKeys();
}

async function refresh() {
  const next = await api.getState();
  if (JSON.stringify(next) === JSON.stringify(state)) return; // re-rendering would steal keyboard focus
  state = next;
  render();
}

async function installDriver(event) {
  installing = true;
  renderSetup();
  await guarded(async () => {
    await api.installDriver();
    toast('Pilote installé. Redémarre ton PC, puis relance Appli Racourci.', 'ok');
  }, event.currentTarget);
  installing = false;
  renderSetup();
}

async function identifyKeyboard() {
  identifying = true;
  renderSetup();
  await guarded(async () => {
    state = await api.identifyKeyboard();
    toast('Clavier Stream Deck enregistré.', 'ok');
  });
  identifying = false;
  render();
}

async function forgetKeyboard(event) {
  await guarded(async () => {
    state = await api.forgetKeyboard();
    render();
  }, event.currentTarget);
}

// ---- Key editor ----

function bindingOf(id) {
  return state.bindings.find((binding) => binding.id === id) || null;
}

function showFieldsFor(type) {
  for (const fieldset of document.querySelectorAll('#editor fieldset')) fieldset.hidden = fieldset.dataset.type !== type;
  const request = $('f-obs-request').value;
  for (const label of document.querySelectorAll('#editor [data-obs]')) label.hidden = label.dataset.obs !== request;
}

function openEditor(id, keyLabel) {
  const binding = bindingOf(id);
  const action = binding ? binding.action : { type: currentPage }; // a new key gets the type of the open page
  editing = { id, keyLabel, isNew: !binding };
  $('editor-key').textContent = keyLabel;
  $('editor-title').textContent = binding ? 'Modifier la touche' : 'Nouvelle touche';
  $('f-label').value = binding ? binding.label : '';
  $('f-type').value = action.type;
  $('f-keys').value = action.keys || '';
  $('f-media').value = action.key || state.mediaKeys[0];
  $('f-file').value = action.file || '';
  $('f-volume').value = String(Math.round((action.volume ?? 1) * 100));
  $('f-volume-out').textContent = `${$('f-volume').value} %`;
  $('f-obs-request').value = action.request || 'SetCurrentProgramScene';
  $('f-scene').value = action.scene || '';
  $('f-input').value = action.input || '';
  $('f-delete').hidden = !binding;
  $('editor-error').textContent = '';
  showFieldsFor(action.type);
  $('editor').showModal();
}

function readAction() {
  const type = $('f-type').value;
  if (type === 'shortcut') return { type, keys: $('f-keys').value };
  if (type === 'media') return { type, key: $('f-media').value };
  if (type === 'sound') return { type, file: $('f-file').value, volume: Number($('f-volume').value) / 100 };
  return { type, request: $('f-obs-request').value, scene: $('f-scene').value, input: $('f-input').value };
}

async function editorTask(task, button) {
  $('editor-error').textContent = '';
  button.disabled = true;
  try {
    await task();
  } catch (error) {
    $('editor-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function fillDatalist(id, names) {
  $(id).replaceChildren(...names.map((name) => el('option', { value: name })));
}

async function loadObsNames(button) {
  const { scenes, inputs } = await api.obsLists();
  fillDatalist('obs-scenes', scenes);
  fillDatalist('obs-inputs', inputs);
  if (button) toast(`${scenes.length} scène(s) et ${inputs.length} source(s) chargées depuis OBS.`, 'ok');
}

function initEditor() {
  $('f-media').replaceChildren(...state.mediaKeys.map((key) => el('option', { value: key }, MEDIA_LABELS[key] || key)));
  $('f-type').addEventListener('change', () => showFieldsFor($('f-type').value));
  $('f-obs-request').addEventListener('change', () => showFieldsFor('obs'));
  $('f-volume').addEventListener('input', () => { $('f-volume-out').textContent = `${$('f-volume').value} %`; });
  $('f-pick').addEventListener('click', (event) => editorTask(async () => {
    const file = await api.pickSound();
    if (file) $('f-file').value = file;
  }, event.currentTarget));
  $('f-obs-load').addEventListener('click', (event) => editorTask(() => loadObsNames(event.currentTarget), event.currentTarget));
  $('f-test').addEventListener('click', (event) => editorTask(() => api.testAction(readAction()), event.currentTarget));
  $('f-cancel').addEventListener('click', () => $('editor').close());
  $('f-record').addEventListener('click', recordShortcut);
  $('editor').addEventListener('close', () => { if (recording) api.cancelRecord(); });
  $('f-delete').addEventListener('click', (event) => editorTask(async () => {
    state = await api.deleteBinding(editing.id);
    $('editor').close();
    render();
  }, event.currentTarget));
  $('editor-form').addEventListener('submit', (event) => {
    event.preventDefault();
    editorTask(async () => {
      const action = readAction();
      state = await api.saveBinding(editing.id, { label: $('f-label').value, action });
      $('editor').close();
      currentPage = action.type; // show the page where the key now lives
      localStorage.setItem(PAGE_STORAGE_KEY, currentPage);
      render();
      toast(`Touche ${editing.keyLabel} enregistrée.`, 'ok');
    }, $('f-save'));
  });
}

// ---- Record a shortcut ----

let recording = false;

/** The driver records the combination before Windows sees it, so Alt+Tab or Win+D are recorded, not executed. */
async function recordShortcut() {
  if (recording) {
    api.cancelRecord();
    return;
  }
  const button = $('f-record');
  const field = $('f-keys');
  recording = true;
  button.textContent = 'Appuie sur les touches…';
  button.classList.add('primary');
  field.placeholder = 'Échap pour annuler';
  $('editor-error').textContent = '';
  try {
    field.value = await api.recordShortcut();
  } catch (error) {
    if (error.message !== 'Annulé') $('editor-error').textContent = error.message;
  } finally {
    recording = false;
    button.textContent = 'Enregistrer la combinaison';
    button.classList.remove('primary');
    field.placeholder = 'Ctrl+Shift+M';
  }
}

// ---- Learn a new key ----

async function learnKey() {
  $('learn-hint').hidden = false;
  $('add-key').disabled = true;
  try {
    const { id, label } = await api.learnKey();
    openEditor(id, label);
  } catch (error) {
    if (error.message !== 'Annulé') toast(error.message, 'error');
  } finally {
    $('learn-hint').hidden = true;
    $('add-key').disabled = false;
  }
}

// ---- OBS settings ----

function initTheme() {
  const radios = document.querySelectorAll('input[name="theme"]');
  for (const radio of radios) {
    radio.checked = radio.value === state.theme;
    radio.addEventListener('change', () => guarded(async () => {
      state = await api.saveTheme(radio.value); // the page follows the system color scheme set by the main process
    }));
  }
}

function initUpdates() {
  $('app-version').textContent = state.version;
  const beta = $('update-beta');
  const auto = $('update-auto');
  beta.checked = state.updates.beta;
  auto.checked = state.updates.auto;
  const savePrefs = () => guarded(async () => {
    state = await api.saveUpdatePrefs({ beta: beta.checked, auto: auto.checked });
    render();
  });
  beta.addEventListener('change', savePrefs);
  auto.addEventListener('change', savePrefs);

  $('check-updates').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const status = $('update-status');
    button.disabled = true;
    status.textContent = 'Recherche en cours…';
    try {
      const result = await api.checkForUpdates();
      if (!result.updateAvailable) status.textContent = `Tu as la dernière version (${state.version}).`;
      else if (state.updates.auto) status.textContent = `Version ${result.version} trouvée : téléchargement, puis bouton « Mettre à jour » en haut.`;
      else status.textContent = `Version ${result.version} trouvée : téléchargement, puis une fenêtre te proposera de l'installer.`;
    } catch (error) {
      status.textContent = `Recherche impossible : ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });

  $('install-update').addEventListener('click', (event) => guarded(async () => {
    event.currentTarget.textContent = 'Installation…';
    if (!(await api.installUpdate())) throw new Error('Aucune mise à jour prête à installer.');
  }, event.currentTarget));
}

function initObs() {
  $('open-settings').addEventListener('click', () => $('settings').showModal());
  $('setup-open-settings').addEventListener('click', () => $('settings').showModal());
  $('close-settings').addEventListener('click', () => $('settings').close());
  $('obs-url').value = state.obs.url;
  $('obs-password').placeholder = state.obs.hasPassword ? 'Enregistré (laisser vide pour le garder)' : 'Aucun';
  $('obs-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const button = event.submitter;
    const password = $('obs-password').value;
    guarded(async () => {
      state = await api.saveObs({ url: $('obs-url').value, password: password === '' ? undefined : password });
      $('obs-password').value = '';
      $('obs-password').placeholder = state.obs.hasPassword ? 'Enregistré (laisser vide pour le garder)' : 'Aucun';
      $('obs-result').textContent = 'Connexion…';
      try {
        await loadObsNames();
        $('obs-result').textContent = 'Connecté à OBS.';
        $('obs-result').dataset.kind = 'ok';
      } catch (error) {
        $('obs-result').textContent = error.message;
        $('obs-result').dataset.kind = 'bad';
      }
      await refresh();
    }, button);
  });
}

// ---- Events from the main process ----

function flash(node) {
  if (!node) return;
  node.classList.add('pressed');
  setTimeout(() => node.classList.remove('pressed'), PRESS_FLASH_MS);
}

/** The pressed key lights up, and so does its page tab (visible even from another page). */
function flashKey(id) {
  flash(document.querySelector(`.key-card[data-id="${CSS.escape(id)}"]`));
  const binding = bindingOf(id);
  if (binding) flash(document.querySelector(`.page-tab[data-type="${binding.action.type}"]`));
}

function playSound({ data, type, volume }) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const audio = new Audio(url);
  audio.volume = volume;
  audio.addEventListener('ended', () => URL.revokeObjectURL(url));
  audio.play().catch((error) => {
    URL.revokeObjectURL(url);
    toast(`Son illisible : ${error.message}`, 'error');
  });
}

async function start() {
  state = await api.getState();
  initEditor();
  initTheme();
  initUpdates();
  initObs();
  render();
  $('add-key').addEventListener('click', learnKey);
  $('learn-cancel').addEventListener('click', () => api.cancelLearn());
  api.onKey(({ id }) => flashKey(id));
  api.onActionError(({ label, message }) => toast(`${label} : ${message}`, 'error'));
  api.onPlaySound(playSound);
  setInterval(() => refresh().catch((error) => toast(error.message, 'error')), REFRESH_MS);
}

start().catch((error) => toast(error.message, 'error'));
