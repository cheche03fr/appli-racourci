'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { keyId, keyLabel, shortcutToStrokes, KEY_UP, KEY_E0 } = require('../src/keyboard/keymap');
const { pickDevice, shortcutRecorder, createPressFilter } = require('../src/keyboard/interception');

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

// AZERTY: A and Q are swapped compared to QWERTY, so are Z and W.
const AZERTY = { A: 0x10, Q: 0x1e, Z: 0x11, W: 0x2c };

test('letters follow the keyboard layout: on AZERTY, Ctrl+A presses the key printing A', () => {
  const strokes = shortcutToStrokes('Ctrl+A', (char) => AZERTY[char] || null);
  assert.deepEqual(strokes.map((stroke) => stroke.code), [0x1d, 0x10, 0x10, 0x1d]);
});

test('without layout information letters fall back to their QWERTY position', () => {
  assert.equal(shortcutToStrokes('A', () => null)[0].code, 0x1e);
});

test('keyLabel names letters as printed on the keyboard', () => {
  const charOf = (scanCode) => Object.keys(AZERTY).find((char) => AZERTY[char] === scanCode) || null;
  assert.equal(keyLabel('16', charOf), 'A');
  assert.equal(keyLabel('71', charOf), 'Num7');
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

// Key ids: Alt = 56, Ctrl = 29, Shift = 42, Tab = 15, Win = e0-91, D (QWERTY position) = 32.
const press = (record, events) => events.reduce((result, [id, up]) => result || record(1, id, up), undefined);

test('the recorder returns Alt+Tab instead of letting Windows switch windows', () => {
  assert.deepEqual(press(shortcutRecorder(), [['56', false], ['15', false]]), { modifiers: ['56'], key: '15' });
});

test('the recorder keeps modifiers in the order they were pressed, without auto-repeat duplicates', () => {
  const events = [['29', false], ['42', false], ['42', false], ['e0-91', false], ['32', false]];
  assert.deepEqual(press(shortcutRecorder(), events), { modifiers: ['29', '42', 'e0-91'], key: '32' });
});

test('a modifier released before the main key is not part of the shortcut', () => {
  assert.deepEqual(press(shortcutRecorder(), [['29', false], ['29', true], ['15', false]]), { modifiers: [], key: '15' });
});

test('the recorder keeps listening while only modifiers are pressed', () => {
  assert.equal(press(shortcutRecorder(), [['29', false], ['42', false]]), undefined);
});

test('a held key triggers once, its auto-repeats are ignored, and a new press triggers again', () => {
  const isNewPress = createPressFilter();
  assert.equal(isNewPress('49', false, 0), true);
  assert.equal(isNewPress('49', false, 500), false); // first auto-repeat
  assert.equal(isNewPress('49', false, 530), false);
  assert.equal(isNewPress('49', true, 600), false);
  assert.equal(isNewPress('49', false, 700), true);
});

test('a key whose release was lost is not dead: it triggers again after a pause', () => {
  const isNewPress = createPressFilter();
  isNewPress('49', false, 0); // released while another program had the keyboard: no "up" received
  assert.equal(isNewPress('49', false, 5000), true);
});

test('reset forgets every held key', () => {
  const isNewPress = createPressFilter();
  isNewPress('49', false, 0);
  isNewPress.reset();
  assert.equal(isNewPress('49', false, 10), true);
});
