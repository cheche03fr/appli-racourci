'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { MEDIA_KEYS, shortcutToStrokes } = require('./keyboard/keymap');

const OBS_REQUESTS = ['SetCurrentProgramScene', 'ToggleRecord', 'ToggleStream', 'ToggleInputMute'];
const SOUND_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac'];
const MAX_TEXT = 300;
const DEFAULT_OBS_URL = 'ws://127.0.0.1:4455';
const THEMES = ['dark', 'light'];

const defaults = () => ({
  theme: 'dark',
  updates: { beta: false, auto: false },
  keyboard: null,
  obs: { url: DEFAULT_OBS_URL, password: '' },
  bindings: {},
});

/** Update preferences: only real booleans count, anything else means "off". */
function normalizeUpdates(raw) {
  return { beta: raw?.beta === true, auto: raw?.auto === true };
}

function text(value, field, { required = true } = {}) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && result === '') throw new Error(`Champ « ${field} » à remplir`);
  if (result.length > MAX_TEXT) throw new Error(`Champ « ${field} » trop long (${MAX_TEXT} caractères maximum)`);
  return result;
}

/** Checks an action coming from the window or the config file and returns a clean copy. */
function validateAction(action) {
  if (!action || typeof action !== 'object') throw new Error('Action manquante');
  switch (action.type) {
    case 'shortcut': {
      const keys = text(action.keys, 'Raccourci');
      shortcutToStrokes(keys); // throws on unknown keys
      return { type: 'shortcut', keys };
    }
    case 'media':
      if (!MEDIA_KEYS.includes(action.key)) throw new Error('Touche média inconnue');
      return { type: 'media', key: action.key };
    case 'sound': {
      const file = text(action.file, 'Fichier son');
      if (!path.isAbsolute(file) || !SOUND_EXTENSIONS.includes(path.extname(file).toLowerCase())) {
        throw new Error('Fichier son invalide (mp3, wav, ogg, m4a ou flac)');
      }
      const volume = Number(action.volume ?? 1);
      if (!(volume >= 0 && volume <= 1)) throw new Error('Volume entre 0 et 100 %');
      return { type: 'sound', file, volume };
    }
    case 'obs': {
      if (!OBS_REQUESTS.includes(action.request)) throw new Error('Action OBS inconnue');
      if (action.request === 'SetCurrentProgramScene') return { type: 'obs', request: action.request, scene: text(action.scene, 'Scène') };
      if (action.request === 'ToggleInputMute') return { type: 'obs', request: action.request, input: text(action.input, 'Source audio') };
      return { type: 'obs', request: action.request };
    }
    default:
      throw new Error("Type d'action inconnu");
  }
}

function validateBinding(binding) {
  return { label: text(binding && binding.label, 'Nom', { required: false }), action: validateAction(binding && binding.action) };
}

/** Builds a valid config from anything read on disk; a broken binding is dropped with a warning, not fatal. */
function normalizeConfig(raw) {
  const config = defaults();
  if (!raw || typeof raw !== 'object') return config;
  if (THEMES.includes(raw.theme)) config.theme = raw.theme;
  config.updates = normalizeUpdates(raw.updates);
  const keyboard = raw.keyboard;
  if (keyboard && typeof keyboard.hardwareId === 'string' && Number.isInteger(keyboard.device)) {
    config.keyboard = { hardwareId: keyboard.hardwareId, device: keyboard.device };
  }
  if (raw.obs && typeof raw.obs === 'object') {
    config.obs = {
      url: typeof raw.obs.url === 'string' && raw.obs.url.trim() ? raw.obs.url.trim() : DEFAULT_OBS_URL,
      password: typeof raw.obs.password === 'string' ? raw.obs.password : '',
    };
  }
  for (const [id, binding] of Object.entries(raw.bindings || {})) {
    try {
      config.bindings[id] = validateBinding(binding);
    } catch (error) {
      console.warn(`Touche ${id} ignorée dans la configuration : ${error.message}`);
    }
  }
  return config;
}

/** Reads the config; a corrupted file is kept aside (never overwritten) and defaults are used. */
function loadConfig(file) {
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return defaults();
    throw error;
  }
  try {
    return normalizeConfig(JSON.parse(content));
  } catch (error) {
    const aside = `${file}.corrompu-${Date.now()}`;
    fs.renameSync(file, aside);
    console.warn(`Configuration illisible (${error.message}), mise de côté dans ${aside}`);
    return defaults();
  }
}

function saveConfig(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(config, null, 2));
  fs.renameSync(temp, file); // atomic: a crash mid-write never leaves a half-written config
}

module.exports = { OBS_REQUESTS, THEMES, normalizeUpdates, validateAction, validateBinding, normalizeConfig, loadConfig, saveConfig };
