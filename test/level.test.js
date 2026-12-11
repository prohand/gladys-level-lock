import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  LevelCryptoError,
  accountPrivateKey,
  buildCommand,
  chacha20,
  loginValue,
  otpHash,
  parseOperationResponse,
} from '../src/level/crypto.js';
import {
  LevelAuthError,
  LevelClient,
  LevelCommandError,
  LevelTwoFactorRequired,
  normalizeUserId,
} from '../src/level/client.js';
import { BOLT_STATE, parseLocks, sourceKey } from '../src/level/models.js';
import {
  ACCOUNT_UUID,
  FRONT_DOOR,
  createFakeLevel,
  encryptedAccountKey,
  lockDevice,
} from './fake-level.js';

const clientFor = (level, overrides = {}) =>
  new LevelClient({
    userId: 'me@example.com',
    password: 'correct horse',
    fetch: level.fetch,
    sleep: async () => {},
    ...overrides,
  });

test('the login value is 102 rounds of SHA-256 over password + salt, in Base64', () => {
  let value = Buffer.from('secretCFF33588-AC1D-4F77-943B-728CF61FCC1B');
  for (let i = 0; i < 102; i += 1) {
    value = crypto.createHash('sha256').update(value).digest();
  }
  assert.equal(loginValue('secret'), value.toString('base64'));
});

test('the 2FA hash is the first 12 hex characters of SHA-256(code)', () => {
  const expected = crypto.createHash('sha256').update('123456').digest('hex').slice(0, 12);
  assert.equal(otpHash(' 123456 '), expected);
});

test('ChaCha20 is its own inverse', () => {
  const key = crypto.randomBytes(32);
  const nonce = crypto.randomBytes(12);
  const data = Buffer.from('level lock');
  assert.deepEqual(chacha20(key, nonce, chacha20(key, nonce, data)), data);
  assert.throws(() => chacha20(key, Buffer.alloc(8), data), LevelCryptoError);
});

test('the account key decrypts with the right password only', () => {
  const account = encryptedAccountKey('correct horse');
  const key = accountPrivateKey(account, 'correct horse');
  assert.equal(key.asymmetricKeyDetails.namedCurve, 'secp256k1');
  assert.deepEqual(
    crypto.createPublicKey(key).export({ format: 'jwk' }),
    account.publicKey.export({ format: 'jwk' }),
  );
  assert.throws(() => accountPrivateKey(account, 'wrong'), LevelCryptoError);
  assert.throws(() => accountPrivateKey({}, 'correct horse'), LevelCryptoError);
});

test('a command packet is laid out and signed like the app does', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  const packet = buildCommand({
    key: privateKey,
    sender: ACCOUNT_UUID,
    target: FRONT_DOOR,
    opcode: 54,
    payload: Buffer.from([1, 11]),
    unixSeconds: 1466640000 + 1000,
  });
  assert.equal(packet.length, 104);
  assert.equal(packet[64], 0x01, 'protocol version');
  assert.equal(packet.subarray(65, 81).toString('hex'), ACCOUNT_UUID.replace(/-/g, ''));
  assert.equal(packet.readUInt32LE(81), 1000, 'Level epoch, little endian');
  assert.equal(packet.subarray(85, 101).toString('hex'), FRONT_DOOR.replace(/-/g, ''));
  assert.equal(packet[101], 54);
  assert.deepEqual([...packet.subarray(102)], [1, 11]);
  assert.ok(
    crypto.verify(
      'sha256',
      packet.subarray(64),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      packet.subarray(0, 64),
    ),
  );
});

test('the operation response gives the bolt state and the result', () => {
  const payload = Buffer.alloc(27);
  payload[0] = 1;
  payload[1] = 4;
  payload.writeUInt32LE(1765440000, 22);
  assert.deepEqual(parseOperationResponse(payload), {
    boltState: 1,
    result: 4,
    timestamp: 1765440000,
  });
  assert.throws(() => parseOperationResponse(Buffer.alloc(10)), /length/);
});

test('phone numbers lose their separators, emails stay as typed', () => {
  assert.equal(normalizeUserId(' +1 (555) 555-0123 '), '+15555550123');
  assert.equal(normalizeUserId(' Me@Example.com '), 'Me@Example.com');
});

test('parseLocks reads the account inventory', () => {
  const locks = parseLocks({
    Location: [
      {
        LocationName: 'Home',
        devices: [
          lockDevice(),
          { DeviceUUID: 'no-bridge', DeviceName: 'Garage', BoltState: '0' },
          { name: 'no uuid' },
        ],
      },
    ],
  });
  assert.equal(locks.size, 2);
  const front = locks.get(FRONT_DOOR);
  assert.equal(front.name, 'Front Door');
  assert.equal(front.boltState, BOLT_STATE.LOCKED);
  assert.equal(front.hasBridge, true);
  assert.equal(front.bridgeReachable, true);
  assert.equal(front.hasDoorSense, true);
  assert.equal(front.batteryLevel, 3);
  assert.equal(front.lastTime, Date.parse('2026-12-11T08:00:00Z'));
  assert.equal(sourceKey(front.lastSource), 'keypad');
  const garage = locks.get('no-bridge');
  assert.equal(garage.name, 'Garage');
  assert.equal(garage.boltState, BOLT_STATE.UNLOCKED);
  assert.equal(garage.hasBridge, false);
  assert.equal(garage.hasDoorSense, false);
});

test('the client logs in, reads the account and decrypts the key', async () => {
  const level = createFakeLevel();
  const client = clientFor(level);
  const account = await client.getAccount();
  assert.equal(account.uuid, ACCOUNT_UUID);
  assert.equal(client.accountUuid, ACCOUNT_UUID);
  assert.ok(client.key);
  const login = level.requests.find((r) => r.path === '/v2/login');
  assert.equal(login.body.password, loginValue('correct horse'), 'never the plain password');
});

test('the client logs in again when the saved token is refused', async () => {
  const level = createFakeLevel();
  const client = clientFor(level, { token: 'expired' });
  await client.getAccount();
  assert.deepEqual(
    level.requests.map((r) => r.path),
    ['/v2/account/get', '/v2/login', '/v2/account/get'],
  );
});

test('wrong credentials are an auth error', async () => {
  const level = createFakeLevel();
  await assert.rejects(clientFor(level, { password: 'nope' }).getAccount(), LevelAuthError);
});

test('a 202 login asks for a code; the confirmed code gives the session', async () => {
  const level = createFakeLevel({ twoFactor: true });
  const client = clientFor(level);
  await assert.rejects(client.login(), LevelTwoFactorRequired);
  assert.equal(client.token, 'pre-2fa');
  await client.sendOtp('phone');
  assert.deepEqual(level.otpMethods, ['phone']);
  await assert.rejects(client.confirmOtp('000000'), /HTTP 400/);
  await client.confirmOtp('123456');
  assert.equal(client.token, 'token-1');
  await client.getAccount();
});

test('operate sends a signed command and waits for the lock answer', async () => {
  const level = createFakeLevel();
  const client = clientFor(level);
  await client.getAccount();
  const response = await client.operate(FRONT_DOOR, false);
  assert.equal(response.boltState, BOLT_STATE.UNLOCKED);
  assert.equal(response.result, 0);
  const [command] = level.commands;
  assert.equal(command.valid, true, 'signed with the account key');
  assert.equal(command.opcode, 54);
  assert.deepEqual(command.payload, [0, 11], 'unlock, source remote');
  assert.equal(command.sender, ACCOUNT_UUID.replace(/-/g, ''));
  assert.ok(Math.abs(command.levelTime - level.levelNow()) <= 2);
  assert.equal(
    level.requests.filter((r) => r.path === '/v1/bridge/receive').length,
    2,
    'polled while in progress',
  );
});

test('a transport failure is an unknown outcome, never retried', async () => {
  const level = createFakeLevel();
  const client = clientFor(level);
  await client.getAccount();
  level.nextTransportState = 'timeout';
  await assert.rejects(client.operate(FRONT_DOOR, true), LevelCommandError);
  assert.equal(level.commands.length, 1, 'sent once');
  // The queue survives the failure.
  assert.equal((await client.operate(FRONT_DOOR, true)).boltState, BOLT_STATE.LOCKED);
});

test('a lock that never answers times out', async (t) => {
  const level = createFakeLevel();
  level.pendingPolls = Infinity;
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const client = clientFor(level, {
    sleep: async (ms) => {
      now += ms;
    },
  });
  await client.getAccount();
  await assert.rejects(client.operate(FRONT_DOOR, true), /Timed out/);
});

test('a cloud that cannot be reached is an API error', async () => {
  const level = createFakeLevel();
  level.down = true;
  await assert.rejects(clientFor(level).getAccount(), /fetch failed/);
});
