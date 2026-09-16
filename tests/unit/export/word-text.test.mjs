import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeWordText } from '../../../dist/main/export/word/text.js';

const CONTROLS = String.fromCharCode(0, 1, 8, 11, 12, 14, 31, 127);
const SURROGATES = `H${String.fromCharCode(0xd800)}L${String.fromCharCode(0xdc00)}`;

test('sanitizeWordText strips XML-illegal control characters but keeps tab and line breaks', () => {
  const cleaned = sanitizeWordText(`ok${CONTROLS}\t\n\r`);
  assert.equal(cleaned.includes('\u0000'), false);
  assert.equal(cleaned.includes('\t'), true);
  assert.equal(cleaned.includes('\n'), true);
  assert.match(cleaned, /^ok/);
});

test('sanitizeWordText replaces unpaired surrogates with U+FFFD', () => {
  const cleaned = sanitizeWordText(SURROGATES);
  assert.equal(cleaned.includes('\uFFFD'), true);
  assert.equal(cleaned.includes(String.fromCharCode(0xd800)), false);
  assert.equal(cleaned.includes(String.fromCharCode(0xdc00)), false);
});

test('sanitizeWordText keeps well-formed surrogate pairs', () => {
  const pair = `\u{1F600}`;
  assert.equal(sanitizeWordText(pair), pair);
});