'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Electron prefixes errors thrown in the main process: keep only the message meant for the user.
const REMOTE_ERROR_PREFIX = /^Error invoking remote method '[^']+': (Error: )?/;

const invoke = (channel) => async (...args) => {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (error) {
    throw new Error(String(error.message).replace(REMOTE_ERROR_PREFIX, ''));
  }
};
const on = (channel) => (callback) => {
  ipcRenderer.on(channel, (_event, payload) => callback(payload));
};

contextBridge.exposeInMainWorld('api', {
  getState: invoke('get-state'),
  identifyKeyboard: invoke('identify-keyboard'),
  forgetKeyboard: invoke('forget-keyboard'),
  learnKey: invoke('learn-key'),
  cancelLearn: invoke('cancel-learn'),
  recordShortcut: invoke('record-shortcut'),
  cancelRecord: invoke('cancel-record'),
  saveBinding: invoke('save-binding'),
  deleteBinding: invoke('delete-binding'),
  testAction: invoke('test-action'),
  pickSound: invoke('pick-sound'),
  saveObs: invoke('save-obs'),
  obsLists: invoke('obs-lists'),
  saveTheme: invoke('save-theme'),
  checkForUpdates: invoke('check-updates'),
  installUpdate: invoke('install-update'),
  saveUpdatePrefs: invoke('save-update-prefs'),
  installDriver: invoke('install-driver'),
  onKey: on('key'),
  onActionError: on('action-error'),
  onPlaySound: on('play-sound'),
});
