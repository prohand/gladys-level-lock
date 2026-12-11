// -----------------------------------------------------------------------------
// In-memory Level cloud for the tests: no network. It serves a synthetic
// account whose signing key is encrypted exactly like Level does (ChaCha20
// under the password-derived key, BSON, ECDSA-SHA512 signature), checks the
// login value, the 2FA hash and the ECDSA-SHA256 signature of every command,
// and answers the bridge like a lock would.
// -----------------------------------------------------------------------------

import crypto from 'node:crypto';
import {
  LEVEL_EPOCH,
  blobPasswordKey,
  chacha20,
  loginValue,
  otpHash,
  uuidBytes,
} from '../src/level/crypto.js';
import { LevelClient } from '../src/level/client.js';
import { LevelService } from '../src/service.js';

export const ACCOUNT_UUID = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
export const FRONT_DOOR = '11111111-2222-3333-4444-555555555555';
export const GARAGE = '66666666-7777-8888-9999-aaaaaaaaaaaa';

// BSON { privateKey: [int32 x 32] }, as the app stores it (signed bytes).
function bsonPrivateKey(scalar) {
  const elements = [...scalar].map((byte, i) => {
    const value = Buffer.alloc(4);
    value.writeInt32LE(byte > 127 ? byte - 256 : byte);
    return Buffer.concat([Buffer.from([0x10]), Buffer.from(`${i}\0`), value]);
  });
  const document = (body) => {
    const size = Buffer.alloc(4);
    size.writeInt32LE(body.length + 5);
    return Buffer.concat([size, body, Buffer.from([0])]);
  };
  const array = document(Buffer.concat(elements));
  return document(Buffer.concat([Buffer.from([0x04]), Buffer.from('privateKey\0'), array]));
}

export function encryptedAccountKey(password) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  const scalar = Buffer.from(privateKey.export({ format: 'jwk' }).d, 'base64url');
  const blobKey = crypto.randomBytes(32);
  const wrapNonce = crypto.randomBytes(12);
  const blobNonce = crypto.randomBytes(12);
  const encrypted = chacha20(blobKey, blobNonce, bsonPrivateKey(scalar));
  const sign = crypto.sign('sha512', encrypted, { key: privateKey, dsaEncoding: 'ieee-p1363' });
  return {
    publicKey,
    encryptedBlobKeys: [
      {
        name: 'password',
        nonce: wrapNonce.toString('hex'),
        value: chacha20(blobPasswordKey(password), wrapNonce, blobKey).toString('hex'),
      },
    ],
    blob: {
      nonce: blobNonce.toString('hex'),
      value: encrypted.toString('hex'),
      sign: sign.toString('hex'),
    },
  };
}

export function lockDevice(overrides = {}) {
  return {
    DeviceUUID: FRONT_DOOR,
    name: 'Front Door',
    BoltState: 1,
    SerialNumber: 'LVL-0001',
    CurrentFirmwareInfo: { version: '2.1.0.4' },
    door_sense_on: true,
    door_sense_state: 2,
    AdvertisingDataV2: { battery_level: 3 },
    LastBoltOperationV2: {
      timestamp: '2026-12-11T08:00:00Z',
      bolt_operation_source: 14,
      bolt_state: 1,
    },
    bridge: { bridge_uuid: 'b0000000-0000-0000-0000-000000000001', reachable: true, active: true },
    ...overrides,
  };
}

function operationResponse(boltState, result) {
  const payload = Buffer.alloc(27);
  payload[0] = boltState;
  payload[1] = result;
  payload.writeUInt32LE(Math.floor(Date.now() / 1000), 22);
  return payload.toString('hex');
}

/**
 * @param {object} [options]
 * @param {string} [options.email]
 * @param {string} [options.password]
 * @param {boolean} [options.twoFactor] the login asks for a code
 * @param {object[]} [options.devices]  the locks (`lockDevice()` objects)
 */
export function createFakeLevel({
  email = 'me@example.com',
  password = 'correct horse',
  twoFactor = false,
  devices = [lockDevice()],
} = {}) {
  const key = encryptedAccountKey(password);
  const level = {
    devices,
    validTokens: new Set(),
    requests: [],
    commands: [],
    otpMethods: [],
    // Next answers of the lock: { boltState, result } or a transport state.
    nextLockAnswer: null,
    nextTransportState: null,
    // Bridge polls answered `in_progress` before the answer.
    pendingPolls: 1,
    down: false,
    tokenCounter: 0,
  };
  const pending = new Map();

  const reply = (status, body, headers = {}) =>
    new Response(body === undefined ? '' : JSON.stringify(body), { status, headers });
  const newToken = () => {
    level.tokenCounter += 1;
    const token = `token-${level.tokenCounter}`;
    level.validTokens.add(token);
    return token;
  };

  level.fetch = async (url, init) => {
    if (level.down) {
      throw new TypeError('fetch failed');
    }
    const path = new URL(url).pathname;
    const body = init.body ? JSON.parse(init.body) : undefined;
    const token = init.headers.AccessToken;
    level.requests.push({ method: init.method, path, body, token });

    if (path === '/v2/login') {
      if (body.userID !== email || body.password !== loginValue(password)) {
        return reply(200, { status: ['loginFailed'] });
      }
      if (twoFactor) {
        level.preToken = 'pre-2fa';
        return reply(202, { status: [] }, { AccessToken: level.preToken });
      }
      return reply(200, { status: [] }, { AccessToken: newToken() });
    }
    if (path === '/v1/2fa/otp/send') {
      level.otpMethods.push(body.method);
      return reply(200);
    }
    if (path === '/v1/2fa/confirm') {
      if (token !== level.preToken || body.hash !== otpHash('123456')) {
        return reply(400, { code: 1, message: 'Invalid code' });
      }
      return reply(200, undefined, { AccessToken: newToken() });
    }
    if (!level.validTokens.has(token)) {
      return reply(401, { message: 'Unauthorized' });
    }
    if (path === '/v2/account/get') {
      return reply(200, {
        account: {
          uuid: ACCOUNT_UUID,
          encryptedBlobKeys: key.encryptedBlobKeys,
          blob: key.blob,
          Location: [{ LocationName: 'Home', devices: level.devices }],
        },
      });
    }
    if (path === '/v1/bridge/send') {
      const packet = Buffer.from(body.command, 'hex');
      const signed = packet.subarray(64);
      const valid = crypto.verify(
        'sha256',
        signed,
        { key: key.publicKey, dsaEncoding: 'ieee-p1363' },
        packet.subarray(0, 64),
      );
      const command = {
        valid,
        version: signed[0],
        sender: signed.subarray(1, 17).toString('hex'),
        levelTime: signed.readUInt32LE(17),
        target: signed.subarray(21, 37).toString('hex'),
        opcode: signed[37],
        payload: [...signed.subarray(38)],
        deviceUuid: body.device_uuid,
      };
      level.commands.push(command);
      if (!valid || command.target !== uuidBytes(body.device_uuid).toString('hex')) {
        return reply(400, { message: 'Bad signature' });
      }
      const messageId = `msg-${level.commands.length}`;
      const lock = command.payload[0] === 1;
      pending.set(messageId, {
        polls: level.pendingPolls,
        transport: level.nextTransportState,
        answer: level.nextLockAnswer ?? { boltState: lock ? 1 : 0, result: 0 },
      });
      level.nextLockAnswer = null;
      level.nextTransportState = null;
      return reply(200, { message_id: messageId, max_waiting_time_in_seconds: 30 });
    }
    if (path === '/v1/bridge/receive') {
      const entry = pending.get(body.message_id);
      if (entry.polls > 0) {
        entry.polls -= 1;
        return reply(200, { state: 'in_progress' });
      }
      if (entry.transport) {
        return reply(200, { state: entry.transport });
      }
      return reply(200, {
        state: 'success',
        payload: operationResponse(entry.answer.boltState, entry.answer.result),
      });
    }
    return reply(404, { message: 'Not found' });
  };

  level.levelNow = () => Math.floor(Date.now() / 1000) - LEVEL_EPOCH;
  return level;
}

/** In-memory session store (the real one writes to /data). */
export function memorySessionStore(initial = {}) {
  const store = { saved: { ...initial } };
  store.load = async (userId) => store.saved[userId] ?? null;
  store.save = async (userId, token) => {
    store.saved[userId] = token;
  };
  store.clear = async () => {
    store.saved = {};
  };
  return store;
}

/**
 * A LevelService on the fake Gladys and the fake Level cloud, started with
 * this config. The bridge polls do not wait.
 */
export async function startService(level, gladys, config = {}, store = memorySessionStore()) {
  const service = new LevelService({
    gladys,
    sessionStore: store,
    createClient: (options) =>
      new LevelClient({ ...options, fetch: level.fetch, sleep: async () => {} }),
  });
  await service.start({ email: 'me@example.com', password: 'correct horse', ...config });
  service.stop(); // the tests drive the refreshes themselves
  return service;
}
