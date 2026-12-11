// -----------------------------------------------------------------------------
// Entry point of the Level Lock integration for Gladys.
//
// SDK wiring only: the Level logic lives in src/service.js (account, locks,
// commands) and src/level/ (cloud client, cryptography). This file:
//   1. instantiates the SDK (connection, auth, reconnection: handled for you);
//   2. registers the event handlers BEFORE connect();
//   3. connects, then starts the Level service with the user's config.
//
// The Gladys supervisor injects GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN
// and GLADYS_INTEGRATION_SELECTOR: `new GladysIntegration()` reads them.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { ACTIONS } from './src/actions.js';
import { buildDiscoveredDevices } from './src/devices/index.js';
import { FEATURE, lockIds } from './src/devices/lock.js';
import { SCENE_ACTIONS } from './src/scenes.js';
import { LevelService } from './src/service.js';
import { createSessionStore } from './src/session.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';

const gladys = new GladysIntegration();
const service = new LevelService({ gladys, sessionStore: createSessionStore() });

// --- Discovery: Gladys asks for the list of devices --------------------------
gladys.onScanRequest(async () => {
  logger.info('onScanRequest -> reading the Level account');
  await service.refresh();
  await gladys.publishDiscoveredDevices(
    buildDiscoveredDevices(gladys, [...service.locks.values()]),
  );
});

// --- Command: lock / unlock from Gladys ---------------------------------------
gladys.onSetValue(async (device, feature, value) => {
  logger.info(`onSetValue <- ${feature.external_id} = ${value}`);
  const lock = service.findLock(device.external_id);
  if (!lock || feature.external_id !== lockIds(gladys, lock).feature(FEATURE.LOCK)) {
    // Throw: the SDK sends a success:false acknowledgement to Gladys.
    throw new Error(`No command for ${feature.external_id}`);
  }
  const { success, result } = await service.operate(lock.uuid, value === 1);
  if (!success) {
    throw new Error(`The lock refused the command (${result})`);
  }
});

// --- Manifest actions: buttons of the Configuration screen -------------------
for (const [key, handler] of Object.entries(ACTIONS)) {
  gladys.onAction(key, (fields) => handler(service, fields));
}

// --- Scene actions ----------------------------------------------------------
// The triggers need no handler: the service fires them (src/triggers.js).
for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
  gladys.onSceneAction(key, (fields) => handler(service, { fields }));
}

// --- Dashboard widgets -------------------------------------------------------
for (const [key, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(key, (request) => widget.get(service, request));
  gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
    widget.action(service, { actionKey, params, settings }),
  );
}

// --- Configuration updated by the user ---------------------------------------
gladys.onConfigUpdated(async (config) => {
  logger.info('onConfigUpdated -> reconnecting to Level');
  await service.start(config);
});

// --- Connection lifecycle ----------------------------------------------------
// The SDK logs the WebSocket lifecycle itself; these handlers only run the
// integration's own (re)initialization.
gladys.on('connected', async () => {
  try {
    await service.start(await gladys.getConfig());
    // Nudges sent while the socket was down were dropped: re-sync dashboards.
    refreshWidgets(gladys);
  } catch (err) {
    logger.error('Post-connection initialization failed', err);
    await gladys
      .setConnectionStatus(false, {
        en: 'Initialization failed, check the integration logs.',
        fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
        de: 'Initialisierung fehlgeschlagen, prüfen Sie die Logs der Integration.',
        es: 'La inicialización falló, revise los registros de la integración.',
      })
      .catch(() => {});
  }
});

gladys.on('disconnected', () => {
  service.stop();
});

// --- Graceful shutdown -------------------------------------------------------
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  service.stop();
});

// --- Startup -----------------------------------------------------------------
logger.info('Starting the Level Lock integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
