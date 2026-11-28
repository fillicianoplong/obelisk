import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const pagingUrl = new URL('../../../src/renderer/blocks/columns/column-paging.ts', import.meta.url);

test('column chrome mask keeps to page text bands only', async () => {
  const {
    linearMaskForBands,
    shouldApplyShellChromeMask,
    visibleMaskIntervalsFromLinearGradient,
  } = await loadRenderer(pagingUrl);
  const bands = [
    { top: 200, bottom: 900 },
    { top: 1100, bottom: 1800 },
  ];
  const rect = { top: 250, bottom: 1700, height: 1450 };
  const mask = linearMaskForBands(rect, bands);
  const intervals = visibleMaskIntervalsFromLinearGradient(mask);
  assert.equal(intervals.length, 2);
  const gapTop = 900;
  const gapBottom = 1100;
  for (const [startPct, endPct] of intervals) {
    const top = rect.top + (startPct / 100) * rect.height;
    const bottom = rect.top + (endPct / 100) * rect.height;
    assert.ok(
      bottom <= gapTop + 1 || top >= gapBottom - 1,
      `visible chrome band ${top}-${bottom} should not overlap gap ${gapTop}-${gapBottom}`,
    );
  }
});

test('column shell mask applies only when the row spans multiple page bands', async () => {
  const { shouldApplyShellChromeMask } = await loadRenderer(pagingUrl);
  const bands = [
    { top: 200, bottom: 900 },
    { top: 1100, bottom: 1800 },
  ];
  assert.equal(shouldApplyShellChromeMask({ top: 350, bottom: 700 }, bands), false);
  assert.equal(shouldApplyShellChromeMask({ top: 350, bottom: 1200 }, bands), true);
});