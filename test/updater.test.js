'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startupAction, friendlyUpdateError } = require('../src/updater');
const { normalizeUpdates } = require('../src/config');

test('a downloaded update not installed yet is installed at the next start', () => {
  assert.equal(startupAction({ version: '0.3.0', beta: false }, '0.2.6', true), 'install');
});

test('once the update is installed the marker is cleared', () => {
  assert.equal(startupAction({ version: '0.3.0' }, '0.3.0', true), 'clear');
});

test('nothing happens without a marker or in the development version', () => {
  assert.equal(startupAction(null, '0.2.6', true), 'none');
  assert.equal(startupAction({ version: 3 }, '0.2.6', true), 'none');
  assert.equal(startupAction({ version: '0.3.0' }, '0.2.6', false), 'none');
});

test('update preferences are off unless explicitly true', () => {
  assert.deepEqual(normalizeUpdates(undefined), { beta: false, auto: false });
  assert.deepEqual(normalizeUpdates({ beta: 'yes', auto: true }), { beta: false, auto: true });
});

test('update errors are turned into one readable sentence', () => {
  const github404 = new Error('HttpError: 404 \n"method: GET url: https://github.com/x/y/releases.atom"\nHeaders: {...}');
  assert.match(friendlyUpdateError(github404), /Aucune version publiée/);
  assert.match(friendlyUpdateError(new Error('net::ERR_INTERNET_DISCONNECTED')), /connexion Internet/);
  assert.equal(friendlyUpdateError(new Error('Autre souci\ndétails')), 'Autre souci');
  assert.ok(friendlyUpdateError(new Error('x'.repeat(500))).length <= 161);
});
