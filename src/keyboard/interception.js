'use strict';

const koffi = require('koffi');
const { KEY_UP, KEY_E0, keyId } = require('./keymap');

const MAX_KEYBOARD = 10;
const FILTER_NONE = 0x0000;
const FILTER_ALL = 0xffff;
const WAIT_MS = 250; // the loop wakes up at least this often to notice stop() and replugged keyboards
const RESCAN_MS = 3000;
const STROKE_SIZE = 20; // sizeof(InterceptionStroke)
const HWID_BUFFER_SIZE = 1024;
const IDENTIFY_TIMEOUT_MS = 20000;

const isKeyboard = (device) => (device >= 1 && device <= MAX_KEYBOARD ? 1 : 0);

function bind(dllPath) {
  const lib = koffi.load(dllPath);
  koffi.proto('int InterceptionPredicate(int device)');
  return {
    createContext: lib.func('void *interception_create_context()'),
    destroyContext: lib.func('void interception_destroy_context(void *ctx)'),
    setFilter: lib.func('void interception_set_filter(void *ctx, InterceptionPredicate *predicate, uint16_t filter)'),
    waitWithTimeout: lib.func('int interception_wait_with_timeout(void *ctx, unsigned long ms)'),
    send: lib.func('int interception_send(void *ctx, int device, void *stroke, unsigned int count)'),
    receive: lib.func('int interception_receive(void *ctx, int device, void *stroke, unsigned int count)'),
    getHardwareId: lib.func('unsigned int interception_get_hardware_id(void *ctx, int device, void *buffer, unsigned int size)'),
  };
}

/**
 * Index of the keyboard to capture: the saved index if it still has the same hardware id
 * (two identical keyboards share an id), else the first keyboard with that id, else 0 (none).
 * @param {{device: number, hardwareId: string}[]} keyboards
 * @param {{device: number, hardwareId: string} | null} target
 */
function pickDevice(keyboards, target) {
  if (!target || !target.hardwareId) return 0;
  const same = keyboards.filter((keyboard) => keyboard.hardwareId === target.hardwareId);
  const exact = same.find((keyboard) => keyboard.device === target.device);
  return (exact || same[0] || { device: 0 }).device;
}

/**
 * Captures one dedicated keyboard: its keys are swallowed (no other program sees them) and reported to onKey.
 * Every other keyboard is never filtered, so it keeps working even if this app freezes.
 * Returns null when the Interception driver is not installed.
 */
function createKeyboardCapture({ dllPath, onKey, onError }) {
  const api = bind(dllPath);
  const ctx = api.createContext();
  if (!ctx) return null;

  const stroke = Buffer.alloc(STROKE_SIZE);
  const pressed = new Set();
  let target = null;
  let device = 0;
  let identifying = null;
  let stopped = null;
  let lastScan = Date.now();

  function listKeyboards() {
    const buffer = Buffer.alloc(HWID_BUFFER_SIZE);
    const keyboards = [];
    for (let index = 1; index <= MAX_KEYBOARD; index += 1) {
      const size = api.getHardwareId(ctx, index, buffer, HWID_BUFFER_SIZE);
      if (size > 0) keyboards.push({ device: index, hardwareId: buffer.toString('utf16le', 0, size).split('\0')[0] });
    }
    return keyboards;
  }

  function applyFilter() {
    api.setFilter(ctx, isKeyboard, FILTER_NONE);
    if (identifying) api.setFilter(ctx, isKeyboard, FILTER_ALL);
    else if (device) api.setFilter(ctx, (index) => (index === device ? 1 : 0), FILTER_ALL);
  }

  function rescan() {
    lastScan = Date.now();
    const next = pickDevice(listKeyboards(), target);
    // Refilter only on change: between the two set_filter calls a key could slip through.
    if (next !== device) {
      device = next;
      applyFilter();
    }
  }

  function finishIdentify(index) {
    const found = listKeyboards().find((keyboard) => keyboard.device === index) || { device: index, hardwareId: '' };
    clearTimeout(identifying.timer);
    const { resolve } = identifying;
    identifying = null;
    target = found;
    device = index;
    applyFilter();
    resolve(found);
  }

  function handleStroke(index) {
    if (api.receive(ctx, index, stroke, 1) <= 0) return;
    const code = stroke.readUInt16LE(0);
    const state = stroke.readUInt16LE(2);
    const up = (state & KEY_UP) !== 0;
    if (identifying && !up) {
      finishIdentify(index);
      return;
    }
    if (identifying || index !== device) {
      api.send(ctx, index, stroke, 1); // not the Stream Deck keyboard: hand the key back untouched
      return;
    }
    const id = keyId(code, (state & KEY_E0) !== 0);
    if (up) pressed.delete(id);
    else if (!pressed.has(id)) {
      pressed.add(id); // held keys auto-repeat: only the first press counts
      onKey(id);
    }
  }

  function loop() {
    if (stopped) {
      api.destroyContext(ctx);
      stopped();
      return;
    }
    api.waitWithTimeout.async(ctx, WAIT_MS, (err, index) => {
      try {
        if (err) throw err;
        if (index > 0) handleStroke(index);
        if (Date.now() - lastScan > RESCAN_MS) rescan();
      } catch (error) {
        onError(error);
      }
      loop();
    });
  }

  loop();

  return {
    /** @param {{device: number, hardwareId: string} | null} next */
    setTarget(next) {
      target = next;
      device = pickDevice(listKeyboards(), target);
      applyFilter();
    },
    isConnected: () => device !== 0,
    /** Resolves with the keyboard of the next key pressed on any keyboard; that key press is swallowed. */
    identify() {
      if (identifying) return Promise.reject(new Error('Identification déjà en cours'));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          identifying = null;
          applyFilter();
          reject(new Error('Aucune touche pressée'));
        }, IDENTIFY_TIMEOUT_MS);
        identifying = { resolve, reject, timer };
        applyFilter();
      });
    },
    /** Types strokes as if they came from the Stream Deck keyboard (they are not captured again). */
    send(strokes) {
      const index = device || (listKeyboards()[0] || { device: 0 }).device;
      if (!index) throw new Error('Aucun clavier disponible pour envoyer le raccourci');
      for (const { code, state } of strokes) {
        const out = Buffer.alloc(STROKE_SIZE);
        out.writeUInt16LE(code, 0);
        out.writeUInt16LE(state, 2);
        api.send(ctx, index, out, 1);
      }
    },
    stop() {
      if (identifying) {
        clearTimeout(identifying.timer);
        identifying.reject(new Error('Application fermée'));
        identifying = null;
      }
      return new Promise((resolve) => { stopped = resolve; });
    },
  };
}

module.exports = { createKeyboardCapture, pickDevice };
