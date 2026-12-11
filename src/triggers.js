// -----------------------------------------------------------------------------
// Scene triggers (SDK v0.14+, Gladys 5.1+): what HAPPENED to a lock, fired by
// the service with `gladys.publishSceneEvent` when two reads of the Level
// account differ (see LevelService.fireTriggers). Each key is declared in the
// manifest `scene_triggers`, with its filters (`fields`) and the variables it
// gives the scene; test/manifest.test.js keeps both sides in sync.
//
// The states themselves (locked, door, battery) are device features: a scene
// can already start on them. The triggers carry what a state cannot: HOW the
// lock was operated (keypad, by hand, auto-lock...) and the alerts.
// -----------------------------------------------------------------------------

export const SCENE_TRIGGERS = {
  LOCK_OPERATED: 'lock_operated',
  LOCK_JAMMED: 'lock_jammed',
  BATTERY_LOW: 'battery_low',
  BRIDGE_OFFLINE: 'bridge_offline',
};

export const SCENE_TRIGGER_KEYS = Object.values(SCENE_TRIGGERS);
