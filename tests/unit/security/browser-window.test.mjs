import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('print uses the hardened BrowserWindow helper', async () => {
  const printWindow = await readFile(path.join(root, 'src/main/print/window.ts'), 'utf8');
  const hardened = await readFile(path.join(root, 'src/main/security/browser-window.ts'), 'utf8');

  assert.match(printWindow, /createHardenedBrowserWindow\(/);
  assert.match(printWindow, /assignStyleNonce\(/);
  assert.match(hardened, /secureWebPreferences/);
  assert.match(hardened, /attachContentsGuards/);
  assert.equal(hardened.includes('nodeIntegration: true'), false);
});