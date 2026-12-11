import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { LOCKS_WIDGET, WIDGETS, WIDGET_ACTIONS, refreshWidgets } from '../src/widgets.js';
import { GARAGE, createFakeLevel, lockDevice, startService } from './fake-level.js';

const widget = WIDGETS[LOCKS_WIDGET];
const getContent = (service) =>
  widget.get(service, { settings: {}, language: 'en', units: 'metric' });

const twoLocks = () => [
  lockDevice({ door_sense_state: 1 }),
  lockDevice({
    DeviceUUID: GARAGE,
    name: 'Garage door with a very long name that goes on and on',
    BoltState: 0,
    AdvertisingDataV2: { battery_level: 1 },
  }),
];

test('the locks_overview content is rendered exactly as sent', async () => {
  const service = await startService(createFakeLevel({ devices: twoLocks() }), createFakeGladys());
  const content = await getContent(service);
  // [] = nothing the core would drop, truncate or trim to the content budget.
  assert.deepEqual(validateWidgetContent(content), []);
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.deepEqual(
    tiles.map((tile) => tile.value),
    ['1/2', 1, 1],
  );
  const status = content.components.find((c) => c.type === 'status');
  assert.equal(status.items.length, 2);
  assert.equal(status.items[0].value.en, 'Locked · door open');
  assert.equal(status.items[1].value.en, 'Unlocked · door closed · low battery');
  assert.equal(status.items[1].value.fr, 'Déverrouillée · porte fermée · pile fai…', 'fits 40');
  const caption = content.components.find((c) => c.type === 'text');
  assert.match(caption.text.en, /keypad/);
});

test('every language of the content fits the vocabulary', async () => {
  const service = await startService(createFakeLevel({ devices: twoLocks() }), createFakeGladys());
  for (const language of ['en', 'fr', 'de', 'es']) {
    const content = await widget.get(service, { settings: {}, language, units: 'metric' });
    assert.deepEqual(validateWidgetContent(content), [], language);
    for (const item of content.components.find((c) => c.type === 'status').items) {
      assert.ok(item.label.length <= 40);
      for (const text of Object.values(item.value)) {
        assert.ok(text.length <= 40, `${language}: "${text}"`);
      }
    }
  }
});

test('not configured, or no lock: a valid empty state that says why', async () => {
  const empty = await startService(createFakeLevel(), createFakeGladys(), { email: '' });
  const content = await getContent(empty);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.match(content.components[0].text.en, /email and password/);
  const noLock = await startService(createFakeLevel({ devices: [] }), createFakeGladys());
  assert.match((await getContent(noLock)).components[0].text.en, /No lock/);
});

test('"Lock all" asks first, then locks every unlocked lock', async () => {
  const level = createFakeLevel({ devices: twoLocks() });
  const service = await startService(level, createFakeGladys());
  const button = (await getContent(service)).components.find(
    (c) => c.action?.key === WIDGET_ACTIONS.LOCK_ALL,
  );
  assert.equal(button.action.confirm, true);
  const toast = await widget.action(service, { actionKey: WIDGET_ACTIONS.LOCK_ALL, params: {} });
  assert.equal(toast.en, '1 lock(s) locked.');
  assert.equal(level.commands.length, 1, 'the locked one is left alone');
  const again = await widget.action(service, { actionKey: WIDGET_ACTIONS.LOCK_ALL, params: {} });
  assert.match(again.en, /already locked/);
});

test('"Lock all" says when a lock did not confirm', async () => {
  const level = createFakeLevel({ devices: twoLocks() });
  const service = await startService(level, createFakeGladys());
  level.nextTransportState = 'timeout';
  const toast = await widget.action(service, { actionKey: WIDGET_ACTIONS.LOCK_ALL, params: {} });
  assert.match(toast.en, /did not confirm/);
  for (const text of Object.values(toast)) {
    assert.ok(text.length <= 200, 'toasts are capped at 200 characters');
  }
});

test('refresh answers a short toast; an unknown action fails', async () => {
  const service = await startService(createFakeLevel(), createFakeGladys());
  const toast = await widget.action(service, { actionKey: WIDGET_ACTIONS.REFRESH, params: {} });
  assert.match(toast.en, /Connected/);
  await assert.rejects(
    widget.action(service, { actionKey: 'unknown', params: {} }),
    /Unknown widget action/,
  );
});

test('refreshWidgets nudges every widget', () => {
  const fresh = createFakeGladys();
  refreshWidgets(fresh);
  assert.deepEqual(fresh.fake.widgetRefreshes, Object.keys(WIDGETS));
});
