'use strict';
// Shared crypto primitives for zoth-web3-app (audit #162).
// Extracted from main.js so plain `node --test` can pin them without Electron.
const crypto = require('crypto');

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function encodeBase58(buffer) {
  // Base-256 (little-endian digit array) -> base-58. Starts EMPTY: a
  // pre-seeded [0] would emit a phantom '1' for all-zero input (audit
  // #162 — a leading-zero Solana pubkey would display a wrong address).
  const digits = [];
  for (let i = 0; i < buffer.length; i++) {
    let carry = buffer[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] * 256;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  let out = '';
  for (let i = 0; i < buffer.length && buffer[i] === 0; i++) out += '1';
  for (let i = digits.length - 1; i >= 0; i--) out += ALPHABET[digits[i]];
  return out;
}

// Keccak-256 (Ethereum flavor: 0x01 domain suffix, NOT NIST SHA3-256's 0x06).
// Reference: FIPS 202 Keccak-f[1600], rate 1088, capacity 512, suffix 0x01.
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an,
  0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an,
  0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n,
  0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const RHO = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];
const M64 = (1n << 64n) - 1n;
function rotl64(x, n) {
  const s = BigInt(n) % 64n;
  if (s === 0n) return x & M64;
  return ((x << s) | (x >> (64n - s))) & M64;
}
function keccakF1600(st) {
  for (let round = 0; round < 24; round++) {
    const C = [];
    for (let x = 0; x < 5; x++) {
      C[x] = (st[x][0] ^ st[x][1] ^ st[x][2] ^ st[x][3] ^ st[x][4]) & M64;
    }
    const D = [];
    for (let x = 0; x < 5; x++) {
      D[x] = (C[(x + 4) % 5] ^ rotl64(C[(x + 1) % 5], 1)) & M64;
    }
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) st[x][y] = (st[x][y] ^ D[x]) & M64;
    }
    const B = Array.from({ length: 5 }, () => new Array(5).fill(0n));
    for (let px = 0; px < 5; px++) {
      for (let py = 0; py < 5; py++) {
        const nx = py;
        const ny = (2 * px + 3 * py) % 5;
        B[nx][ny] = rotl64(st[px][py], RHO[px][py]);
      }
    }
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 5; y++) {
        st[x][y] = (B[x][y] ^ ((~B[(x + 1) % 5][y]) & B[(x + 2) % 5][y])) & M64;
      }
    }
    st[0][0] = (st[0][0] ^ RC[round]) & M64;
  }
}
function keccak256(message) {
  const msg = Buffer.isBuffer(message) ? message : Buffer.from(message);
  const rate = 136; // bytes (1088 bits)
  const st = Array.from({ length: 5 }, () => new Array(5).fill(0n));
  const padded = Buffer.concat([msg, Buffer.from([0x01])]);
  const zeros = (rate - (padded.length % rate)) % rate;
  const body = Buffer.concat([padded, Buffer.alloc(zeros, 0)]);
  body[body.length - 1] |= 0x80;
  for (let off = 0; off < body.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      const x = i % 5, y = Math.floor(i / 5) % 5;
      st[x][y] = (st[x][y] ^ body.readBigUInt64LE(off + i * 8)) & M64;
    }
    keccakF1600(st);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) {
    const x = i % 5, y = Math.floor(i / 5) % 5;
    out.writeBigUInt64LE(st[x][y] & M64, i * 8);
  }
  return out;
}

// Correct EVM derivation: secp256k1 pubkey -> keccak256(uncompressed[1:])
// -> last 20 bytes. Never sha256(privkey): that yields an address no
// standard wallet can ever spend from.
function evmAddressFromPrivateKey(privBuf) {
  const ecdh = crypto.createECDH('secp256k1');
  ecdh.setPrivateKey(privBuf);
  const pub = ecdh.getPublicKey(null, 'uncompressed'); // 0x04 || X || Y
  const hash = keccak256(pub.subarray(1));
  return '0x' + hash.subarray(-20).toString('hex');
}

module.exports = { encodeBase58, keccak256, evmAddressFromPrivateKey };
