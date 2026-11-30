'use strict';

const { shortcutToStrokes } = require('./keyboard/keymap');

function obsRequestData(action) {
  if (action.scene) return { sceneName: action.scene };
  if (action.input) return { inputName: action.input };
  return undefined;
}

/**
 * @param {{sendStrokes: Function, playSound: Function, obs: {call: Function}, scanCodeOf?: Function}} deps
 * @returns {(action: object) => Promise<void>} runs one validated action
 */
function createActionRunner({ sendStrokes, playSound, obs, scanCodeOf }) {
  return async function run(action) {
    switch (action.type) {
      case 'shortcut':
        return sendStrokes(shortcutToStrokes(action.keys, scanCodeOf));
      case 'media':
        return sendStrokes(shortcutToStrokes(action.key));
      case 'sound':
        return playSound(action.file, action.volume);
      case 'obs':
        await obs.call(action.request, obsRequestData(action));
        return undefined;
      default:
        throw new Error("Type d'action inconnu");
    }
  };
}

module.exports = { createActionRunner };
