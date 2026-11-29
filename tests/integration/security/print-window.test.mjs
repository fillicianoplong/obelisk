import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { bindLaunchedApp, electronBinary, launchWithSandboxFallback, waitFor } from '../electron-launch.mjs';

const harness = path.join(path.dirname(fileURLToPath(import.meta.url)), 'print-window-harness.mjs');

function reported(output, prefix) {
  const match = output.match(new RegExp(`${prefix} (\\{.*\\})`));
  assert.ok(match, `missing ${prefix} in output:\n${output}`);
  return JSON.parse(match[1]);
}

test('the print helper window is hardened', { timeout: 45_000 }, async (t) => {
  const binary = electronBinary();
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-print-window-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);

  try {
    session.child = await launchWithSandboxFallback({
      binary,
      args: [harness, `--user-data-dir=${userDataDir}`],
      env: { OBELISK_SECURITY_REPORT: '1' },
      ready(running) {
        return waitFor(
          running,
          () => (running.output.includes('OBELISK_PRINT_WINDOW_OPTIONS') ? true : null),
          20_000,
        );
      },
    });
    const options = reported(session.child.output, 'OBELISK_PRINT_WINDOW_OPTIONS');
    assert.equal(options.contextIsolation, true);
    assert.equal(options.sandbox, true);
    assert.equal(options.nodeIntegration, false);
    assert.equal(options.webviewTag, false);
  } finally {
    await finish();
  }
});