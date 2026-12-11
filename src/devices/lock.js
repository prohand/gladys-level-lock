// -----------------------------------------------------------------------------
// Device type: LEVEL LOCK
//
// One Gladys device per lock of the Level account, keyed by its DeviceUUID
// (the id Level gives the lock: external ids are forever). Features:
//   - lock          the bolt: 1 locked, 0 unlocked. Controllable only when the
//                   lock is paired with a Level Connect (Wi-Fi bridge): the
//                   cloud relays the signed command through it;
//   - door          open/closed, for the locks with door sense
//                   (Gladys opening sensor: 1 closed, 0 open);
//   - battery-low   1 when the lock reports a low battery (Level only gives a
//                   coarse low / medium / good level, not a percentage).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_TRANSPORTS,
} from '@gladysassistant/integration-sdk';
import { BATTERY_LEVEL, BOLT_STATE, DOOR_STATE } from '../level/models.js';

export const DEVICE_TYPE = 'lock';

export const FEATURE = {
  LOCK: 'lock',
  DOOR: 'door',
  BATTERY_LOW: 'battery-low',
};

export function lockIds(gladys, lock) {
  return gladys.externalIds(DEVICE_TYPE, lock.uuid);
}

/** Discovery payload of one lock. */
export function buildLockDevice(gladys, lock) {
  const ids = lockIds(gladys, lock);
  const features = [
    {
      name: 'Lock',
      external_id: ids.feature(FEATURE.LOCK),
      category: DEVICE_FEATURE_CATEGORIES.LOCK,
      type: DEVICE_FEATURE_TYPES.LOCK.BINARY,
      min: 0,
      max: 1,
      // Without a Level Connect the cloud cannot reach the lock.
      read_only: !lock.hasBridge,
      has_feedback: true,
      keep_history: true,
    },
  ];
  if (lock.hasDoorSense) {
    features.push({
      name: 'Door',
      external_id: ids.feature(FEATURE.DOOR),
      category: DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR,
      type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
      min: 0,
      max: 1,
      read_only: true,
      has_feedback: false,
      keep_history: true,
    });
  }
  features.push({
    name: 'Low battery',
    external_id: ids.feature(FEATURE.BATTERY_LOW),
    category: DEVICE_FEATURE_CATEGORIES.BATTERY_LOW,
    type: DEVICE_FEATURE_TYPES.BATTERY_LOW.BINARY,
    min: 0,
    max: 1,
    read_only: true,
    has_feedback: false,
    keep_history: true,
  });
  return {
    name: lock.name,
    external_id: ids.device,
    // The service reads the whole account at once with its own timer (one
    // request for every lock): Gladys does not poll the devices one by one.
    should_poll: false,
    params: [
      ...(lock.serial ? [{ name: 'serial_number', value: lock.serial }] : []),
      ...(lock.firmware ? [{ name: 'firmware', value: lock.firmware }] : []),
    ],
    features,
  };
}

/**
 * States of one lock, in the publishStates format. A value Level does not know
 * (unknown bolt, battery or door) is not published: Gladys keeps the last
 * known one rather than a false reading.
 */
export function lockStates(gladys, lock) {
  const ids = lockIds(gladys, lock);
  const states = [];
  if (lock.boltState === BOLT_STATE.LOCKED || lock.boltState === BOLT_STATE.UNLOCKED) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.LOCK),
      state: lock.boltState === BOLT_STATE.LOCKED ? 1 : 0,
    });
  }
  if (lock.hasDoorSense && [DOOR_STATE.OPEN, DOOR_STATE.CLOSED].includes(lock.doorState)) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.DOOR),
      state: lock.doorState === DOOR_STATE.CLOSED ? 1 : 0,
    });
  }
  if (lock.batteryLevel !== null && lock.batteryLevel !== BATTERY_LEVEL.UNKNOWN) {
    states.push({
      device_feature_external_id: ids.feature(FEATURE.BATTERY_LOW),
      state: lock.batteryLevel === BATTERY_LEVEL.LOW ? 1 : 0,
    });
  }
  return states;
}

/** Transport badge: the lock is reached through the cloud and its bridge. */
export function lockTransport(gladys, lock) {
  const entry = { external_id: lockIds(gladys, lock).device };
  if (!lock.hasBridge) {
    return {
      ...entry,
      transport: DEVICE_TRANSPORTS.CLOUD,
      degraded: true,
      message: {
        en: 'No Level Connect: state only, the lock cannot be operated from Gladys.',
        fr: 'Pas de Level Connect : état seul, la serrure ne peut pas être commandée.',
        de: 'Kein Level Connect: nur Status, das Schloss ist nicht steuerbar.',
        es: 'Sin Level Connect: solo estado, la cerradura no se puede accionar.',
      },
    };
  }
  if (lock.bridgeReachable === false) {
    return { ...entry, transport: DEVICE_TRANSPORTS.UNREACHABLE };
  }
  return { ...entry, transport: DEVICE_TRANSPORTS.CLOUD };
}
