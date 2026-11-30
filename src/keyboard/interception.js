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
const SESSION_TIMEOUT_MS = 20000;
// Ctrl, RCtrl, Shift, RShift, Alt, AltGr, Win, RWin
const MODIFIER_IDS = ['29', 'e0-29', '42', '54', '56', 'e0-56', 'e0-91', 'e0-92'];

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

// Windows repeats a held key after at most 1 s (keyboard settings max), then every ~30 ms.
const REPEAT_WINDOW_MS = 1100;

/**
 * Tells a real press from the auto-repeat of a held key. A key whose release was lost (stuck as "held")
 * counts again once it has been silent longer than any repeat delay, so it can never stay dead.
 * @returns {(id: string, up: boolean, now?: number) => boolean} true when the press should trigger its action
 */
function createPressFilter() {
  const lastDown = new Map();
  const filter = (id, up, now = Date.now()) => {
    if (up) {
      lastDown.delete(id);
      return false;
    }
    const previous = lastDown.get(id);
    lastDown.set(id, now);
    return previous === undefined || now - previous > REPEAT_WINDOW_MS;
  };
  filter.reset = () => lastDown.clear();
  return filter;
}

/**
 * Builds the shortcut recorder of an exclusive session: modifiers are collected while held,
 * the first other key ends the recording. Returns {modifiers, key} ids, or undefined to keep listening.
 */
function shortcutRecorder() {
  const held = [];
  return (_index, id, up) => {
    if (up) {
      if (held.includes(id)) held.splice(held.indexOf(id), 1);
      return undefined;
    }
    if (MODIFIER_IDS.includes(id)) {
      if (!held.includes(id)) held.push(id);
      return undefined;
    }
    return { modifiers: [...held], key: id };
  };
}

/**
 * Captures one dedicated keyboard: its keys are swallowed (no other program sees them) and reported to onKey.
 * Every other keyboard is only filtered during a short exclusive session (identify / record a shortcut),
 * so it keeps working even if this app freezes outside those.
 * Returns null when the Interception driver is not installed.
 */
function createKeyboardCapture({ dllPath, onKey, onError }) {
  const api = bind(dllPath);
  const ctx = api.createContext();
  if (!ctx) return null;

  const stroke = Buffer.alloc(STROKE_SIZE);
  const isNewPress = createPressFilter();
  let target = null;
  let device = 0;
  let session = null; // { onStroke, resolve, reject, timer, downs }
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
    if (session) api.setFilter(ctx, isKeyboard, FILTER_ALL);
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

  function endSession() {
    const ended = session;
    clearTimeout(ended.timer);
    session = null;
    isNewPress.reset(); // Stream Deck key releases swallowed by the session never reached the normal path
    applyFilter();
    return ended;
  }

  /** Every keyboard is captured until onStroke returns a result; all keys pressed meanwhile are swallowed. */
  function startSession(onStroke) {
    if (session) return Promise.reject(new Error('Une capture est déjà en cours'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => endSession().reject(new Error('Aucune touche pressée.')), SESSION_TIMEOUT_MS);
      session = { onStroke, resolve, reject, timer, downs: new Set() };
      applyFilter();
    });
  }

  function handleSessionStroke(index, id, up) {
    const key = `${index}:${id}`;
    // A key already held when the session started: let its release through, or Windows would see it stuck.
    if (up && !session.downs.has(key)) {
      api.send(ctx, index, stroke, 1);
      return;
    }
    if (up) session.downs.delete(key);
    else session.downs.add(key);
    const result = session.onStroke(index, id, up);
    if (result) endSession().resolve(result);
  }

  function handleStroke(index) {
    if (api.receive(ctx, index, stroke, 1) <= 0) return;
    const code = stroke.readUInt16LE(0);
    const state = stroke.readUInt16LE(2);
    const up = (state & KEY_UP) !== 0;
    const id = keyId(code, (state & KEY_E0) !== 0);
    if (session) {
      handleSessionStroke(index, id, up);
      return;
    }
    if (index !== device) {
      api.send(ctx, index, stroke, 1); // not the Stream Deck keyboard: hand the key back untouched
      return;
    }
    if (isNewPress(id, up)) onKey(id);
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
      return startSession((index, _id, up) => {
        if (up) return undefined;
        const found = listKeyboards().find((keyboard) => keyboard.device === index) || { device: index, hardwareId: '' };
        target = found;
        device = index;
        return found;
      });
    },
    /**
     * Records the next key combination pressed on any keyboard, before Windows sees it
     * (so Alt+Tab or Win+D are recorded instead of switching windows). Resolves with {modifiers, key} key ids.
     */
    recordShortcut: () => startSession(shortcutRecorder()),
    cancelSession() {
      if (session) endSession().reject(new Error('Annulé'));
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
      if (session) endSession().reject(new Error('Application fermée'));
      return new Promise((resolve) => { stopped = resolve; });
    },
  };
}

module.exports = { createKeyboardCapture, pickDevice, shortcutRecorder, createPressFilter };
