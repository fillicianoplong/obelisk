import assert from 'node:assert/strict';
import test from 'node:test';
import { mathmlToOmml } from '../../../dist/main/export/word/omml/convert.js';
import { mathParagraphChild } from '../../../dist/main/export/word/omml/insert.js';
import { FRAC_AB_PLUS_C_MATHML } from '../../../scripts/fixtures/word-export-sample.mjs';

test('mathmlToOmml emits a fraction inside Office Math', () => {
  const omml = mathmlToOmml(FRAC_AB_PLUS_C_MATHML, true);
  assert.match(omml, /m:oMath/);
  assert.match(omml, /m:f/);
  assert.match(omml, /m:oMathPara/);
  const child = mathParagraphChild(omml);
  assert.ok(child);
});