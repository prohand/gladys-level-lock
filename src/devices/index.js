// -----------------------------------------------------------------------------
// Device registry.
//
// The devices are not fixed: they are the locks of the Level account, read by
// the service (src/service.js). The only device type is the lock
// (src/devices/lock.js); this module turns the lock inventory into the
// discovery payload sent to Gladys.
// -----------------------------------------------------------------------------

import { buildLockDevice } from './lock.js';

/**
 * Discovery payload for Gladys: one device per lock of the account.
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
 * @param {import('../level/models.js').LevelLock[]} locks
 */
export function buildDiscoveredDevices(gladys, locks) {
  return locks.map((lock) => buildLockDevice(gladys, lock));
}
