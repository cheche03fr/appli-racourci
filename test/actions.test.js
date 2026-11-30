'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createActionRunner } = require('../src/actions');

function setup() {
  const calls = [];
  const run = createActionRunner({
    sendStrokes: (strokes) => calls.push(['strokes', strokes.length]),
    playSound: (file, volume) => calls.push(['sound', file, volume]),
    obs: { call: async (request, data) => calls.push(['obs', request, data]) },
  });
  return { run, calls };
}

test('each action type reaches the right output', async () => {
  const { run, calls } = setup();
  await run({ type: 'shortcut', keys: 'Ctrl+M' });
  await run({ type: 'media', key: 'VolumeUp' });
  await run({ type: 'sound', file: 'C:\\son.mp3', volume: 0.4 });
  await run({ type: 'obs', request: 'SetCurrentProgramScene', scene: 'Jeu' });
  await run({ type: 'obs', request: 'ToggleInputMute', input: 'Micro' });
  await run({ type: 'obs', request: 'ToggleStream' });
  assert.deepEqual(calls, [
    ['strokes', 4],
    ['strokes', 2],
    ['sound', 'C:\\son.mp3', 0.4],
    ['obs', 'SetCurrentProgramScene', { sceneName: 'Jeu' }],
    ['obs', 'ToggleInputMute', { inputName: 'Micro' }],
    ['obs', 'ToggleStream', undefined],
  ]);
});

test('an unknown action type is refused', async () => {
  const { run } = setup();
  await assert.rejects(run({ type: 'exec' }), /inconnu/);
});
