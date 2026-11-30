'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateAction, normalizeConfig, loadConfig, saveConfig } = require('../src/config');

test('validateAction keeps only the fields of each action type', () => {
  assert.deepEqual(validateAction({ type: 'obs', request: 'SetCurrentProgramScene', scene: ' Jeu ', input: 'Micro' }),
    { type: 'obs', request: 'SetCurrentProgramScene', scene: 'Jeu' });
  assert.deepEqual(validateAction({ type: 'obs', request: 'ToggleRecord', scene: 'x' }), { type: 'obs', request: 'ToggleRecord' });
  assert.deepEqual(validateAction({ type: 'media', key: 'VolumeMute' }), { type: 'media', key: 'VolumeMute' });
  assert.deepEqual(validateAction({ type: 'shortcut', keys: 'Alt+F4' }), { type: 'shortcut', keys: 'Alt+F4' });
});

test('validateAction checks sound files and volume', () => {
  const file = path.join(os.tmpdir(), 'son.mp3');
  assert.deepEqual(validateAction({ type: 'sound', file, volume: 0.5 }), { type: 'sound', file, volume: 0.5 });
  assert.throws(() => validateAction({ type: 'sound', file: 'son.mp3' }), /Fichier son invalide/);
  assert.throws(() => validateAction({ type: 'sound', file: path.join(os.tmpdir(), 'virus.exe') }), /Fichier son invalide/);
  assert.throws(() => validateAction({ type: 'sound', file, volume: 2 }), /Volume/);
});

test('validateAction rejects incomplete or unknown actions', () => {
  assert.throws(() => validateAction({ type: 'obs', request: 'SetCurrentProgramScene' }), /Scène/);
  assert.throws(() => validateAction({ type: 'obs', request: 'Shutdown' }), /OBS inconnue/);
  assert.throws(() => validateAction({ type: 'shortcut', keys: 'Ctrl+Banane' }), /Banane/);
  assert.throws(() => validateAction({ type: 'exec', command: 'calc' }), /inconnu/);
  assert.throws(() => validateAction(null), /manquante/);
});

test('normalizeConfig drops broken bindings and fills defaults', (t) => {
  t.mock.method(console, 'warn', () => {});
  const config = normalizeConfig({
    keyboard: { hardwareId: 'HID\\VID_1', device: 3 },
    bindings: { 71: { label: 'Jeu', action: { type: 'obs', request: 'SetCurrentProgramScene', scene: 'Jeu' } }, 72: { action: { type: 'exec' } } },
  });
  assert.deepEqual(config.keyboard, { hardwareId: 'HID\\VID_1', device: 3 });
  assert.deepEqual(Object.keys(config.bindings), ['71']);
  assert.equal(config.obs.url, 'ws://127.0.0.1:4455');
  assert.equal(config.theme, 'dark');
});

test('normalizeConfig keeps a known theme and ignores anything else', () => {
  assert.equal(normalizeConfig({ theme: 'light' }).theme, 'light');
  assert.equal(normalizeConfig({ theme: 'rose' }).theme, 'dark');
});

test('saveConfig then loadConfig round-trips, and a corrupted file is kept aside', (t) => {
  t.mock.method(console, 'warn', () => {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'appli-racourci-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config.json');

  assert.equal(loadConfig(file).keyboard, null);
  const config = normalizeConfig({ keyboard: { hardwareId: 'HID\\VID_1', device: 2 } });
  saveConfig(file, config);
  assert.deepEqual(loadConfig(file), config);

  fs.writeFileSync(file, '{ pas du json');
  assert.equal(loadConfig(file).keyboard, null);
  assert.equal(fs.readdirSync(dir).filter((name) => name.startsWith('config.json.corrompu-')).length, 1);
});
