import assert from 'node:assert/strict';
import test from 'node:test';
import { bytesToBase64 } from '../../../dist/shared/drawing/flatten.js';

test('bytesToBase64 encodes PNG header', () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
  const encoded = bytesToBase64(png);
  assert.ok(encoded.length > 0);
  assert.equal(atob(encoded).charCodeAt(0), 0x89);
});