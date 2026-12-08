import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { electronBinary, repoRoot } from '../electron-launch.mjs';

const which = spawnSync('which', ['pdftotext', 'pdfinfo'], { encoding: 'utf8' });
const tools = (which.stdout ?? '').trim().split('\n').filter(Boolean);
const ready = tools.length >= 2;

test('OBL-240 all-blocks PDF keeps body text on multiple pages', { skip: !ready, timeout: 90_000 }, () => {
  const runner = path.join(repoRoot, 'tests', 'integration', 'print', 'pdf-all-blocks-runner.mjs');
  const result = spawnSync(electronBinary(), [runner], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});