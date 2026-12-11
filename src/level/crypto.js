// -----------------------------------------------------------------------------
// Cryptography and binary protocol of the Level cloud.
//
// The Level cloud API is undocumented: this follows the reverse-engineering
// notes of the Home Assistant "Level Lock Cloud" integration
// (https://github.com/dustyman145/ha-level-lock-cloud, docs/api/). Three
// pieces matter here:
//   - the login and blob-key values derived from the password (102 rounds of
//     SHA-256 over password + salt);
//   - the account signing key: a secp256k1 private key stored in the account,
//     encrypted with ChaCha20 under a key only the password unwraps;
//   - the firmware command packets, signed with that key and relayed to the
//     lock by its Level Connect bridge.
// Only `node:crypto` is used: no extra runtime dependency.
// -----------------------------------------------------------------------------

import crypto from 'node:crypto';

const LOGIN_SALT = 'CFF33588-AC1D-4F77-943B-728CF61FCC1B';
const BLOB_SALT = 'C0771591-BE41-4E22-8C89-D4521D9538B4';
const HASH_ROUNDS = 102;

// Command timestamps count seconds from 2016-06-23T00:00:00Z.
export const LEVEL_EPOCH = 1466640000;
const PROTOCOL_VERSION = 0x01;

export const OPCODE = {
  BOLT_OPERATE_V3: 54,
};

// Operation source written in our own commands: REMOTE (through the cloud).
const SOURCE_REMOTE = 11;

export class LevelCryptoError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LevelCryptoError';
  }
}

export class LevelProtocolError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LevelProtocolError';
  }
}

function iteratedSha256(password, salt) {
  let value = Buffer.concat([Buffer.from(password, 'utf8'), Buffer.from(salt, 'ascii')]);
  for (let i = 0; i < HASH_ROUNDS; i += 1) {
    value = crypto.createHash('sha256').update(value).digest();
  }
  return value;
}

/** Value sent as `password` to /v2/login: the plain password never leaves. */
export function loginValue(password) {
  return iteratedSha256(password, LOGIN_SALT).toString('base64');
}

/** Key that unwraps the account blob key. */
export function blobPasswordKey(password) {
  return iteratedSha256(password, BLOB_SALT);
}

/** Value sent as `hash` to /v1/2fa/confirm: the raw code is never sent. */
export function otpHash(code) {
  return crypto.createHash('sha256').update(String(code).trim(), 'utf8').digest('hex').slice(0, 12);
}

/**
 * ChaCha20 (RFC 8439), initial block counter 0. Encryption and decryption are
 * the same operation. OpenSSL takes a 16-byte IV: the little-endian counter,
 * then the 12-byte nonce.
 */
export function chacha20(key, nonce, data) {
  if (key.length !== 32 || nonce.length !== 12) {
    throw new LevelCryptoError('Unexpected key or nonce length');
  }
  const iv = Buffer.concat([Buffer.alloc(4), nonce]);
  const cipher = crypto.createCipheriv('chacha20', key, iv);
  return Buffer.concat([cipher.update(data), cipher.final()]);
}

// The app stores the wrapped blob key in hex (24 / 64 characters) or, for
// older accounts, in Base64: the length tells which.
function decodeWrapped(text, hexLength) {
  return text.length === hexLength ? Buffer.from(text, 'hex') : Buffer.from(text, 'base64');
}

// --- Minimal BSON reader: the decrypted blob is { privateKey: [32 ints] } ----

function readBsonDocument(data, start) {
  const size = data.readInt32LE(start);
  const end = start + size;
  let pos = start + 4;
  const out = {};
  while (pos < end - 1) {
    const kind = data[pos];
    pos += 1;
    const keyEnd = data.indexOf(0, pos);
    if (keyEnd < 0) {
      throw new LevelCryptoError('Malformed BSON key');
    }
    const key = data.toString('utf8', pos, keyEnd);
    pos = keyEnd + 1;
    let value;
    switch (kind) {
      case 0x10: // int32
        value = data.readInt32LE(pos);
        pos += 4;
        break;
      case 0x12: // int64
      case 0x09: // datetime
      case 0x11: // timestamp
        value = Number(data.readBigInt64LE(pos));
        pos += 8;
        break;
      case 0x01: // double
        value = data.readDoubleLE(pos);
        pos += 8;
        break;
      case 0x02: {
        // string
        const length = data.readInt32LE(pos);
        value = data.toString('utf8', pos + 4, pos + 4 + length - 1);
        pos += 4 + length;
        break;
      }
      case 0x03: // document
      case 0x04: {
        // array (a document keyed "0", "1"...)
        const sub = readBsonDocument(data, pos);
        value = kind === 0x04 ? Object.values(sub.value) : sub.value;
        pos += sub.size;
        break;
      }
      case 0x05: {
        // binary
        const length = data.readInt32LE(pos);
        value = data.subarray(pos + 5, pos + 5 + length);
        pos += 5 + length;
        break;
      }
      case 0x08: // boolean
        value = data[pos] !== 0;
        pos += 1;
        break;
      case 0x0a: // null
        value = null;
        break;
      default:
        throw new LevelCryptoError(`Unsupported BSON type 0x${kind.toString(16)}`);
    }
    out[key] = value;
  }
  return { value: out, size };
}

export function readBson(data) {
  return readBsonDocument(data, 0).value;
}

// --- Account signing key -----------------------------------------------------

/** Build a secp256k1 KeyObject from the 32-byte private scalar. */
export function privateKeyFromScalar(scalar) {
  const ecdh = crypto.createECDH('secp256k1');
  ecdh.setPrivateKey(scalar);
  const pub = ecdh.getPublicKey(null, 'uncompressed');
  return crypto.createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'secp256k1',
      d: scalar.toString('base64url'),
      x: pub.subarray(1, 33).toString('base64url'),
      y: pub.subarray(33, 65).toString('base64url'),
    },
  });
}

// The blob signature is raw r‖s; each half may be shorter than 32 bytes.
function toP1363(signature) {
  const half = signature.length / 2;
  if (!Number.isInteger(half) || half === 0 || half > 32) {
    throw new LevelCryptoError('Malformed blob signature');
  }
  const pad = (part) => Buffer.concat([Buffer.alloc(32 - part.length), part]);
  return Buffer.concat([pad(signature.subarray(0, half)), pad(signature.subarray(half))]);
}

/**
 * Decrypt and verify the account signing key. A wrong password unwraps a
 * garbage key, which the blob signature check (ECDSA secp256k1 + SHA-512 over
 * the encrypted bytes) refuses.
 */
export function accountPrivateKey(account, password) {
  try {
    const entry = (account.encryptedBlobKeys ?? []).find((e) => e?.name === 'password');
    if (!entry) {
      throw new LevelCryptoError('No password-wrapped key in the account');
    }
    const blobKey = chacha20(
      blobPasswordKey(password),
      decodeWrapped(entry.nonce, 24),
      decodeWrapped(entry.value, 64),
    );
    const blob = account.blob ?? {};
    const encrypted = Buffer.from(blob.value, 'hex');
    const document = readBson(chacha20(blobKey, Buffer.from(blob.nonce, 'hex'), encrypted));
    const raw = document.privateKey;
    // The app serializes Java signed bytes: normalize with & 0xff.
    const scalar = Buffer.isBuffer(raw) ? raw : Buffer.from((raw ?? []).map((b) => b & 0xff));
    if (scalar.length !== 32) {
      throw new LevelCryptoError('Unexpected private key length');
    }
    const key = privateKeyFromScalar(scalar);
    const valid = crypto.verify(
      'sha512',
      encrypted,
      { key: crypto.createPublicKey(key), dsaEncoding: 'ieee-p1363' },
      toP1363(Buffer.from(blob.sign, 'hex')),
    );
    if (!valid) {
      throw new LevelCryptoError('Account key signature check failed (wrong password?)');
    }
    return key;
  } catch (err) {
    if (err instanceof LevelCryptoError) {
      throw err;
    }
    // A wrong password often unwraps a blob that is not even valid BSON.
    throw new LevelCryptoError(`Cannot decrypt the account key (wrong password?): ${err.message}`);
  }
}

// --- Firmware commands -------------------------------------------------------

export function uuidBytes(uuid) {
  const hex = String(uuid).replace(/-/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) {
    throw new LevelProtocolError(`Invalid UUID: ${uuid}`);
  }
  return Buffer.from(hex, 'hex');
}

/**
 * Build and sign a command packet: signature (64 B, r‖s of ECDSA secp256k1 +
 * SHA-256 over the rest) | version | sender UUID | timestamp (LE, Level
 * epoch) | target UUID | opcode | payload.
 */
export function buildCommand({ key, sender, target, opcode, payload, unixSeconds }) {
  const timestamp = Buffer.alloc(4);
  const now = Math.floor(unixSeconds ?? Date.now() / 1000);
  timestamp.writeUInt32LE(now - LEVEL_EPOCH);
  const body = Buffer.concat([
    Buffer.from([PROTOCOL_VERSION]),
    uuidBytes(sender),
    timestamp,
    uuidBytes(target),
    Buffer.from([opcode]),
    payload,
  ]);
  const signature = crypto.sign('sha256', body, { key, dsaEncoding: 'ieee-p1363' });
  return Buffer.concat([signature, body]);
}

/** Payload of BoltControllerOperateV3: operation (1 lock, 0 unlock), source. */
export function operatePayload(lock) {
  return Buffer.from([lock ? 1 : 0, SOURCE_REMOTE]);
}

/** Parse the 27-byte BoltControllerOperateV3 response. */
export function parseOperationResponse(payload) {
  if (payload.length !== 27) {
    throw new LevelProtocolError(`Unexpected operation response length ${payload.length}`);
  }
  return {
    boltState: payload[0],
    result: payload[1],
    // Plain Unix seconds here, unlike the command timestamps.
    timestamp: payload.readUInt32LE(22),
  };
}
