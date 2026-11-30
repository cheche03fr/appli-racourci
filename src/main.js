'use strict';

const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, nativeImage, nativeTheme, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { createKeyboardCapture } = require('./keyboard/interception');
const { keyLabel: baseKeyLabel, MEDIA_KEYS } = require('./keyboard/keymap');
const { createLayout } = require('./keyboard/layout');
const { THEMES, normalizeUpdates, validateAction, validateBinding, loadConfig, saveConfig } = require('./config');
const updater = require('./updater');
const { createObs } = require('./obs');
const { createActionRunner } = require('./actions');

const TITLE = 'Appli Racourci';
const KEY_ID = /^(e0-)?\d{1,3}$/;
const LEARN_TIMEOUT_MS = 20000;
const MAX_SOUND_BYTES = 50 * 1024 * 1024;
const WINDOW_BACKGROUND = { dark: '#14161b', light: '#f3f1ec' }; // = --bg in style.css, shown while loading
const SOUND_TYPES = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };

const interceptionDir = app.isPackaged
  ? path.join(process.resourcesPath, 'interception')
  : path.join(__dirname, '..', 'vendor', 'interception');
const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
const configFile = () => path.join(app.getPath('userData'), 'config.json');

let win = null;
let tray = null;
let capture = null;
let driver = { status: 'missing', error: '' };
let config = null;
let learning = null;
let quitting = false;

// The OBS password is stored encrypted with the Windows account (DPAPI), never in clear text.
const encrypt = (password) => (password ? safeStorage.encryptString(password).toString('base64') : '');
function decrypt(stored) {
  if (!stored) return '';
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'));
  } catch (error) {
    console.warn('Mot de passe OBS illisible, à ressaisir :', error.message);
    return '';
  }
}

const layout = createLayout();
const keyLabel = (id) => baseKeyLabel(id, layout.charOf);
const obs = createObs(() => ({ url: config.obs.url, password: decrypt(config.obs.password) }));
const runAction = createActionRunner({ sendStrokes, playSound, obs, scanCodeOf: layout.scanCodeOf });

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function requireCapture() {
  if (!capture) throw new Error('Le pilote Interception n\'est pas installé.');
}

function sendStrokes(strokes) {
  requireCapture();
  capture.send(strokes);
}

async function playSound(file, volume) {
  let size;
  try {
    ({ size } = await fs.stat(file));
  } catch {
    throw new Error(`Fichier son introuvable : ${file}`);
  }
  if (size > MAX_SOUND_BYTES) throw new Error('Fichier son trop gros (50 Mo maximum).');
  const data = await fs.readFile(file);
  send('play-sound', { data, type: SOUND_TYPES[path.extname(file).toLowerCase()], volume });
}

function onKey(id) {
  const label = keyLabel(id);
  send('key', { id, label });
  if (learning) {
    clearTimeout(learning.timer);
    learning.resolve({ id, label });
    learning = null;
    return;
  }
  const binding = config.bindings[id];
  if (binding) {
    runAction(binding.action).catch((error) => send('action-error', { label: binding.label || label, message: error.message }));
  }
}

function startCapture() {
  try {
    capture = createKeyboardCapture({
      dllPath: path.join(interceptionDir, 'interception.dll'),
      onKey,
      onError: (error) => send('action-error', { label: 'Clavier', message: error.message }),
    });
    driver = { status: capture ? 'ok' : 'missing', error: '' };
    if (capture) capture.setTarget(config.keyboard);
  } catch (error) {
    driver = { status: 'error', error: error.message };
  }
}

/** The page follows prefers-color-scheme, which themeSource drives; it also themes the Windows title bar. */
function applyTheme(theme) {
  nativeTheme.themeSource = theme;
  if (win && !win.isDestroyed()) win.setBackgroundColor(WINDOW_BACKGROUND[theme]);
}

function state() {
  return {
    version: app.getVersion(),
    theme: config.theme,
    updates: config.updates,
    updateReady: updater.getReadyVersion(),
    driver,
    keyboard: config.keyboard,
    keyboardConnected: Boolean(capture && capture.isConnected()),
    bindings: Object.entries(config.bindings).map(([id, binding]) => ({ id, keyLabel: keyLabel(id), ...binding })),
    obs: { url: config.obs.url, hasPassword: Boolean(config.obs.password), connected: obs.isConnected() },
    mediaKeys: MEDIA_KEYS,
  };
}

function persist(next) {
  saveConfig(configFile(), next);
  config = next;
  return state();
}

function checkKeyId(id) {
  if (typeof id !== 'string' || !KEY_ID.test(id)) throw new Error('Touche invalide');
}

function validateObsUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url).trim());
  } catch {
    throw new Error('Adresse OBS invalide (exemple : ws://127.0.0.1:4455)');
  }
  if (!['ws:', 'wss:'].includes(parsed.protocol)) throw new Error('L\'adresse OBS doit commencer par ws:// ou wss://');
  return parsed.href.replace(/\/$/, '');
}

function cancelLearning() {
  if (!learning) return;
  clearTimeout(learning.timer);
  learning.reject(new Error('Annulé'));
  learning = null;
}

function learnKey() {
  requireCapture();
  if (!capture.isConnected()) throw new Error('Branche et choisis d\'abord ton clavier Stream Deck.');
  cancelLearning();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      learning = null;
      reject(new Error('Aucune touche pressée.'));
    }, LEARN_TIMEOUT_MS);
    learning = { resolve, reject, timer };
  });
}

const ESC_ID = '1';
const SAME_MODIFIER = { RCtrl: 'Ctrl', RShift: 'Shift', RWin: 'Win' };

/** Records a combination on any keyboard (before Windows sees it) and returns it as text, e.g. "Alt+Tab". */
async function recordShortcut() {
  requireCapture();
  const { modifiers, key } = await capture.recordShortcut();
  if (key === ESC_ID && modifiers.length === 0) throw new Error('Annulé');
  const names = [...modifiers, key].map((id) => {
    const name = keyLabel(id);
    if (name.startsWith('Touche ')) throw new Error(`${name} non prise en charge : écris le raccourci à la main.`);
    return SAME_MODIFIER[name] || name;
  });
  return names.join('+');
}

/** manual = Settings button: the install dialog is offered again even after "Plus tard". */
function checkForUpdates(manual) {
  if (!app.isPackaged) return Promise.reject(new Error('Recherche impossible dans la version de développement.'));
  return updater.checkForUpdates(config.updates.beta, manual, config.updates.auto);
}

function checkForUpdatesInBackground() {
  checkForUpdates(false).catch((error) => console.error('Mise à jour impossible :', error.message));
}

/** Runs the Interception installer as administrator (Windows asks for confirmation). */
function installDriver() {
  const exe = path.join(interceptionDir, 'install-interception.exe').replace(/'/g, "''");
  const command = `$p = Start-Process -FilePath '${exe}' -ArgumentList '/install' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('Installation annulée ou échouée.'))));
  });
}

const handlers = {
  'get-state': () => state(),
  'identify-keyboard': async () => {
    requireCapture();
    const keyboard = await capture.identify();
    return persist({ ...config, keyboard });
  },
  'forget-keyboard': () => {
    requireCapture();
    capture.setTarget(null);
    return persist({ ...config, keyboard: null });
  },
  'learn-key': learnKey,
  'cancel-learn': cancelLearning,
  'record-shortcut': recordShortcut,
  'cancel-record': () => { if (capture) capture.cancelSession(); },
  'save-binding': (id, binding) => {
    checkKeyId(id);
    return persist({ ...config, bindings: { ...config.bindings, [id]: validateBinding(binding) } });
  },
  'delete-binding': (id) => {
    checkKeyId(id);
    const { [id]: _removed, ...bindings } = config.bindings;
    return persist({ ...config, bindings });
  },
  'test-action': (action) => runAction(validateAction(action)),
  'pick-sound': async () => {
    const result = await dialog.showOpenDialog(win, {
      title: 'Choisir un son',
      properties: ['openFile'],
      filters: [{ name: 'Sons', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] }],
    });
    return result.canceled ? null : result.filePaths[0];
  },
  'save-obs': async (settings) => {
    const url = validateObsUrl(settings && settings.url);
    const password = typeof settings.password === 'string' ? encrypt(settings.password) : config.obs.password;
    const next = persist({ ...config, obs: { url, password } });
    await obs.reset();
    return next;
  },
  'obs-lists': () => obs.lists(),
  'check-updates': () => checkForUpdates(true),
  'install-update': () => updater.installNow(),
  'save-update-prefs': (prefs) => {
    const next = persist({ ...config, updates: normalizeUpdates(prefs) });
    if (app.isPackaged) checkForUpdatesInBackground(); // a new choice (beta, automatic) applies right away
    return next;
  },
  'save-theme': (theme) => {
    if (!THEMES.includes(theme)) throw new Error('Thème inconnu');
    applyTheme(theme);
    return persist({ ...config, theme });
  },
  'install-driver': installDriver,
};

function createWindow() {
  win = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 760,
    minHeight: 520,
    title: TITLE,
    icon: iconPath,
    backgroundColor: WINDOW_BACKGROUND[config.theme],
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false, // sounds must play while the window is hidden in the tray
    },
  });
  win.removeMenu();
  // The window only ever shows the app's own page: no navigation, no pop-ups.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());
  // Closing the window keeps the Stream Deck running in the tray; "Quitter" in the tray menu really quits.
  win.on('close', (event) => {
    if (!quitting) {
      event.preventDefault();
      win.hide();
    }
  });
}

function showWindow() {
  if (!win) return; // still installing an update at startup
  win.show();
  win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
  tray.setToolTip(TITLE);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Ouvrir', click: showWindow },
    { type: 'separator' },
    { label: 'Quitter', click: () => app.quit() },
  ]));
  tray.on('click', showWindow);
}

// Two instances would fight over the same keyboard.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(async () => {
    updater.setup({ mainWindowGetter: () => win });
    // Update downloaded in automatic mode but not installed: "Mise à jour en cours" screen, then restart.
    // Done before capturing the keyboard, so nothing has to be released.
    if (await updater.installPendingUpdateAtStartup()) return;
    config = loadConfig(configFile());
    applyTheme(config.theme); // before the window exists: no flash of the wrong theme
    for (const [channel, handler] of Object.entries(handlers)) {
      ipcMain.handle(channel, (_event, ...args) => handler(...args));
    }
    startCapture();
    createWindow();
    createTray();
    obs.keepConnected();
    updater.closeStartupSplash();
    if (app.isPackaged) checkForUpdatesInBackground();
  });
  app.on('before-quit', (event) => {
    quitting = true;
    if (!capture) return;
    // Release the keyboard cleanly before exiting.
    event.preventDefault();
    const stopping = capture;
    capture = null;
    stopping.stop().finally(() => app.quit());
  });
}
