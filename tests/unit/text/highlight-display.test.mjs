import assert from 'node:assert/strict';
import test from 'node:test';

const moduleUrl = new URL('../../../src/shared/text/highlight-display.ts', import.meta.url);

test('dark highlight display darkens bright swatches toward warm ink', async () => {
  const { highlightDisplayColorDark } = await import(moduleUrl.href);

  assert.equal(highlightDisplayColorDark('#1b2838'), '#1b2838');
  assert.equal(highlightDisplayColorDark('#FACC15'), '#685107');
  assert.equal(highlightDisplayColorDark('#f3e3a1'), '#665835');
  assert.equal(highlightDisplayColorDark('#4ADE80'), '#2e572a');
  assert.notEqual(highlightDisplayColorDark('#FB923C'), '#fb923c');
});

test('light theme leaves stored color unchanged', async () => {
  const { highlightDisplayColor } = await import(moduleUrl.href);
  assert.equal(highlightDisplayColor('#FACC15', false), '#facc15');
  assert.equal(highlightDisplayColor('#FACC15', true), '#685107');
});