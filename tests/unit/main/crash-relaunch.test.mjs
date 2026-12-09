import assert from 'node:assert/strict';
import test from 'node:test';
import {
  crashRelaunchLimits,
  pruneRecentTimestamps,
  relaunchAllowed,
} from '../../../dist/main/crash-relaunch.js';

const { WINDOW_MS, MAX_RELAUNCHES } = crashRelaunchLimits;

test('crash relaunch allows up to two restarts per minute', () => {
  const now = 1_000_000;
  assert.equal(relaunchAllowed([], now), true);
  const first = [now - 5_000];
  assert.equal(relaunchAllowed(first, now), true);
  const capped = [now - 5_000, now - 2_000];
  assert.equal(relaunchAllowed(capped, now), false);
});

test('crash relaunch drops timestamps outside the window', () => {
  const now = WINDOW_MS * 3;
  const pruned = pruneRecentTimestamps([0, now - WINDOW_MS - 1, now - 1_000], now);
  assert.deepEqual(pruned, [now - 1_000]);
  assert.equal(relaunchAllowed(pruned, now), true);
  assert.equal(MAX_RELAUNCHES, 2);
});