'use strict';

const koffi = require('koffi');

const MAPVK_VK_TO_VSC = 0;
const MAPVK_VSC_TO_VK = 1;
const isLetterOrDigitVk = (vk) => (vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5a);

/**
 * Letters and digits sit at different places on AZERTY and QWERTY: ask Windows where they are.
 * shortcut: uses the keyboard layout of this app's thread (the Windows default input language),
 * not the one of the focused window; switch to GetKeyboardLayout(foreground thread) if users mix layouts.
 */
function createLayout() {
  const user32 = koffi.load('user32.dll');
  const mapVirtualKey = user32.func('uint32_t MapVirtualKeyW(uint32_t code, uint32_t mapType)');
  return {
    /** "A" → scan code of the key printing A on this keyboard, or null. */
    scanCodeOf: (char) => mapVirtualKey(char.charCodeAt(0), MAPVK_VK_TO_VSC) || null,
    /** Scan code → the letter or digit printed on that key, or null for other keys. */
    charOf: (scanCode) => {
      const vk = mapVirtualKey(scanCode, MAPVK_VSC_TO_VK);
      return isLetterOrDigitVk(vk) ? String.fromCharCode(vk) : null;
    },
  };
}

module.exports = { createLayout };
