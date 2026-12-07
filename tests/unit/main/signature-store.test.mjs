import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseSignatureIndexText } from '../../../dist/main/signatures/index-file.js';
import { ENCRYPTION_UNAVAILABLE_MESSAGE, SAVED_SIGNATURE_MAX } from '../../../dist/main/signatures/constants.js';

const storeUrl = pathToFileURL(path.resolve('dist/main/signatures/index.js')).href;

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function mockCrypto(enabled, plainByCipher = new Map(), cipherByPlain = new Map()) {
  return {
    isEncryptionAvailable() {
      return enabled;
    },
    async encryptStringAsync(plain) {
      if (!enabled) {
        throw new Error('Encryption is unavailable.');
      }
      const key = createHash('sha256').update(plain, 'utf8').digest('hex');
      const cipher = Buffer.from(key, 'utf8');
      cipherByPlain.set(plain, cipher);
      plainByCipher.set(key, plain);
      return cipher;
    },
    async decryptStringAsync(cipher) {
      const plain = plainByCipher.get(cipher.toString('utf8'));
      if (plain === undefined) {
        throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptStringAsync.');
      }
      return { result: plain, shouldReEncrypt: false };
    },
  };
}

test('saved signatures stay unavailable when encryption is unavailable', async () => {
  const { signatureStore, setSignatureCryptoForTests, clearSignatureStoreCache } = await import(storeUrl);
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-sig-'));
  setSignatureCryptoForTests(mockCrypto(false));
  clearSignatureStoreCache();
  const store = signatureStore(directory);
  const list = await store.list();
  assert.equal(list.status, 'unavailable');
  const saved = await store.save({ name: 'Ada', png: PNG_BASE64 });
  assert.equal(saved.status, 'unavailable');
  setSignatureCryptoForTests(null);
});

test('a saved signature round-trips encrypted on disk', async () => {
  const { signatureStore, setSignatureCryptoForTests, clearSignatureStoreCache } = await import(storeUrl);
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-sig-ok-'));
  const plainByCipher = new Map();
  const cipherByPlain = new Map();
  setSignatureCryptoForTests(mockCrypto(true, plainByCipher, cipherByPlain));
  clearSignatureStoreCache();
  const store = signatureStore(directory);
  const saved = await store.save({ name: 'Work', png: PNG_BASE64 });
  assert.equal(saved.status, 'ok');
  const file = path.join(directory, 'signatures', `${saved.id}.sig`);
  const bytes = await readFile(file);
  assert.equal(bytes.includes(Buffer.from(PNG_BASE64, 'utf8')), false);
  const listed = await store.list();
  assert.equal(listed.status, 'ok');
  assert.deepEqual(listed.signatures, [{ id: saved.id, name: 'Work' }]);
  const got = await store.get({ id: saved.id });
  assert.equal(got.status, 'ok');
  assert.equal(got.png, PNG_BASE64);
  setSignatureCryptoForTests(null);
});

test('saved signatures refuse an eleventh entry', async () => {
  const { signatureStore, setSignatureCryptoForTests, clearSignatureStoreCache } = await import(storeUrl);
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-sig-limit-'));
  setSignatureCryptoForTests(mockCrypto(true));
  clearSignatureStoreCache();
  const store = signatureStore(directory);
  for (let index = 0; index < SAVED_SIGNATURE_MAX; index += 1) {
    const saved = await store.save({ name: `Sig ${index}`, png: PNG_BASE64 });
    assert.equal(saved.status, 'ok', `save ${index}`);
  }
  const extra = await store.save({ name: 'One too many', png: PNG_BASE64 });
  assert.equal(extra.status, 'limitReached');
  setSignatureCryptoForTests(null);
});

test('unavailable safeStorage uses the documented message', async () => {
  const { signatureStore, setSignatureCryptoForTests, clearSignatureStoreCache } = await import(storeUrl);
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-sig-msg-'));
  setSignatureCryptoForTests(mockCrypto(false));
  clearSignatureStoreCache();
  const store = signatureStore(directory);
  const list = await store.list();
  assert.equal(list.status, 'unavailable');
  assert.equal(list.message, ENCRYPTION_UNAVAILABLE_MESSAGE);
  setSignatureCryptoForTests(null);
});

test('a damaged signature index defaults without deleting files', async () => {
  const { signatureStore, setSignatureCryptoForTests, clearSignatureStoreCache } = await import(storeUrl);
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-sig-index-'));
  const signaturesDir = path.join(directory, 'signatures');
  await mkdir(signaturesDir, { recursive: true });
  await writeFile(path.join(signaturesDir, 'index.json'), '{ not json');
  const parsed = parseSignatureIndexText('{ not json');
  assert.deepEqual(parsed.order, []);
  setSignatureCryptoForTests(mockCrypto(true));
  clearSignatureStoreCache();
  const store = signatureStore(directory);
  const saved = await store.save({ name: 'Fresh', png: PNG_BASE64 });
  assert.equal(saved.status, 'ok');
  assert.equal((await store.list()).signatures.length, 1);
  setSignatureCryptoForTests(null);
});