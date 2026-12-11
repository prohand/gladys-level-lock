// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys, from the `config_schema` of
// `gladys-assistant-integration.json`. The SDK fetches it (`gladys.getConfig()`)
// and notifies every change (`gladys.onConfigUpdated()`); this module only
// applies the defaults and normalizes the received object.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (test/manifest.test.js checks it).
export const DEFAULT_CONFIG = {
  // Level account: email (or phone number) and password. The password is
  // needed at every start: it decrypts the key that signs the lock commands.
  email: '',
  password: '',
  // Seconds between two reads of the Level cloud.
  poll_frequency: 60,
};

// The Level cloud is read at most once every 30 seconds.
export const MIN_POLL_SECONDS = 30;

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const poll = Number(raw.poll_frequency ?? DEFAULT_CONFIG.poll_frequency);
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    email: String(raw.email ?? '').trim(),
    password: String(raw.password ?? ''),
    // Config may arrive as strings from a form.
    poll_frequency: Number.isFinite(poll)
      ? Math.max(MIN_POLL_SECONDS, poll)
      : DEFAULT_CONFIG.poll_frequency,
  };
}

/** True when the account fields are filled in. */
export function hasCredentials(config) {
  return config.email.length > 0 && config.password.length > 0;
}
