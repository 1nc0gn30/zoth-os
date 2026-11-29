import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const { encodeBase58, keccak256, evmAddressFromPrivateKey } = require('../crypto-util.js');

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('keccak-256 matches FIPS 202 reference vectors', () => {
  assert.equal(
    keccak256(Buffer.alloc(0)).toString('hex'),
    'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470'
  );
  assert.equal(
    keccak256(Buffer.from('abc')).toString('hex'),
    '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45'
  );
});

test('EVM derivation is secp256k1+keccak (never sha256(privkey))', () => {
  const priv = crypto.randomBytes(32);
  const a1 = evmAddressFromPrivateKey(priv);
  assert.match(a1, /^0x[0-9a-f]{40}$/);
  // Deterministic per key, distinct per key.
  assert.equal(evmAddressFromPrivateKey(priv), a1);
  const a2 = evmAddressFromPrivateKey(crypto.randomBytes(32));
  assert.notEqual(a1, a2);
  // Independent re-derivation agrees.
  const ecdh = crypto.createECDH('secp256k1');
  ecdh.setPrivateKey(priv);
  const ref = '0x' + keccak256(ecdh.getPublicKey(null, 'uncompressed').subarray(1)).subarray(-20).toString('hex');
  assert.equal(a1, ref);
});

test('encodeBase58 alphabet and zero-byte handling (no phantom digit)', () => {
  assert.equal(encodeBase58(Buffer.from([0])), '1');
  assert.equal(encodeBase58(Buffer.from([0, 0])), '11');
  assert.equal(encodeBase58(Buffer.alloc(32, 0)), '1'.repeat(32));
  assert.equal(encodeBase58(Buffer.from([0, 0, 1])), '112');
  assert.equal(encodeBase58(Buffer.from('abc')), 'ZiCa');
  const out = encodeBase58(crypto.randomBytes(32));
  assert.match(out, /^[1-9A-HJ-NP-Za-km-z]+$/);
});

test('main.js hardening pins', () => {
  const main = read('main.js');
  assert.match(main, /webSecurity:\s*true/);
  assert.doesNotMatch(main, /webSecurity:\s*false/);
  assert.doesNotMatch(main, /createHash\('sha256'\)\.update\(privBuf\)/);
  assert.ok(main.includes('./crypto-util.js'));
  assert.ok(main.includes('mode: 0o600'), 'keypair file must be 0600');
  assert.ok(main.includes('0o700'), 'solana dir must be 0700');
  assert.ok(main.includes('generateKeypair') || main.includes('generate-keypair') || main.includes('keypair'));
});

test('zero inline handlers — data-action delegation in UI', () => {
  for (const f of ['index.html', 'app.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /<[a-zA-Z][^>]*\sonclick\s*=/, `${f} must not use inline handlers`);
  }
  const html = read('index.html');
  for (const action of ['tab', 'runcmd', 'genkey', 'copy-field', 'save-key', 'contract-call']) {
    assert.ok(html.includes(`data-action="${action}"`), `index.html missing ${action}`);
  }
  const js = read('app.js');
  assert.ok(js.includes("addEventListener('click'"));
  assert.ok(js.includes('function escapeHtml'));
  for (const slot of ['escapeHtml(a.name)', 'escapeHtml(n.name)', 'escapeHtml(n.url)',
    'escapeHtml(n.info)']) {
    assert.ok(js.includes(slot), `unescaped UI slot: ${slot}`);
  }
});
