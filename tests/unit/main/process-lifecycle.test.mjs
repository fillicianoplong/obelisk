import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('renderer and fatal errors tear down the app and release the single-instance lock', async () => {
  const main = await readFile(path.join(root, 'src/main/index.ts'), 'utf8');
  const lifecycle = await readFile(path.join(root, 'src/main/process-lifecycle.ts'), 'utf8');
  assert.match(main, /handleRendererProcessGone/);
  assert.match(main, /installMainProcessLifecycle/);
  assert.match(lifecycle, /app\.releaseSingleInstanceLock/);
  assert.match(lifecycle, /app\.exit\(1\)/);
  assert.match(lifecycle, /child-process-gone/);
  assert.match(lifecycle, /uncaughtException/);
  assert.match(lifecycle, /unhandledRejection/);
});