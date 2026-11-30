'use strict';

const { OBSWebSocket } = require('obs-websocket-js');

const CONNECT_HELP = "OBS injoignable : vérifie qu'OBS est ouvert et que le serveur WebSocket est activé (Outils → Paramètres du serveur WebSocket).";
const RECONNECT_MS = 10000; // OBS closed or started after the app: try again this often, silently

/**
 * OBS client: keepConnected() connects at startup and again whenever OBS comes back;
 * an action also connects on demand if needed.
 * @param {() => {url: string, password: string}} getSettings
 */
function createObs(getSettings) {
  const obs = new OBSWebSocket();
  let connected = false;
  let connecting = null;
  obs.on('ConnectionClosed', () => { connected = false; });

  async function ensureConnected() {
    if (connected) return;
    if (!connecting) {
      const { url, password } = getSettings();
      connecting = obs.connect(url, password || undefined)
        .then(() => { connected = true; })
        .catch((error) => {
          // 4009 = authentication failed (obs-websocket close code)
          throw new Error(error.code === 4009 ? 'Mot de passe OBS incorrect.' : CONNECT_HELP);
        })
        .finally(() => { connecting = null; });
    }
    await connecting;
  }

  async function call(request, data) {
    await ensureConnected();
    return obs.call(request, data);
  }

  return {
    call,
    isConnected: () => connected,
    /** Connects now, then retries every 10 s while disconnected. Failures stay silent (OBS may simply be closed). */
    keepConnected() {
      const attempt = () => ensureConnected().catch(() => {});
      attempt();
      const timer = setInterval(() => { if (!connected) attempt(); }, RECONNECT_MS);
      return () => clearInterval(timer);
    },
    /** Drops the connection so the next call uses new settings. */
    async reset() {
      if (connected) await obs.disconnect();
      connected = false;
    },
    async lists() {
      const [{ scenes }, { inputs }] = await Promise.all([call('GetSceneList'), call('GetInputList')]);
      return { scenes: scenes.map((scene) => scene.sceneName).reverse(), inputs: inputs.map((input) => input.inputName) };
    },
  };
}

module.exports = { createObs };
