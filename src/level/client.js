// -----------------------------------------------------------------------------
// Client of the Level cloud (https://api.level.co).
//
// Three layers, kept apart (see the API notes of the Home Assistant "Level
// Lock Cloud" integration):
//   1. HTTPS + JSON, authenticated by a session token sent in a header
//      literally named `AccessToken`;
//   2. the bridge transport: `bridge/send` returns a `message_id`, polled with
//      `bridge/receive` until a terminal `state`;
//   3. the lock firmware: signed binary packets, hex-encoded (crypto.js).
// A 2xx, or `state: "success"`, never means the bolt moved: only the parsed
// firmware response says so.
//
// A lock/unlock whose outcome is unknown is NEVER retried: the bolt may have
// moved. Only requests the server refused (401/403) are replayed after a new
// login.
// -----------------------------------------------------------------------------

import {
  OPCODE,
  accountPrivateKey,
  buildCommand,
  loginValue,
  operatePayload,
  otpHash,
  parseOperationResponse,
} from './crypto.js';

export const API_BASE_URL = 'https://api.level.co';
const REQUEST_TIMEOUT_MS = 25_000;
const DEFAULT_WAIT_SECONDS = 30;
const MAX_WAIT_SECONDS = 120;
const RECEIVE_INTERVAL_MS = 1000;

export class LevelApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'LevelApiError';
    this.status = status;
  }
}

/** Credentials refused, or session no longer valid. */
export class LevelAuthError extends LevelApiError {
  constructor(message, status) {
    super(message, status);
    this.name = 'LevelAuthError';
  }
}

/** The login needs a 2FA code; the client holds the pre-2FA token. */
export class LevelTwoFactorRequired extends LevelApiError {
  constructor() {
    super('Two-factor authentication required');
    this.name = 'LevelTwoFactorRequired';
  }
}

/** A lock command failed, or its outcome is unknown. */
export class LevelCommandError extends LevelApiError {
  constructor(message) {
    super(message);
    this.name = 'LevelCommandError';
  }
}

/** Emails as typed; phone numbers without separators, like the app. */
export function normalizeUserId(userId) {
  const trimmed = String(userId ?? '').trim();
  if (/^\+?[\d\s\-().]+$/.test(trimmed)) {
    return trimmed.replace(/[\s\-().]/g, '');
  }
  return trimmed;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class LevelClient {
  /**
   * @param {object} options
   * @param {string} options.userId   email or phone number of the Level account
   * @param {string} options.password plain password: it signs the commands too
   * @param {string} [options.token]  session token saved from a previous run
   * @param {typeof fetch} [options.fetch]
   * @param {(ms: number) => Promise<void>} [options.sleep]
   */
  constructor({ userId, password, token = null, fetch: fetchImpl, sleep: sleepImpl } = {}) {
    this.userId = normalizeUserId(userId);
    this.password = String(password ?? '');
    this.token = token;
    this.fetch = fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.sleep = sleepImpl ?? sleep;
    this.accountUuid = null;
    this.key = null;
    // Commands run one at a time: a second one waits for the first.
    this.commandQueue = Promise.resolve();
  }

  // --- HTTP ------------------------------------------------------------------

  async request(method, path, { body, headers = {}, auth = true } = {}) {
    const requestHeaders = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...headers,
    };
    if (auth) {
      if (!this.token) {
        throw new LevelAuthError('Not logged in');
      }
      requestHeaders.AccessToken = this.token;
    }
    let response;
    try {
      response = await this.fetch(`${API_BASE_URL}${path}`, {
        method,
        headers: requestHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      throw new LevelApiError(`${path}: ${err.message}`);
    }
    let data;
    try {
      const text = await response.text();
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (response.status === 401 || response.status === 403) {
      throw new LevelAuthError(`${path}: HTTP ${response.status}`, response.status);
    }
    if (response.status >= 400) {
      const message = typeof data?.message === 'string' ? ` ${data.message}` : '';
      throw new LevelApiError(`${path}: HTTP ${response.status}${message}`, response.status);
    }
    return { status: response.status, headers: response.headers, data };
  }

  // A request the server refused for authentication never ran: logging in
  // again and replaying it is safe, even for a command.
  async authed(method, path, body) {
    try {
      return (await this.request(method, path, { body })).data;
    } catch (err) {
      if (!(err instanceof LevelAuthError) || !this.password) {
        throw err;
      }
      await this.login();
      return (await this.request(method, path, { body })).data;
    }
  }

  // --- Authentication --------------------------------------------------------

  /** Log in. Throws LevelTwoFactorRequired when a code is needed. */
  async login() {
    const { status, headers, data } = await this.request('POST', '/v2/login', {
      body: { userID: this.userId, password: loginValue(this.password) },
      headers: { 'X-Allow-TFA': '1' },
      auth: false,
    });
    const flags = Array.isArray(data?.status) ? data.status : [];
    if (flags.includes('loginFailed')) {
      throw new LevelAuthError('Invalid email or password');
    }
    const token = headers.get('AccessToken');
    if (!token) {
      throw new LevelAuthError('No session returned by Level');
    }
    this.token = token;
    if (status === 202 || flags.includes('tfaEnabled')) {
      throw new LevelTwoFactorRequired();
    }
  }

  /** Ask Level to send a 2FA code by 'email' or 'phone'. */
  async sendOtp(method) {
    await this.request('POST', '/v1/2fa/otp/send', { body: { method } });
  }

  /** Submit the 2FA code; keeps the full session token Level returns. */
  async confirmOtp(code) {
    const { headers } = await this.request('POST', '/v1/2fa/confirm', {
      body: { hash: otpHash(code) },
    });
    const token = headers.get('AccessToken');
    if (token) {
      this.token = token;
    }
  }

  // --- Account ---------------------------------------------------------------

  /** The account (homes, locks, encrypted key). Logs in when needed. */
  async getAccount() {
    if (!this.token) {
      await this.login();
    }
    const data = await this.authed('GET', '/v2/account/get');
    if (!data || typeof data !== 'object') {
      throw new LevelApiError('Unexpected account response');
    }
    const account = data.account ?? data;
    if (this.key === null) {
      this.key = accountPrivateKey(account, this.password);
      this.accountUuid = String(account.uuid);
    }
    return account;
  }

  // --- Bridge commands -------------------------------------------------------

  async exchange(deviceUuid, opcode, payload) {
    if (this.key === null || this.accountUuid === null) {
      throw new LevelCommandError('Account key not loaded');
    }
    const packet = buildCommand({
      key: this.key,
      sender: this.accountUuid,
      target: deviceUuid,
      opcode,
      payload,
    });
    const sent = await this.authed('POST', '/v1/bridge/send', {
      device_uuid: deviceUuid,
      command: packet.toString('hex'),
      is_admin_queue_item: false,
    });
    const messageId = sent?.message_id;
    if (!messageId) {
      throw new LevelCommandError('No message_id returned: outcome unknown');
    }
    const wait =
      Number.isFinite(sent.max_waiting_time_in_seconds) && sent.max_waiting_time_in_seconds > 0
        ? sent.max_waiting_time_in_seconds
        : DEFAULT_WAIT_SECONDS;
    const deadline = Date.now() + Math.min(wait, MAX_WAIT_SECONDS) * 1000;
    for (;;) {
      const received = await this.authed('POST', '/v1/bridge/receive', { message_id: messageId });
      const state = received?.state;
      if (state === 'success') {
        const hex = String(received.payload ?? '');
        if (!/^([0-9a-fA-F]{2})*$/.test(hex)) {
          throw new LevelCommandError('Malformed lock response');
        }
        return Buffer.from(hex, 'hex');
      }
      if (state !== 'in_progress') {
        throw new LevelCommandError(`Bridge transport state: ${state ?? 'none'}`);
      }
      if (Date.now() >= deadline) {
        throw new LevelCommandError('Timed out waiting for the lock');
      }
      await this.sleep(RECEIVE_INTERVAL_MS);
    }
  }

  /**
   * Lock (`true`) or unlock (`false`). Resolves the parsed firmware response
   * `{ boltState, result, timestamp }`; never retried automatically.
   */
  operate(deviceUuid, lock) {
    const run = this.commandQueue.then(async () => {
      const payload = await this.exchange(deviceUuid, OPCODE.BOLT_OPERATE_V3, operatePayload(lock));
      try {
        return parseOperationResponse(payload);
      } catch (err) {
        throw new LevelCommandError(err.message);
      }
    });
    // The queue survives a failed command.
    this.commandQueue = run.catch(() => {});
    return run;
  }
}
