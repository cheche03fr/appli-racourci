'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { keyId, keyLabel, shortcutToStrokes, KEY_UP, KEY_E0 } = require('../src/keyboard/keymap');
const { pickDevice } = require('../src/keyboard/interception');

test('keyId distinguishes extended keys', () => {
  assert.equal(keyId(0x48, false), '72');
  assert.equal(keyId(0x48, true), 'e0-72');
});

test('keyLabel names known keys and falls back to the id', () => {
  assert.equal(keyLabel('71'), 'Num7');
  assert.equal(keyLabel('e0-72'), 'Up');
  assert.equal(keyLabel('200'), 'Touche 200');
});

test('shortcutToStrokes presses keys in order and releases them in reverse', () => {
  assert.deepEqual(shortcutToStrokes('Ctrl+Shift+M'), [
    { code: 0x1d, state: 0 }, { code: 0x2a, state: 0 }, { code: 0x32, state: 0 },
    { code: 0x32, state: KEY_UP }, { code: 0x2a, state: KEY_UP }, { code: 0x1d, state: KEY_UP },
  ]);
});

test('shortcutToStrokes accepts any case, spaces and French aliases', () => {
  assert.deepEqual(shortcutToStrokes(' ctrl + maj + m '), shortcutToStrokes('Ctrl+Shift+M'));
});

test('media keys are sent as extended scan codes', () => {
  assert.deepEqual(shortcutToStrokes('VolumeUp'), [{ code: 0x30, state: KEY_E0 }, { code: 0x30, state: KEY_UP | KEY_E0 }]);
});

test('shortcutToStrokes rejects unknown keys and empty shortcuts', () => {
  assert.throws(() => shortcutToStrokes('Ctrl+Banane'), /Banane/);
  assert.throws(() => shortcutToStrokes(' + '), /vide/);
});

const keyboards = [
  { device: 1, hardwareId: 'HID\\VID_AAAA' },
  { device: 2, hardwareId: 'HID\\VID_BBBB' },
  { device: 4, hardwareId: 'HID\\VID_BBBB' },
];

test('pickDevice keeps the saved index when its hardware id still matches', () => {
  assert.equal(pickDevice(keyboards, { device: 4, hardwareId: 'HID\\VID_BBBB' }), 4);
});

test('pickDevice follows the keyboard when it was plugged into another port', () => {
  assert.equal(pickDevice(keyboards, { device: 7, hardwareId: 'HID\\VID_BBBB' }), 2);
});

test('pickDevice captures nothing when the keyboard is unplugged or not chosen', () => {
  assert.equal(pickDevice(keyboards, { device: 3, hardwareId: 'HID\\VID_CCCC' }), 0);
  assert.equal(pickDevice(keyboards, null), 0);
  assert.equal(pickDevice(keyboards, { device: 1, hardwareId: '' }), 0);
});
