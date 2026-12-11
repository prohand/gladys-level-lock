// -----------------------------------------------------------------------------
// Dashboard widgets (SDK v0.14+, Gladys 5.1+).
//
// `locks_overview`: every lock of the account at a glance — how many are
// locked, open doors, low batteries, one status row per lock, the last
// activity — with a "Lock all" button (confirmed before sending) and a
// refresh. The content is declarative (the core renders it with its theme and
// translations); every text is a multi-language object.
//
// Each entry of WIDGETS exposes `get(service, request)` and
// `action(service, request)`, registered by index.js.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { BATTERY_LEVEL, BOLT_STATE, DOOR_STATE, sourceKey } from './level/models.js';
import {
  BATTERY_LOW_LABEL,
  BOLT_LABELS,
  DOOR_LABELS,
  MESSAGES,
  SOURCE_LABELS,
  join,
} from './i18n.js';
import { STATUS } from './status.js';

const logger = createLogger({ name: 'widgets' });

// Widget key, as declared in the manifest `widgets` field.
export const LOCKS_WIDGET = 'locks_overview';

// Keys of the `button` actions the content declares.
export const WIDGET_ACTIONS = { LOCK_ALL: 'lock_all', REFRESH: 'refresh' };

const BOLT_STYLE = {
  [BOLT_STATE.LOCKED]: { icon: 'lock', color: WIDGET_COLORS.SUCCESS },
  [BOLT_STATE.UNLOCKED]: { icon: 'unlock', color: WIDGET_COLORS.WARNING },
  [BOLT_STATE.JAMMED]: { icon: 'alert-triangle', color: WIDGET_COLORS.DANGER },
  [BOLT_STATE.UNKNOWN]: { icon: 'help-circle', color: WIDGET_COLORS.NEUTRAL },
};

const STATUS_ROW_LIMIT = 10;
const LABEL_LIMIT = 40;

const truncate = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function boltOf(lock) {
  return BOLT_LABELS[lock.boltState] ? lock.boltState : BOLT_STATE.UNKNOWN;
}

// "Locked · door closed · low battery", within the 40 characters of a row.
function lockRow(lock) {
  const bolt = boltOf(lock);
  const parts = [BOLT_LABELS[bolt]];
  if (lock.hasDoorSense && DOOR_LABELS[lock.doorState]) {
    parts.push(' · ', DOOR_LABELS[lock.doorState]);
  }
  if (lock.batteryLevel === BATTERY_LEVEL.LOW) {
    parts.push(' · ', BATTERY_LOW_LABEL);
  }
  const value = join(parts);
  for (const lang of Object.keys(value)) {
    value[lang] = truncate(value[lang], LABEL_LIMIT);
  }
  return {
    label: truncate(lock.name, LABEL_LIMIT),
    value,
    ...BOLT_STYLE[bolt],
  };
}

function lastActivity(locks) {
  const latest = locks
    .filter((lock) => lock.lastTime !== null)
    .sort((a, b) => b.lastTime - a.lastTime)[0];
  if (!latest) {
    return null;
  }
  const text = join([
    truncate(latest.name, 30),
    ' · ',
    BOLT_LABELS[boltOf(latest)],
    ' (',
    SOURCE_LABELS[sourceKey(latest.lastSource)],
    ')',
  ]);
  return { type: 'text', variant: 'caption', text };
}

function buildContent(service) {
  const locks = [...service.locks.values()];
  const refreshButton = {
    type: 'button',
    label: { en: 'Refresh', fr: 'Actualiser', de: 'Aktualisieren', es: 'Actualizar' },
    icon: 'refresh-cw',
    style: 'secondary',
    action: { key: WIDGET_ACTIONS.REFRESH },
  };
  if (locks.length === 0) {
    const message =
      service.status === STATUS.CONNECTED
        ? MESSAGES.noLock
        : (service.statusMessage ?? MESSAGES.notConfigured);
    return {
      ttl_seconds: 60,
      components: [{ type: 'text', variant: 'body', text: message }, refreshButton],
    };
  }

  const locked = locks.filter((lock) => lock.boltState === BOLT_STATE.LOCKED).length;
  const lowBattery = locks.filter((lock) => lock.batteryLevel === BATTERY_LEVEL.LOW).length;
  const withDoor = locks.filter((lock) => lock.hasDoorSense);
  const openDoors = withDoor.filter((lock) => lock.doorState === DOOR_STATE.OPEN).length;

  const components = [];
  if (service.status !== STATUS.CONNECTED && service.statusMessage) {
    components.push({ type: 'text', variant: 'body', text: service.statusMessage });
  }
  components.push({
    type: 'value',
    label: { en: 'Locked', fr: 'Verrouillées', de: 'Verriegelt', es: 'Cerradas' },
    icon: 'lock',
    value: `${locked}/${locks.length}`,
    color: locked === locks.length ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
  });
  if (withDoor.length > 0) {
    components.push({
      type: 'value',
      label: { en: 'Doors open', fr: 'Portes ouvertes', de: 'Türen offen', es: 'Puertas abiertas' },
      icon: 'log-in',
      value: openDoors,
      color: openDoors > 0 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.SUCCESS,
    });
  }
  components.push({
    type: 'value',
    label: { en: 'Low battery', fr: 'Pile faible', de: 'Batterie schwach', es: 'Batería baja' },
    icon: 'battery',
    value: lowBattery,
    color: lowBattery > 0 ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
  });
  const activity = lastActivity(locks);
  if (activity) {
    components.push(activity);
  }
  components.push({ type: 'status', items: locks.slice(0, STATUS_ROW_LIMIT).map(lockRow) });
  if (locks.some((lock) => lock.hasBridge)) {
    components.push({
      type: 'button',
      label: { en: 'Lock all', fr: 'Tout verrouiller', de: 'Alle verriegeln', es: 'Cerrar todas' },
      icon: 'lock',
      style: 'primary',
      // Asks before sending: a dashboard can hang on a wall.
      action: { key: WIDGET_ACTIONS.LOCK_ALL, confirm: true },
    });
  }
  components.push(refreshButton);
  // The locks move without Gladys (keypad, by hand): the TTL follows the
  // refresh interval, and the service nudges the widget after every read.
  return { ttl_seconds: Math.min(3600, service.config.poll_frequency), components };
}

async function lockAll(service) {
  const targets = [...service.locks.values()].filter(
    (lock) => lock.hasBridge && lock.boltState !== BOLT_STATE.LOCKED,
  );
  if (targets.length === 0) {
    return {
      en: 'Every lock is already locked.',
      fr: 'Toutes les serrures sont déjà verrouillées.',
      de: 'Alle Schlösser sind bereits verriegelt.',
      es: 'Todas las cerraduras ya están cerradas.',
    };
  }
  let done = 0;
  for (const lock of targets) {
    try {
      if ((await service.operate(lock.uuid, true)).success) {
        done += 1;
      }
    } catch (err) {
      logger.warn(`lock_all: ${lock.name}: ${err.message}`);
    }
  }
  const failed = targets.length - done;
  if (failed === 0) {
    return {
      en: `${done} lock(s) locked.`,
      fr: `${done} serrure(s) verrouillée(s).`,
      de: `${done} Schloss/Schlösser verriegelt.`,
      es: `${done} cerradura(s) cerrada(s).`,
    };
  }
  return {
    en: `${done} lock(s) locked, ${failed} did not confirm: check the doors.`,
    fr: `${done} serrure(s) verrouillée(s), ${failed} sans confirmation : vérifiez les portes.`,
    de: `${done} verriegelt, ${failed} ohne Bestätigung: Türen prüfen.`,
    es: `${done} cerrada(s), ${failed} sin confirmación: revise las puertas.`,
  };
}

export const WIDGETS = {
  [LOCKS_WIDGET]: {
    async get(service) {
      logger.debug(`onWidgetGet <- ${LOCKS_WIDGET}`);
      return buildContent(service);
    },

    // Resolve a toast (≤ 200 characters). The core then drops the cached
    // content and the open dashboards refetch it.
    async action(service, { actionKey }) {
      logger.info(`onWidgetAction <- ${LOCKS_WIDGET}.${actionKey}`);
      if (actionKey === WIDGET_ACTIONS.LOCK_ALL) {
        return lockAll(service);
      }
      if (actionKey === WIDGET_ACTIONS.REFRESH) {
        return service.testConnection();
      }
      // Throwing acks the action as failed: the message reaches the user.
      throw new Error(`Unknown widget action: ${actionKey}`);
    },
  },
};

/** Ask the core to re-pull every widget now (after a (re)connection). */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
