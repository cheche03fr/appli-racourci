'use strict';

// Scan codes (set 1) as Interception reports them. `true` = extended key (INTERCEPTION_KEY_E0).
const KEY_DOWN = 0x00;
const KEY_UP = 0x01;
const KEY_E0 = 0x02;

const KEYS = {
  Esc: [0x01], '1': [0x02], '2': [0x03], '3': [0x04], '4': [0x05], '5': [0x06], '6': [0x07], '7': [0x08],
  '8': [0x09], '9': [0x0a], '0': [0x0b], Backspace: [0x0e], Tab: [0x0f],
  Q: [0x10], W: [0x11], E: [0x12], R: [0x13], T: [0x14], Y: [0x15], U: [0x16], I: [0x17], O: [0x18], P: [0x19],
  Enter: [0x1c], Ctrl: [0x1d], A: [0x1e], S: [0x1f], D: [0x20], F: [0x21], G: [0x22], H: [0x23], J: [0x24],
  K: [0x25], L: [0x26], Shift: [0x2a], Z: [0x2c], X: [0x2d], C: [0x2e], V: [0x2f], B: [0x30], N: [0x31],
  M: [0x32], RShift: [0x36], 'Num*': [0x37], Alt: [0x38], Space: [0x39], CapsLock: [0x3a],
  F1: [0x3b], F2: [0x3c], F3: [0x3d], F4: [0x3e], F5: [0x3f], F6: [0x40], F7: [0x41], F8: [0x42], F9: [0x43],
  F10: [0x44], NumLock: [0x45], ScrollLock: [0x46],
  Num7: [0x47], Num8: [0x48], Num9: [0x49], 'Num-': [0x4a], Num4: [0x4b], Num5: [0x4c], Num6: [0x4d],
  'Num+': [0x4e], Num1: [0x4f], Num2: [0x50], Num3: [0x51], Num0: [0x52], 'Num.': [0x53],
  F11: [0x57], F12: [0x58], F13: [0x64], F14: [0x65], F15: [0x66], F16: [0x67], F17: [0x68], F18: [0x69],
  F19: [0x6a], F20: [0x6b], F21: [0x6c], F22: [0x6d], F23: [0x6e], F24: [0x76],
  MediaPrev: [0x10, true], MediaNext: [0x19, true], NumEnter: [0x1c, true], RCtrl: [0x1d, true],
  VolumeMute: [0x20, true], MediaPlayPause: [0x22, true], MediaStop: [0x24, true], VolumeDown: [0x2e, true],
  VolumeUp: [0x30, true], 'Num/': [0x35, true], PrintScreen: [0x37, true], AltGr: [0x38, true],
  Home: [0x47, true], Up: [0x48, true], PageUp: [0x49, true], Left: [0x4b, true], Right: [0x4d, true],
  End: [0x4f, true], Down: [0x50, true], PageDown: [0x51, true], Insert: [0x52, true], Delete: [0x53, true],
  Win: [0x5b, true], RWin: [0x5c, true], Menu: [0x5d, true],
};

const MEDIA_KEYS = ['VolumeUp', 'VolumeDown', 'VolumeMute', 'MediaPlayPause', 'MediaNext', 'MediaPrev', 'MediaStop'];

const ALIASES = { control: 'Ctrl', ctl: 'Ctrl', maj: 'Shift', windows: 'Win', echap: 'Esc', escape: 'Esc', entree: 'Enter', espace: 'Space', suppr: 'Delete', del: 'Delete' };

const byLowerName = new Map(Object.keys(KEYS).map((name) => [name.toLowerCase(), name]));
const nameById = new Map(Object.entries(KEYS).map(([name, [code, e0]]) => [keyId(code, e0), name]));

/** Stable id of a physical key, e.g. "71" or "e0-72". */
function keyId(code, e0) {
  return e0 ? `e0-${code}` : String(code);
}

const LAYOUT_KEY = /^[A-Z0-9]$/;
const noLayout = () => null;

/**
 * Readable name of a key id, e.g. "Num7"; unknown keys show their id.
 * @param {(scanCode: number) => string | null} charOf letter/digit printed on that key for the current layout
 */
function keyLabel(id, charOf = noLayout) {
  const layoutChar = /^\d+$/.test(id) ? charOf(Number(id)) : null;
  return layoutChar || nameById.get(id) || `Touche ${id}`;
}

function resolveKeyName(name) {
  const lower = name.trim().toLowerCase();
  return byLowerName.get(lower) || ALIASES[lower] || null;
}

/**
 * Parses "Ctrl+Shift+M" into the strokes to send: every key down in order, then up in reverse.
 * Letters and digits follow the keyboard layout (Ctrl+A is the key printing A, also on AZERTY).
 * @param {string} shortcut
 * @param {(char: string) => number | null} scanCodeOf scan code of a letter/digit for the current layout
 * @returns {{code: number, state: number}[]}
 */
function shortcutToStrokes(shortcut, scanCodeOf = noLayout) {
  const names = String(shortcut).split('+').filter((part) => part.trim() !== '');
  if (names.length === 0) throw new Error('Raccourci vide');
  const keys = names.map((name) => {
    const resolved = resolveKeyName(name);
    if (!resolved) throw new Error(`Touche inconnue : « ${name.trim()} »`);
    const layoutCode = LAYOUT_KEY.test(resolved) ? scanCodeOf(resolved) : null;
    return layoutCode ? [layoutCode] : KEYS[resolved];
  });
  const stroke = ([code, e0], up) => ({ code, state: (up ? KEY_UP : KEY_DOWN) | (e0 ? KEY_E0 : 0) });
  return [...keys.map((key) => stroke(key, false)), ...[...keys].reverse().map((key) => stroke(key, true))];
}

module.exports = { KEY_DOWN, KEY_UP, KEY_E0, KEYS, MEDIA_KEYS, keyId, keyLabel, shortcutToStrokes };
