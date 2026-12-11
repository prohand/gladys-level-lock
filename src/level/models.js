// -----------------------------------------------------------------------------
// Level account inventory -> plain lock objects.
//
// `GET /v2/account/get` returns the whole account: its homes (`Location`,
// capital L), their locks (`devices`, lower case) with the cached bolt state,
// the Bluetooth advertisement relayed by the bridge (battery, door), the last
// operation and the Level Connect bridge. Field names are case-sensitive and
// inconsistent: they are copied as the app serializes them.
// -----------------------------------------------------------------------------

export const BOLT_STATE = {
  UNLOCKED: 0, // RETRACTED
  LOCKED: 1, // EXTENDED
  JAMMED: 2, // PARTIAL: neither locked nor unlocked, not secure
  UNKNOWN: 3,
};

export const BATTERY_LEVEL = { UNKNOWN: 0, LOW: 1, MEDIUM: 2, GOOD: 3 };

export const DOOR_STATE = { UNKNOWN: -1, NOT_SUPPORTED: 0, OPEN: 1, CLOSED: 2, NOT_CALIBRATED: 3 };

export const OPERATION_RESULT = {
  SUCCESS: 0,
  TIMEOUT: 1,
  STALL: 2,
  INTERNAL_ERROR: 3,
  ALREADY_THERE: 4,
  BATTERY_VOLTAGE_DROOPED: 5,
  INVALID_INSTALL: 6,
  BATTERY_CRITICALLY_LOW: 7,
  DOOR_OPEN: 8,
  UNKNOWN: 9,
};

// Stable keys of the operation results, used in the scene action outputs.
export const OPERATION_RESULT_KEYS = {
  0: 'success',
  1: 'timeout',
  2: 'stall',
  3: 'internal_error',
  4: 'already_there',
  5: 'battery_voltage_drooped',
  6: 'invalid_install',
  7: 'battery_critically_low',
  8: 'door_open',
  9: 'unknown',
};

// How a lock was operated. The 16 firmware sources are grouped into the
// options a scene author filters on: the keys are stored in the scenes, so
// they never change.
const SOURCE_GROUPS = {
  0: 'unknown',
  1: 'manual', // thumb turn or key
  2: 'app', // Bluetooth, from the Level app
  3: 'smart_home', // HomeKit
  4: 'unknown', // factory console
  5: 'auto_lock',
  6: 'smart_home', // Matter
  7: 'app', // approach to unlock
  8: 'nfc',
  9: 'smart_home', // Zigbee
  10: 'touch',
  11: 'remote', // through the cloud and the Level Connect
  12: 'smart_home', // Ring
  13: 'smart_home', // Alexa
  14: 'keypad',
  15: 'smart_home', // Google
};

export const SOURCE_KEYS = [
  'manual',
  'keypad',
  'touch',
  'auto_lock',
  'app',
  'remote',
  'nfc',
  'smart_home',
  'unknown',
];

export function sourceKey(code) {
  return SOURCE_GROUPS[code] ?? 'unknown';
}

// Enums arrive as numbers, sometimes as numeric strings.
function toInt(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || value === '') {
    return null;
  }
  const number = Number(value);
  return Number.isInteger(number) ? number : null;
}

function toTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Milliseconds or seconds, whichever the server sent.
    return value > 1e11 ? value : value * 1000;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/**
 * @typedef {object} LevelLock
 * @property {string} uuid          DeviceUUID: the command target, and the platform id
 * @property {string} name
 * @property {string|null} location
 * @property {number|null} boltState     see BOLT_STATE
 * @property {boolean} hasBridge         paired with a Level Connect (commands possible)
 * @property {boolean|null} bridgeReachable
 * @property {number|null} batteryLevel  see BATTERY_LEVEL
 * @property {number|null} doorState     see DOOR_STATE
 * @property {boolean} hasDoorSense
 * @property {number|null} lastSource    firmware source code of the last operation
 * @property {number|null} lastTime      ms since epoch
 * @property {string|null} firmware
 * @property {string|null} serial
 */

/** All the locks of the account, keyed by DeviceUUID. */
export function parseLocks(account) {
  const locks = new Map();
  for (const location of account?.Location ?? []) {
    for (const device of location?.devices ?? []) {
      const uuid = device?.DeviceUUID;
      if (!uuid) {
        continue;
      }
      const bridge = device.bridge && typeof device.bridge === 'object' ? device.bridge : null;
      const adv = device.AdvertisingDataV2 ?? {};
      const last = device.LastBoltOperationV2 ?? {};
      const doorState = toInt(device.door_sense_state) ?? toInt(adv.door_sense_state);
      const firmware = device.CurrentFirmwareInfo?.version ?? adv.firmware_version ?? null;
      locks.set(String(uuid), {
        uuid: String(uuid),
        name: String(device.name || device.DeviceName || 'Level Lock'),
        location: location.LocationName ?? null,
        boltState: toInt(device.BoltState) ?? toInt(last.bolt_state),
        hasBridge: bridge !== null,
        bridgeReachable: typeof bridge?.reachable === 'boolean' ? bridge.reachable : null,
        batteryLevel: toInt(adv.battery_level),
        doorState,
        hasDoorSense:
          device.door_sense_on === true ||
          [DOOR_STATE.OPEN, DOOR_STATE.CLOSED, DOOR_STATE.NOT_CALIBRATED].includes(doorState),
        lastSource: toInt(last.bolt_operation_source),
        lastTime: toTimestamp(last.timestamp),
        firmware: firmware === null ? null : String(firmware),
        serial: device.SerialNumber ? String(device.SerialNumber) : null,
      });
    }
  }
  return locks;
}
