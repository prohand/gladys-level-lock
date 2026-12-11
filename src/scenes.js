// -----------------------------------------------------------------------------
// Scene actions (SDK v0.14+, Gladys 5.1+).
//
// Each action is declared in the manifest `scene_actions` (key, `fields`,
// scalar `outputs`) and handled here under the same key; index.js registers
// them with `gladys.onSceneAction(key, ...)`. The rules that matter:
//   - `fields` arrive RESOLVED; a `"source": "devices"` field is the chosen
//     device external_id;
//   - the resolved object holds the declared `outputs` only;
//   - throwing fails THIS action only. A lock that refuses (door open,
//     jammed...) is not a throw: the outputs say it, and the scene author
//     gates the next actions on them;
//   - never fire a scene event because of an action: a lock operated by a
//     scene fires no `lock_operated` (see LevelService.operate).
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { BOLT_STATE } from './level/models.js';

const logger = createLogger({ name: 'scenes' });

export const SCENE_ACTIONS = {
  // Ack awaited under the action's `timeout_seconds` (90 s in the manifest):
  // the bridge can take up to a minute to reach the lock.
  async operate_lock(service, { fields }) {
    logger.info(`Scene action operate_lock <- ${fields.operation}`);
    const lock = service.findLock(fields.device);
    if (!lock) {
      throw new Error('Unknown Level lock');
    }
    try {
      return await service.operate(lock.uuid, fields.operation !== 'unlock');
    } catch (err) {
      // Not sent, or no answer from the lock: the outcome is unknown.
      logger.warn(`operate_lock: ${err.message}`);
      return {
        success: false,
        locked: lock.boltState === BOLT_STATE.LOCKED,
        result: 'unknown',
      };
    }
  },

  // "Is every door locked?" — e.g. at bedtime, before arming an alarm.
  async check_locks(service) {
    if (!(await service.refresh())) {
      throw new Error('The Level cloud could not be read');
    }
    const notLocked = [...service.locks.values()].filter(
      (lock) => lock.boltState !== BOLT_STATE.LOCKED,
    );
    return {
      all_locked: notLocked.length === 0,
      not_locked_count: notLocked.length,
      not_locked_names: notLocked.map((lock) => lock.name).join(', '),
    };
  },
};
