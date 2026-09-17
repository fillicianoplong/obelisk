import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LETTER_HEIGHT_TWIPS,
  LETTER_WIDTH_TWIPS,
} from '../../../dist/main/export/word/index.js';
import { pageTwipsFromDocument, sectionMargins } from '../../../dist/main/export/word/layout.js';

test('Word export uses Letter page size twips', () => {
  assert.equal(LETTER_WIDTH_TWIPS, 12240);
  assert.equal(LETTER_HEIGHT_TWIPS, 15840);
});

test('section margins follow the document page setup in twips', () => {
  const page = pageTwipsFromDocument({
    paper: 'letter',
    orientation: 'portrait',
    margins: { top: 1, right: 1.25, bottom: 1, left: 1 },
  });
  const margins = sectionMargins(page);
  assert.equal(margins.top, 1440);
  assert.equal(margins.left, 1440);
  assert.equal(margins.right, 1800);
});