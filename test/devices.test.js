import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_TRANSPORTS,
} from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { buildLockDevice, lockStates, lockTransport } from '../src/devices/lock.js';
import { parseLocks } from '../src/level/models.js';
import { FRONT_DOOR, GARAGE, lockDevice } from './fake-level.js';

const gladys = createFakeGladys();
const inventory = (...devices) => [
  ...parseLocks({ Location: [{ LocationName: 'Home', devices }] }).values(),
];
const garage = () =>
  lockDevice({
    DeviceUUID: GARAGE,
    name: 'Garage',
    BoltState: 0,
    bridge: undefined,
    door_sense_on: false,
    door_sense_state: 0,
    AdvertisingDataV2: { battery_level: 1 },
  });

test('Gladys accepts the discovery payload', async () => {
  // The SDK fake checks the payload like the host API: external_id prefix,
  // known category/type, the NOT NULL columns of every feature...
  const fresh = createFakeGladys();
  await fresh.publishDiscoveredDevices(
    buildDiscoveredDevices(fresh, inventory(lockDevice(), garage())),
  );
  assert.equal(fresh.fake.discoveredDevices.length, 2);
});

test('every feature carries the columns Gladys needs to create it', () => {
  // Gladys stores them NOT NULL: a missing one fails only when the user
  // clicks "Add" (HTTP 422 "t_device_feature.min cannot be null").
  for (const device of buildDiscoveredDevices(gladys, inventory(lockDevice(), garage()))) {
    for (const feature of device.features) {
      const where = `${device.name} / ${feature.name ?? feature.external_id}`;
      assert.ok(typeof feature.name === 'string' && feature.name.length > 0, `${where}: name`);
      assert.ok(Number.isFinite(feature.min), `${where}: min must be a finite number`);
      assert.ok(Number.isFinite(feature.max), `${where}: max must be a finite number`);
      assert.ok(feature.min <= feature.max, `${where}: min must not exceed max`);
      assert.equal(typeof feature.read_only, 'boolean', `${where}: read_only`);
      assert.equal(typeof feature.has_feedback, 'boolean', `${where}: has_feedback`);
    }
  }
});

test('the external ids come from the Level DeviceUUID, never from the name', () => {
  const [device] = buildDiscoveredDevices(gladys, inventory(lockDevice()));
  const renamed = buildDiscoveredDevices(gladys, inventory(lockDevice({ name: 'Back door' })))[0];
  assert.equal(device.external_id, gladys.externalIds('lock', FRONT_DOOR).device);
  assert.equal(renamed.external_id, device.external_id);
  assert.equal(device.should_poll, false, 'the service refreshes every lock with one request');
});

test('a lock with a Level Connect is controllable, with door and battery', () => {
  const device = buildLockDevice(gladys, inventory(lockDevice())[0]);
  const byCategory = Object.fromEntries(device.features.map((f) => [f.category, f]));
  const lock = byCategory[DEVICE_FEATURE_CATEGORIES.LOCK];
  assert.equal(lock.type, DEVICE_FEATURE_TYPES.LOCK.BINARY);
  assert.equal(lock.read_only, false);
  assert.equal(lock.has_feedback, true);
  assert.equal(
    byCategory[DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR].type,
    DEVICE_FEATURE_TYPES.SENSOR.BINARY,
  );
  assert.ok(byCategory[DEVICE_FEATURE_CATEGORIES.BATTERY_LOW]);
  assert.deepEqual(device.params, [
    { name: 'serial_number', value: 'LVL-0001' },
    { name: 'firmware', value: '2.1.0.4' },
  ]);
});

test('a lock without bridge nor door sense is read only, without door', () => {
  const device = buildLockDevice(gladys, inventory(garage())[0]);
  const categories = device.features.map((f) => f.category);
  assert.ok(!categories.includes(DEVICE_FEATURE_CATEGORIES.OPENING_SENSOR));
  const lock = device.features.find((f) => f.category === DEVICE_FEATURE_CATEGORIES.LOCK);
  assert.equal(lock.read_only, true);
});

test('states: 1 locked, door 1 closed, battery-low 1 when low', () => {
  const ids = gladys.externalIds('lock', FRONT_DOOR);
  assert.deepEqual(lockStates(gladys, inventory(lockDevice())[0]), [
    { device_feature_external_id: ids.feature('lock'), state: 1 },
    { device_feature_external_id: ids.feature('door'), state: 1 },
    { device_feature_external_id: ids.feature('battery-low'), state: 0 },
  ]);
  const open = inventory(
    lockDevice({ BoltState: 0, door_sense_state: 1, AdvertisingDataV2: { battery_level: 1 } }),
  )[0];
  assert.deepEqual(
    lockStates(gladys, open).map((s) => s.state),
    [0, 0, 1],
  );
});

test('unknown values are not published', () => {
  const unknown = inventory(
    lockDevice({ BoltState: 3, door_sense_state: 3, AdvertisingDataV2: { battery_level: 0 } }),
  )[0];
  assert.deepEqual(lockStates(gladys, unknown), []);
  const jammed = inventory(lockDevice({ BoltState: 2, AdvertisingDataV2: {} }))[0];
  assert.equal(lockStates(gladys, jammed).length, 1, 'only the door');
});

test('the transport badge follows the Level Connect', () => {
  const [front, noBridge] = inventory(lockDevice(), garage());
  assert.equal(lockTransport(gladys, front).transport, DEVICE_TRANSPORTS.CLOUD);
  assert.equal(lockTransport(gladys, front).degraded, undefined);
  const degraded = lockTransport(gladys, noBridge);
  assert.equal(degraded.transport, DEVICE_TRANSPORTS.CLOUD);
  assert.equal(degraded.degraded, true);
  for (const text of Object.values(degraded.message)) {
    assert.ok(text.length <= 200, 'tooltip messages are capped at 200 characters');
  }
  const offline = inventory(lockDevice({ bridge: { reachable: false } }))[0];
  assert.equal(lockTransport(gladys, offline).transport, DEVICE_TRANSPORTS.UNREACHABLE);
});
