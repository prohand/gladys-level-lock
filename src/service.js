// -----------------------------------------------------------------------------
// Level service: the integration's state and its link to the Level cloud.
//
//   start(config)     (re)connects with the configured account, reads the
//                     locks, then refreshes them every `poll_frequency` s
//   refresh()         one read of the account: devices, states, transport
//                     badges, scene triggers, widget nudge
//   operate(id, bool) locks / unlocks through the Level Connect
//   2FA               sendTwoFactorCode / confirmTwoFactorCode, run from the
//                     manifest actions when the account asks for a code
//
// index.js wires it to the SDK; the scene actions (src/scenes.js) and the
// widget (src/widgets.js) call it. Everything that talks to Gladys goes
// through the SDK client passed in.
// -----------------------------------------------------------------------------

import { createLogger, DEVICE_TRANSPORTS } from '@gladysassistant/integration-sdk';
import { hasCredentials, normalizeConfig } from './config.js';
import { buildDiscoveredDevices } from './devices/index.js';
import { lockIds, lockStates, lockTransport } from './devices/lock.js';
import { LevelCryptoError } from './level/crypto.js';
import {
  LevelAuthError,
  LevelClient,
  LevelCommandError,
  LevelTwoFactorRequired,
  normalizeUserId,
} from './level/client.js';
import {
  BATTERY_LEVEL,
  BOLT_STATE,
  OPERATION_RESULT,
  OPERATION_RESULT_KEYS,
  parseLocks,
  sourceKey,
} from './level/models.js';
import { MESSAGES, connectedMessage } from './i18n.js';
import { STATUS } from './status.js';
import { SCENE_TRIGGERS } from './triggers.js';
import { LOCKS_WIDGET } from './widgets.js';

const logger = createLogger({ name: 'level' });

// The cloud cache can lag behind a command the lock confirmed: the confirmed
// state wins for this long, so the lock does not flicker back.
const COMMAND_OVERRIDE_MS = 2 * 60 * 1000;

// Unchanged states are re-sent this often, so they stay recently dated.
const STATE_HEARTBEAT_MS = 30 * 60 * 1000;

export class LevelService {
  /**
   * @param {object} options
   * @param {import('@gladysassistant/integration-sdk').GladysIntegration} options.gladys
   * @param {ReturnType<import('./session.js').createSessionStore>} options.sessionStore
   * @param {(options: object) => LevelClient} [options.createClient]
   */
  constructor({ gladys, sessionStore, createClient }) {
    this.gladys = gladys;
    this.sessionStore = sessionStore;
    this.createClient = createClient ?? ((options) => new LevelClient(options));
    this.config = normalizeConfig();
    this.client = null;
    // Unknown until start(): the first status is always published.
    this.status = null;
    this.statusMessage = null;
    this.locks = new Map();
    this.overrides = new Map();
    this.inventorySignature = null;
    this.savedToken = null;
    this.lastRefresh = null;
    this.timer = null;
    this.refreshing = null;
    this.generation = 0;
  }

  // --- Lifecycle -------------------------------------------------------------

  /** (Re)connect with this configuration and start the periodic refresh. */
  async start(rawConfig) {
    this.stop();
    const generation = ++this.generation;
    this.config = normalizeConfig(rawConfig);
    const userId = normalizeUserId(this.config.email);
    const sameAccount = this.client?.userId === userId;
    if (!sameAccount) {
      this.locks = new Map();
      this.overrides = new Map();
      this.inventorySignature = null;
    }
    if (!hasCredentials(this.config)) {
      this.client = null;
      await this.setStatus(STATUS.NOT_CONFIGURED, MESSAGES.notConfigured);
      return;
    }
    const token = await this.sessionStore.load(userId);
    this.savedToken = token;
    this.client = this.createClient({ userId, password: this.config.password, token });
    await this.setStatus(STATUS.CONNECTING);
    await this.refresh();
    if (generation === this.generation && this.status !== STATUS.TWO_FACTOR) {
      this.schedule();
    }
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      try {
        await this.refresh();
      } catch (err) {
        // Gladys refused a publication (restart, too many requests). Nobody
        // awaits this timer: the error would stop the container.
        logger.warn(`Refresh interrupted: ${err.message}`);
      }
      if (this.status !== STATUS.TWO_FACTOR && this.status !== STATUS.NOT_CONFIGURED) {
        this.schedule();
      }
    }, this.config.poll_frequency * 1000);
    this.timer.unref?.();
  }

  async setStatus(status, message = null) {
    const changed = status !== this.status || message !== this.statusMessage;
    this.status = status;
    this.statusMessage = message;
    if (!changed || status === STATUS.CONNECTING) {
      return;
    }
    try {
      if (status === STATUS.CONNECTED) {
        await this.gladys.setConnectionStatus(true);
      } else {
        await this.gladys.setConnectionStatus(false, message ?? undefined);
      }
    } catch (err) {
      logger.warn(`Cannot publish the connection status: ${err.message}`);
    }
    this.gladys.requestWidgetRefresh(LOCKS_WIDGET);
  }

  // --- Reading the account ---------------------------------------------------

  /** Read the account once. Concurrent calls share the same read. */
  refresh() {
    if (!this.refreshing) {
      this.refreshing = this.doRefresh().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  async doRefresh() {
    if (!this.client || this.status === STATUS.TWO_FACTOR) {
      return false;
    }
    let account;
    try {
      account = await this.client.getAccount();
    } catch (err) {
      await this.handleError(err);
      return false;
    }
    await this.saveToken();
    const locks = parseLocks(account);
    this.applyOverrides(locks);
    const previous = this.locks;
    this.locks = locks;
    this.lastRefresh = Date.now();

    await this.publishDevices();
    await this.gladys.publishChangedStates(
      [...locks.values()].flatMap((lock) => lockStates(this.gladys, lock)),
      { heartbeat: STATE_HEARTBEAT_MS },
    );
    await this.publishTransports();
    await this.fireTriggers(previous, locks);
    await this.setStatus(STATUS.CONNECTED);
    this.gladys.requestWidgetRefresh(LOCKS_WIDGET);
    return true;
  }

  async handleError(err) {
    if (err instanceof LevelTwoFactorRequired) {
      logger.info('Level asks for a two-factor authentication code');
      await this.setStatus(STATUS.TWO_FACTOR, MESSAGES.twoFactor);
      return;
    }
    if (err instanceof LevelAuthError) {
      logger.warn(`Level login refused: ${err.message}`);
      await this.sessionStore.clear().catch(() => {});
      await this.setStatus(STATUS.ERROR, MESSAGES.badCredentials);
      return;
    }
    if (err instanceof LevelCryptoError) {
      logger.warn(`Level signing key: ${err.message}`);
      await this.setStatus(STATUS.ERROR, MESSAGES.badKey);
      return;
    }
    logger.warn(`Level cloud unreachable: ${err.message}`);
    await this.setStatus(STATUS.ERROR, MESSAGES.unreachable);
    // Nothing reaches the locks while the cloud does not answer.
    if (this.locks.size > 0) {
      await this.gladys
        .publishTransports(
          [...this.locks.values()].map((lock) => ({
            external_id: lockIds(this.gladys, lock).device,
            transport: DEVICE_TRANSPORTS.UNREACHABLE,
          })),
        )
        .catch(() => {});
    }
  }

  async saveToken() {
    const token = this.client.token;
    if (token && token !== this.savedToken) {
      try {
        await this.sessionStore.save(this.client.userId, token);
        this.savedToken = token;
      } catch (err) {
        logger.warn(`Cannot save the Level session: ${err.message}`);
      }
    }
  }

  applyOverrides(locks) {
    const now = Date.now();
    for (const [uuid, override] of this.overrides) {
      const lock = locks.get(uuid);
      if (!lock || now - override.at > COMMAND_OVERRIDE_MS || lock.boltState === override.state) {
        this.overrides.delete(uuid);
      } else {
        lock.boltState = override.state;
      }
    }
  }

  // The discovered list is re-published only when the inventory changes (a
  // lock added or renamed, a bridge paired...): the states have their own path.
  async publishDevices() {
    const locks = [...this.locks.values()];
    const signature = JSON.stringify(
      locks.map((l) => [l.uuid, l.name, l.hasBridge, l.hasDoorSense, l.serial, l.firmware]),
    );
    if (signature === this.inventorySignature) {
      return;
    }
    await this.gladys.publishDiscoveredDevices(buildDiscoveredDevices(this.gladys, locks));
    this.inventorySignature = signature;
  }

  async publishTransports() {
    if (this.locks.size > 0) {
      await this.gladys.publishTransports(
        [...this.locks.values()].map((lock) => lockTransport(this.gladys, lock)),
      );
    }
  }

  // Compare two reads of the account and fire one scene event per transition.
  // The first read only sets the reference: nothing "happened" at startup.
  async fireTriggers(previous, locks) {
    for (const [uuid, lock] of locks) {
      const before = previous.get(uuid);
      if (!before) {
        continue;
      }
      const base = {
        device: lockIds(this.gladys, lock).device,
        lock_name: lock.name,
      };
      if (before.boltState !== lock.boltState) {
        if (lock.boltState === BOLT_STATE.LOCKED || lock.boltState === BOLT_STATE.UNLOCKED) {
          await this.fire(SCENE_TRIGGERS.LOCK_OPERATED, {
            ...base,
            operation: lock.boltState === BOLT_STATE.LOCKED ? 'locked' : 'unlocked',
            source: sourceKey(lock.lastSource),
          });
        } else if (lock.boltState === BOLT_STATE.JAMMED) {
          await this.fire(SCENE_TRIGGERS.LOCK_JAMMED, base);
        }
      }
      if (before.batteryLevel !== BATTERY_LEVEL.LOW && lock.batteryLevel === BATTERY_LEVEL.LOW) {
        await this.fire(SCENE_TRIGGERS.BATTERY_LOW, base);
      }
      if (before.bridgeReachable === true && lock.bridgeReachable === false) {
        await this.fire(SCENE_TRIGGERS.BRIDGE_OFFLINE, base);
      }
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
    } catch (err) {
      logger.warn(`Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Commands --------------------------------------------------------------

  /** The lock behind a Gladys device external_id, or undefined. */
  findLock(deviceExternalId) {
    return [...this.locks.values()].find(
      (lock) => lockIds(this.gladys, lock).device === deviceExternalId,
    );
  }

  /**
   * Lock (`true`) or unlock (`false`) a lock.
   * Resolves `{ success, locked, result }` once the lock answered, `result`
   * being the key of the firmware result (`success`, `door_open`, `stall`...).
   * Throws when the command could not be sent, or its outcome is unknown —
   * never retried: the bolt may have moved.
   */
  async operate(uuid, lockIt) {
    const lock = this.locks.get(uuid);
    if (!lock) {
      throw new Error('Unknown Level lock');
    }
    if (!lock.hasBridge) {
      throw new LevelCommandError('This lock has no Level Connect: it cannot be operated remotely');
    }
    if (this.status !== STATUS.CONNECTED) {
      throw new Error('Not connected to the Level cloud');
    }
    logger.info(`${lockIt ? 'Locking' : 'Unlocking'} ${lock.name}`);
    let response;
    try {
      response = await this.client.operate(uuid, lockIt);
    } catch (err) {
      logger.warn(`Command on ${lock.name} not confirmed: ${err.message}`);
      // Re-read the cloud in the background: the bolt may have moved anyway.
      this.refresh().catch(() => {});
      throw err;
    }
    const target = lockIt ? BOLT_STATE.LOCKED : BOLT_STATE.UNLOCKED;
    if (Object.values(BOLT_STATE).includes(response.boltState)) {
      // The lock's own answer is the freshest state there is. Updating the
      // reference here also means the next read fires no `lock_operated`
      // event for a command Gladys sent: a scene must never loop on itself.
      lock.boltState = response.boltState;
      this.overrides.set(uuid, { state: response.boltState, at: Date.now() });
      await this.gladys.publishChangedStates(lockStates(this.gladys, lock));
      this.gladys.requestWidgetRefresh(LOCKS_WIDGET);
    }
    const success =
      [OPERATION_RESULT.SUCCESS, OPERATION_RESULT.ALREADY_THERE].includes(response.result) &&
      response.boltState === target;
    return {
      success,
      locked: response.boltState === BOLT_STATE.LOCKED,
      result: OPERATION_RESULT_KEYS[response.result] ?? 'unknown',
    };
  }

  // --- Two-factor authentication ---------------------------------------------

  async sendTwoFactorCode(method) {
    if (this.status !== STATUS.TWO_FACTOR) {
      return MESSAGES.noCodeExpected;
    }
    await this.client.sendOtp(method === 'phone' ? 'phone' : 'email');
    return MESSAGES.codeSent;
  }

  async confirmTwoFactorCode(code) {
    if (this.status !== STATUS.TWO_FACTOR) {
      return MESSAGES.noCodeExpected;
    }
    await this.client.confirmOtp(code);
    await this.setStatus(STATUS.CONNECTING);
    await this.refresh();
    if (this.status !== STATUS.CONNECTED) {
      // Still refused: the message says why.
      return this.statusMessage ?? MESSAGES.unreachable;
    }
    this.schedule();
    return this.summary();
  }

  /** Message of the `test_connection` action. */
  async testConnection() {
    if (!this.client) {
      return MESSAGES.notConfigured;
    }
    if (this.status === STATUS.TWO_FACTOR) {
      return MESSAGES.twoFactor;
    }
    if (!(await this.refresh())) {
      return this.statusMessage ?? MESSAGES.unreachable;
    }
    return this.summary();
  }

  summary() {
    return this.locks.size === 0 ? MESSAGES.noLock : connectedMessage([...this.locks.values()]);
  }
}
