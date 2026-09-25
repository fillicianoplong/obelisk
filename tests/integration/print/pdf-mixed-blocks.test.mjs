import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const pdftotext = spawnSync('which', ['pdftotext']).status === 0;

test('PDF export keeps paragraph text for table, drawing, and diagram blocks', {
  skip: !pdftotext,
  timeout: 90_000,
}, () => {
  const runner = path.join(repoRoot, 'tests', 'integration', 'print', 'pdf-mixed-blocks-runner.mjs');
  const result = spawnSync(process.execPath, [runner], { stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  if (result.status !== 0) {
    throw new Error(`pdf-mixed-blocks-runner exited ${result.status}`);
  }
});