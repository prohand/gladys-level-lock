import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { STATUS } from '../src/status.js';
import { BOLT_STATE } from '../src/level/models.js';
import { SCENE_TRIGGERS } from '../src/triggers.js';
import {
  FRONT_DOOR,
  GARAGE,
  createFakeLevel,
  lockDevice,
  memorySessionStore,
  startService,
} from './fake-level.js';

const lockFeature = (gladys, uuid = FRONT_DOOR) => gladys.externalIds('lock', uuid).feature('lock');

test('start publishes the locks, their states and transports, then says connected', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys);
  assert.equal(service.status, STATUS.CONNECTED);
  assert.equal(gladys.fake.discoveredDevices.length, 1);
  assert.equal(gladys.fake.discoveredDevices[0].name, 'Front Door');
  assert.equal(gladys.fake.lastState(lockFeature(gladys)), 1);
  assert.equal(gladys.fake.transports.at(-1).transport, 'cloud');
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(gladys.fake.sceneEvents.length, 0, 'the first read only sets the reference');
});

test('without credentials the service waits for them', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys, { email: '', password: '' });
  assert.equal(service.status, STATUS.NOT_CONFIGURED);
  assert.equal(level.requests.length, 0);
  assert.equal(gladys.fake.connectionStatus.connected, false);
});

test('the session token is saved, and reused at the next start', async () => {
  const store = memorySessionStore();
  const level = createFakeLevel();
  await startService(level, createFakeGladys(), {}, store);
  assert.equal(store.saved['me@example.com'], 'token-1');
  level.requests.length = 0;
  await startService(level, createFakeGladys(), {}, store);
  assert.ok(!level.requests.some((r) => r.path === '/v2/login'), 'no new login');
});

test('the real session store keeps the token in a file, per account', async (t) => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createSessionStore } = await import('../src/session.js');
  const dir = await mkdtemp(join(tmpdir(), 'level-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createSessionStore(join(dir, 'sub', 'session.json'));
  assert.equal(await store.load('a'), null);
  await store.save('a', 'tok');
  assert.equal(await store.load('a'), 'tok');
  assert.equal(await store.load('b'), null, 'another account does not reuse it');
  await store.clear();
  assert.equal(await store.load('a'), null);
});

test('wrong credentials: error status, saved session cleared', async () => {
  const gladys = createFakeGladys();
  const store = memorySessionStore({ 'me@example.com': 'old' });
  const service = await startService(createFakeLevel(), gladys, { password: 'nope' }, store);
  assert.equal(service.status, STATUS.ERROR);
  assert.match(gladys.fake.connectionStatus.message.en, /refused/);
  assert.deepEqual(store.saved, {});
});

test('two-factor authentication: send the code, confirm it, connected', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel({ twoFactor: true });
  const service = await startService(level, gladys);
  assert.equal(service.status, STATUS.TWO_FACTOR);
  assert.match(gladys.fake.connectionStatus.message.en, /Two-factor/);

  assert.match((await service.sendTwoFactorCode('phone')).en, /Code sent/);
  assert.deepEqual(level.otpMethods, ['phone']);
  await assert.rejects(service.confirmTwoFactorCode('000000'), /400/);
  const message = await service.confirmTwoFactorCode('123456');
  service.stop();
  assert.match(message.en, /Connected: 1 lock/);
  assert.equal(service.status, STATUS.CONNECTED);
  assert.equal(gladys.fake.discoveredDevices.length, 1);
  assert.match((await service.confirmTwoFactorCode('123456')).en, /No verification code/);
});

test('an unreachable cloud marks the locks unreachable, then recovers', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys);
  level.down = true;
  assert.equal(await service.refresh(), false);
  assert.equal(service.status, STATUS.ERROR);
  assert.equal(gladys.fake.transports.at(-1).transport, 'unreachable');
  assert.match(gladys.fake.connectionStatus.message.en, /unreachable/);
  level.down = false;
  assert.equal(await service.refresh(), true);
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.equal(gladys.fake.transports.at(-1).transport, 'cloud');
});

test('a lock operated outside Gladys fires lock_operated with how', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys);
  level.devices[0] = lockDevice({
    BoltState: 0,
    LastBoltOperationV2: {
      timestamp: '2026-12-11T09:00:00Z',
      bolt_operation_source: 1,
      bolt_state: 0,
    },
  });
  await service.refresh();
  assert.deepEqual(gladys.fake.sceneEvents, [
    {
      key: SCENE_TRIGGERS.LOCK_OPERATED,
      data: {
        device: gladys.externalIds('lock', FRONT_DOOR).device,
        lock_name: 'Front Door',
        operation: 'unlocked',
        source: 'manual',
      },
    },
  ]);
  assert.equal(gladys.fake.lastState(lockFeature(gladys)), 0);
  await service.refresh();
  assert.equal(gladys.fake.sceneEvents.length, 1, 'one event per transition');
});

test('jammed bolt, low battery and offline bridge fire their alerts once', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys);
  level.devices[0] = lockDevice({
    BoltState: 2,
    AdvertisingDataV2: { battery_level: 1 },
    bridge: { reachable: false },
  });
  await service.refresh();
  await service.refresh();
  assert.deepEqual(
    gladys.fake.sceneEvents.map((e) => e.key),
    [SCENE_TRIGGERS.LOCK_JAMMED, SCENE_TRIGGERS.BATTERY_LOW, SCENE_TRIGGERS.BRIDGE_OFFLINE],
  );
});

test('a new lock re-publishes the devices; an unchanged inventory does not', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys);
  const published = () => gladys.fake.requests.filter((r) => r.path.includes('discover')).length;
  const before = published();
  await service.refresh();
  assert.equal(published(), before);
  level.devices.push(lockDevice({ DeviceUUID: GARAGE, name: 'Garage' }));
  await service.refresh();
  assert.equal(published(), before + 1);
  assert.equal(gladys.fake.discoveredDevices.length, 2);
  assert.equal(gladys.fake.sceneEvents.length, 0, 'a new lock is not an operation');
});

test('operate locks through the bridge and fires no event for its own command', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel({ devices: [lockDevice({ BoltState: 0 })] });
  const service = await startService(level, gladys);
  const outcome = await service.operate(FRONT_DOOR, true);
  assert.deepEqual(outcome, { success: true, locked: true, result: 'success' });
  assert.equal(gladys.fake.lastState(lockFeature(gladys)), 1);
  // The cloud cache still says unlocked: the lock's own answer wins.
  await service.refresh();
  assert.equal(service.locks.get(FRONT_DOOR).boltState, BOLT_STATE.LOCKED);
  level.devices[0] = lockDevice({ BoltState: 1 });
  await service.refresh();
  assert.equal(gladys.fake.sceneEvents.length, 0, 'a scene must never loop on itself');
});

test('a refused command says why; an unknown outcome throws', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel({ devices: [lockDevice({ BoltState: 0 })] });
  const service = await startService(level, gladys);
  level.nextLockAnswer = { boltState: 0, result: 8 };
  assert.deepEqual(await service.operate(FRONT_DOOR, true), {
    success: false,
    locked: false,
    result: 'door_open',
  });
  level.nextTransportState = 'error';
  await assert.rejects(service.operate(FRONT_DOOR, true), /transport state: error/);
  await assert.rejects(service.operate('nope', true), /Unknown Level lock/);
});

test('a lock without Level Connect cannot be operated', async () => {
  const gladys = createFakeGladys();
  const level = createFakeLevel({ devices: [lockDevice({ bridge: null })] });
  const service = await startService(level, gladys);
  await assert.rejects(service.operate(FRONT_DOOR, false), /no Level Connect/);
  assert.equal(level.commands.length, 0);
});

test('the refresh timer reads the cloud at the configured interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gladys = createFakeGladys();
  const level = createFakeLevel();
  const service = await startService(level, gladys, { poll_frequency: 120 });
  const reads = () => level.requests.filter((r) => r.path === '/v2/account/get').length;
  const before = reads();
  service.schedule();
  t.mock.timers.tick(119_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reads(), before);
  t.mock.timers.tick(1_000);
  for (let i = 0; i < 20; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(reads(), before + 1);
  service.stop();
});

test('test_connection lists the locks', async () => {
  const service = await startService(createFakeLevel(), createFakeGladys());
  assert.equal((await service.testConnection()).en, 'Connected: 1 lock(s) (Front Door).');
});

test('a Gladys that refuses a scheduled publication stops nothing, the next one comes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gladys = createFakeGladys();
  const service = await startService(createFakeLevel(), gladys);
  t.after(() => service.stop());
  const refused = t.mock.method(gladys, 'publishChangedStates', async () => {
    throw new Error('Gladys is restarting');
  });
  service.schedule();
  for (const calls of [1, 2]) {
    t.mock.timers.tick(service.config.poll_frequency * 1000);
    // The runner fails the test on an unhandled rejection.
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(refused.mock.callCount(), calls);
  }
});
