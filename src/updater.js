'use strict';

// Updates from the Releases of cheche03fr/appli-racourci (electron-updater), same behaviour as Twitch Mod Manager:
// - Normal mode: background download, then a dialog asks "Installer maintenant / Plus tard".
// - Automatic mode (Settings checkbox): silent download and an "update" button in the header; if it is not used,
//   the update is installed at the next start, behind a "Mise à jour en cours" screen.
// beta = true: pre-releases (tags v1.2.3-beta.1) are offered too.
const fs = require('node:fs');
const path = require('node:path');
const { app, dialog, BrowserWindow } = require('electron');

const CHECK_TIMEOUT_MS = 60000; // at startup: without an answer from GitHub, the app opens normally
const SPLASH_BEFORE_INSTALL_MS = 1500; // time to see the screen before the installer closes the app

let autoUpdater = null;
let getMainWindow = () => null;
let autoMode = false;
let readyVersion = null; // version downloaded and ready to install (automatic mode)
let promptedVersion = null;
let startupInstalling = false;
let splash = null;

const markerFile = () => path.join(app.getPath('userData'), 'pending-update.json');

function readMarker() {
  try {
    return JSON.parse(fs.readFileSync(markerFile(), 'utf8'));
  } catch {
    return null;
  }
}

function writeMarker(marker) {
  try {
    fs.writeFileSync(markerFile(), JSON.stringify(marker), 'utf8');
  } catch (error) {
    console.error('Mise à jour : marqueur non enregistré :', error.message);
  }
}

function removeMarker() {
  try {
    fs.rmSync(markerFile(), { force: true });
  } catch (error) {
    console.error('Mise à jour : marqueur non supprimé :', error.message);
  }
}

/**
 * At startup: 'install' (update downloaded in automatic mode, not installed yet),
 * 'clear' (already installed: marker to remove) or 'none'.
 */
function startupAction(marker, currentVersion, isPackaged) {
  if (!isPackaged || typeof marker?.version !== 'string') return 'none';
  return marker.version === currentVersion ? 'clear' : 'install';
}

function getUpdater() {
  if (!autoUpdater) {
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoInstallOnAppQuit = false; // never installs without consent or automatic mode
    autoUpdater.on('update-downloaded', onDownloaded);
    autoUpdater.on('error', (error) => console.error('Mise à jour impossible :', error.message));
  }
  return autoUpdater;
}

function onDownloaded(info) {
  if (startupInstalling) return; // handled by installPendingUpdateAtStartup
  if (!autoMode) {
    promptInstall(info);
    return;
  }
  readyVersion = info.version;
  writeMarker({ version: info.version, beta: autoUpdater.allowPrerelease === true });
}

async function promptInstall(info) {
  if (promptedVersion === info.version) return; // already offered (new check after changing the beta choice)
  promptedVersion = info.version;
  const { response } = await dialog.showMessageBox(getMainWindow(), {
    type: 'info',
    title: 'Mise à jour disponible',
    message: `La version ${info.version} d'Appli Racourci est disponible.`,
    detail: `Version actuelle : ${app.getVersion()}\n\nVeux-tu l'installer maintenant ? L'application va redémarrer.`,
    buttons: ['Installer maintenant', 'Plus tard'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) autoUpdater.quitAndInstall();
}

const MAX_ERROR_LENGTH = 160;

/** electron-updater errors carry whole HTTP dumps: keep one sentence a user can act on. */
function friendlyUpdateError(error) {
  const message = String(error?.message || error);
  if (/\b404\b/.test(message)) return 'Aucune version publiée trouvée sur GitHub (dépôt privé ou aucune Release).';
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ECONNRESET|net::ERR_/.test(message)) return 'GitHub injoignable : vérifie ta connexion Internet.';
  const firstLine = message.split('\n')[0].trim();
  return firstLine.length > MAX_ERROR_LENGTH ? `${firstLine.slice(0, MAX_ERROR_LENGTH)}…` : firstLine;
}

/**
 * Looks for an update. manual = true (Settings button): the install dialog is offered again even after
 * "Plus tard". auto = automatic mode checked. Returns { updateAvailable, version }.
 */
async function checkForUpdates(beta, manual, auto) {
  const updater = getUpdater();
  autoMode = auto;
  if (!auto) {
    removeMarker(); // automatic mode unchecked: no install at startup anymore
    readyVersion = null;
  }
  if (manual) promptedVersion = null;
  updater.allowPrerelease = beta;
  let result;
  try {
    result = await updater.checkForUpdates();
  } catch (error) {
    throw new Error(friendlyUpdateError(error));
  }
  return { updateAvailable: Boolean(result?.isUpdateAvailable), version: result?.updateInfo?.version || null };
}

/** Header button: same "Mise à jour en cours" screen as at startup, then silent install and restart. */
function installNow() {
  if (!readyVersion) return false;
  showSplash(readyVersion);
  getMainWindow()?.hide();
  setTimeout(() => autoUpdater.quitAndInstall(true, true), SPLASH_BEFORE_INSTALL_MS);
  return true;
}

function showSplash(version) {
  splash = new BrowserWindow({
    width: 420,
    height: 240,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    center: true,
    backgroundColor: '#14161b',
    title: 'Mise à jour en cours',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const safeVersion = String(version).replace(/[^0-9A-Za-z.-]/g, '');
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
  body { margin: 0; height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
         background: #14161b; color: #e9ebf0; font-family: "Segoe UI", sans-serif; border: 1px solid #ffb547; box-sizing: border-box; }
  h1 { margin: 0; font-size: 18px; color: #ffb547; }
  p { margin: 0; font-size: 13px; color: #9097a6; }
  .keys { display: grid; grid-template-columns: repeat(2, 16px); gap: 5px; }
  .keys i { width: 16px; height: 16px; border-radius: 4px; background: #2f3440; animation: blink 1.6s infinite; }
  .keys i:nth-child(2) { animation-delay: 0.4s; } .keys i:nth-child(4) { animation-delay: 0.8s; } .keys i:nth-child(3) { animation-delay: 1.2s; }
  @keyframes blink { 0%, 60%, 100% { background: #2f3440; } 20% { background: #ffb547; } }
  .bar { width: 260px; height: 4px; border-radius: 2px; background: #2f3440; overflow: hidden; }
  .bar::after { content: ''; display: block; width: 40%; height: 100%; background: #ffb547; animation: slide 1.2s ease-in-out infinite; }
  @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(250%); } }
</style></head><body>
  <div class="keys" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
  <h1>Mise à jour en cours</h1>
  <p>Installation de la version ${safeVersion}…</p>
  <div class="bar"></div>
  <p>L'application redémarre toute seule.</p>
</body></html>`;
  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function closeStartupSplash() {
  if (splash && !splash.isDestroyed()) splash.close();
  splash = null;
}

/**
 * At startup, before the main window: installs the update downloaded in automatic mode and not installed
 * from the button. Returns true if the install started (the app is about to close). Otherwise the screen
 * stays up: the caller closes it with closeStartupSplash() once its window is open.
 */
async function installPendingUpdateAtStartup() {
  const marker = readMarker();
  const action = startupAction(marker, app.getVersion(), app.isPackaged);
  if (action === 'clear') removeMarker();
  if (action !== 'install') return false;

  showSplash(marker.version);
  const updater = getUpdater();
  updater.allowPrerelease = marker.beta === true;
  startupInstalling = true;
  const downloaded = await new Promise((resolve) => {
    let timer = setTimeout(() => done(false), CHECK_TIMEOUT_MS);
    const onAvailable = () => { clearTimeout(timer); timer = null; }; // download in progress: wait for it
    const onDownloadedOnce = () => done(true);
    const onFail = () => done(false);
    function done(ok) {
      clearTimeout(timer);
      updater.off('update-available', onAvailable);
      updater.off('update-downloaded', onDownloadedOnce);
      updater.off('update-not-available', onFail);
      updater.off('error', onFail);
      resolve(ok);
    }
    updater.on('update-available', onAvailable);
    updater.on('update-downloaded', onDownloadedOnce);
    updater.on('update-not-available', onFail);
    updater.on('error', onFail);
    updater.checkForUpdates().catch(onFail);
  });
  startupInstalling = false;

  if (downloaded) {
    updater.quitAndInstall(true, true);
    return true;
  }
  removeMarker(); // GitHub unreachable or version withdrawn: the app opens normally
  return false;
}

function setup({ mainWindowGetter }) {
  getMainWindow = mainWindowGetter;
}

module.exports = {
  setup,
  checkForUpdates,
  installNow,
  installPendingUpdateAtStartup,
  closeStartupSplash,
  startupAction,
  friendlyUpdateError,
  getReadyVersion: () => readyVersion,
};
