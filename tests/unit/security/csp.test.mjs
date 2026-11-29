import assert from 'node:assert/strict';
import test from 'node:test';
import { contentSecurityPolicy } from '../../../dist/main/security/csp.js';

test('contentSecurityPolicy adds style-src-elem and style-src-attr per nonce', () => {
  const first = contentSecurityPolicy('aaaabbbbccccddddeeeeffffaaaabbbb');
  const second = contentSecurityPolicy('ffffeeeeddddccccbbbbaaaa11112222');
  assert.notEqual(first, second);
  assert.match(first, /style-src-elem app: 'nonce-aaaabbbbccccddddeeeeffffaaaabbbb'/);
  assert.match(first, /style-src-attr 'unsafe-inline'/);
  assert.equal(first.replace("style-src-attr 'unsafe-inline'", '').includes("'unsafe-inline'"), false);
  assert.match(second, /'nonce-ffffeeeeddddccccbbbbaaaa11112222'/);
});