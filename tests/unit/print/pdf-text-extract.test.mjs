import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import test from 'node:test';
import { extractPdfText } from './pdf-bytes.mjs';

test('extractPdfText reads literal parens and hex strings', () => {
  const text = extractPdfText(Buffer.from('(ROW0) blah <524F573132>'));
  assert.ok(text.includes('ROW0'));
  assert.ok(text.includes('ROW12'));
});

test('extractPdfText decodes ToUnicode bfchar utf-16be targets', () => {
  const pdf = 'beginbfchar\n<0003> <0052>\nendbfchar';
  const text = extractPdfText(Buffer.from(pdf, 'latin1'));
  assert.ok(text.includes('R'));
});

test('extractPdfText inflates FlateDecode streams', () => {
  const payload = 'BT (ROW29) Tj ET';
  const compressed = zlib.deflateSync(Buffer.from(payload, 'latin1'));
  const pdf = `1 0 obj
<< /Length ${compressed.length} /Filter /FlateDecode >>
stream
${compressed.toString('latin1')}
endstream
endobj
`;
  const text = extractPdfText(Buffer.from(pdf, 'latin1'));
  assert.ok(text.includes('ROW29'));
});