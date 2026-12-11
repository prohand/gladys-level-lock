import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { GARAGE, createFakeLevel, lockDevice, startService } from './fake-level.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function assertDeclaredOutputs(key, outputs) {
  const declared = keysOf(declarationOf('scene_actions', key).outputs);
  assert.deepEqual(Object.keys(outputs).sort(), [...declared].sort(), `${key}: declared outputs`);
}

test('scene events only carry keys their trigger declares, as primitives', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys);
  level.devices[0] = lockDevice({
    BoltState: 0,
    LastBoltOperationV2: { bolt_operation_source: 14, bolt_state: 0 },
  });
  await service.refresh();
  level.devices[0] = lockDevice({
    BoltState: 2,
    AdvertisingDataV2: { battery_level: 1 },
    bridge: { reachable: false },
  });
  await service.refresh();
  assert.equal(gladys.fake.sceneEvents.length, 4);
  for (const { key, data } of gladys.fake.sceneEvents) {
    const trigger = declarationOf('scene_triggers', key);
    // The core keeps the `fields` keys (filters) and the `variables` keys:
    // any other key would be silently dropped.
    const declared = [...keysOf(trigger.fields), ...keysOf(trigger.variables)];
    for (const [name, value] of Object.entries(data)) {
      assert.ok(declared.includes(name), `${key}: data.${name} is not declared`);
      assert.ok(value === null || typeof value !== 'object', `${key}: data.${name} primitive`);
    }
    // A `"source": "devices"` filter stores a device external_id.
    assert.equal(data.device, gladys.externalIds('lock', lockDevice().DeviceUUID).device);
    for (const field of trigger.fields.filter((f) => f.options)) {
      assert.ok(
        field.options.some((option) => option.value === data[field.key]),
        `${key}: data.${field.key} "${data[field.key]}" must be one of the filter options`,
      );
    }
  }
});

test('operate_lock locks the chosen lock and returns the declared outputs', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel({ devices: [lockDevice({ BoltState: 0 })] });
  const service = await startService(level, gladys);
  const device = gladys.externalIds('lock', lockDevice().DeviceUUID).device;
  const outputs = await SCENE_ACTIONS.operate_lock(service, {
    fields: { device, operation: 'lock' },
  });
  assert.deepEqual(outputs, { success: true, locked: true, result: 'success' });
  assertDeclaredOutputs('operate_lock', outputs);
  assert.deepEqual(level.commands[0].payload, [1, 11]);
});

test('operate_lock reports a refusal or an unknown outcome through its outputs', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys);
  const device = gladys.externalIds('lock', lockDevice().DeviceUUID).device;
  level.nextLockAnswer = { boltState: 1, result: 2 };
  assert.deepEqual(
    await SCENE_ACTIONS.operate_lock(service, { fields: { device, operation: 'unlock' } }),
    { success: false, locked: true, result: 'stall' },
  );
  level.nextTransportState = 'timeout';
  assert.deepEqual(
    await SCENE_ACTIONS.operate_lock(service, { fields: { device, operation: 'unlock' } }),
    { success: false, locked: true, result: 'unknown' },
  );
  await assert.rejects(
    SCENE_ACTIONS.operate_lock(service, { fields: { device: 'other', operation: 'lock' } }),
    /Unknown Level lock/,
  );
});

test('check_locks names the locks that are not locked', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel({
    devices: [lockDevice(), lockDevice({ DeviceUUID: GARAGE, name: 'Garage', BoltState: 0 })],
  });
  const service = await startService(level, gladys);
  const outputs = await SCENE_ACTIONS.check_locks(service, { fields: {} });
  assert.deepEqual(outputs, { all_locked: false, not_locked_count: 1, not_locked_names: 'Garage' });
  assertDeclaredOutputs('check_locks', outputs);
  level.devices[1] = lockDevice({ DeviceUUID: GARAGE, name: 'Garage', BoltState: 1 });
  assert.equal((await SCENE_ACTIONS.check_locks(service, { fields: {} })).all_locked, true);
  level.down = true;
  await assert.rejects(SCENE_ACTIONS.check_locks(service, { fields: {} }), /could not be read/);
});
