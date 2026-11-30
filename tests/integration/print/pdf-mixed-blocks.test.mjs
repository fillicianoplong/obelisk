import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'path';
import test from 'node:test';
import { electronBinary, repoRoot } from '../electron-launch.mjs';
const pdftotext = spawnSync('which', ['pdftotext']).status === 0;

test('PDF export keeps paragraph text for table, drawing, and diagram blocks', {
  skip: !pdftotext,
  timeout: 90_000,
}, () => {
  const runner = path.join(repoRoot, 'tests', 'integration', 'print', 'pdf-mixed-blocks-runner.mjs');
  const result = spawnSync(electronBinary(), [runner], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1' },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});