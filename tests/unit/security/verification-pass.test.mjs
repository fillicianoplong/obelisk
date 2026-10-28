import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  generateHostileFixtures,
  hostileRows,
  pendingText,
} from '../../../scripts/make-hostile-fixtures/generate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** AC-20 needs a packaged session under packet capture; keep that manual. */
export const AC_20_PACKET_CAPTURE_MANUAL =
  'AC-20: full session with spelling, equation, exports, no network — packet capture on packaged Windows build.';

const AUTOMATED_SECURITY_TESTS = [
  'tests/integration/hostile.test.mjs',
  'tests/integration/editor/formula-hostile.test.mjs',
  'tests/integration/editor/text-as-markup.test.mjs',
  'tests/integration/security/window-baseline.test.mjs',
  'tests/integration/security/csp-surfaces.test.mjs',
  'tests/integration/security/print-window.test.mjs',
  'tests/unit/security/baseline.test.mjs',
  'tests/unit/security/csp.test.mjs',
  'tests/unit/security/links.test.mjs',
  'tests/unit/security/browser-window.test.mjs',
  'tests/unit/clipboard/paste-sanitizer.test.mjs',
  'tests/unit/formula/render.test.mjs',
];

test('OBL-76 lists the headless checks that cover AC-03 and link or paste safety', async () => {
  for (const relative of AUTOMATED_SECURITY_TESTS) {
    await access(path.join(root, relative));
  }
  assert.match(AC_20_PACKET_CAPTURE_MANUAL, /AC-20/);
});

test('every hostile sample H-01 to H-32 is built and has a checker or a recorded pending issue', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-verify-hostile-'));
  try {
    const { cases } = await generateHostileFixtures(directory, root);
    const rows = hostileRows(await readFile(path.join(root, 'docs/ARCHITECTURE.md'), 'utf8'));
    assert.deepEqual(
      rows.map((row) => row.id),
      Array.from({ length: 32 }, (_, index) => `H-${String(index + 1).padStart(2, '0')}`),
    );
    for (const row of rows) {
      const group = cases.filter((item) => item.id === row.id);
      assert.ok(group.length > 0, row.id);
      for (const item of group) {
        assert.equal(item.sample, row.sample, item.key);
        if (item.pending.length > 0) {
          assert.equal(item.check, null, item.key);
          assert.match(pendingText(item.pending), /^pending #\d+ /, item.key);
        } else {
          assert.ok(item.check, item.key);
        }
      }
    }
    const unchecked = cases.filter((item) => item.pending.length === 0 && !item.check);
    assert.deepEqual(unchecked, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});