import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluate,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  return document.querySelector('[role="menubar"]') ? true : null;
})()`;

async function launch(port, session) {
  const binary = electronBinary();
  session.child = await launchWithSandboxFallback({
    binary,
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') {
            return null;
          }
          session.client = openCdp(pages[0].webSocketDebuggerUrl);
          return evaluate(session.client, READY);
        },
        20_000,
      );
    },
  });
}

test('settings and about keep the tightened CSP and style nonce', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-csp-surfaces-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    await launch(await freePort(), session);
    const nonce = await evaluate(session.client, 'window.obeliskStyleNonce');
    assert.match(nonce, /^[a-f0-9]{32}$/);

    await evaluate(session.client, `document.getElementById('menu-top-tools')?.click()`);
    await sleep(50);
    await evaluate(session.client, `document.querySelector('[data-item="tools-settings"]')?.click()`);
  await sleep(200);
    const settingsOk = await evaluate(session.client, `(() => {
      const panel = document.querySelector('[data-preferences]:not([data-preferences="loading"])');
      return panel ? panel.querySelector('.preferences-title')?.textContent?.trim() === 'Settings' : false;
    })()`);
    assert.equal(settingsOk, true);

    await evaluate(session.client, `document.getElementById('menu-top-help')?.click()`);
    await sleep(50);
    await evaluate(session.client, `document.querySelector('[data-item="help-about"]')?.click()`);
    await sleep(200);
    const aboutOk = await evaluate(session.client, `(() => {
      return document.querySelector('.about-title')?.textContent?.trim() === 'About Obelisk';
    })()`);
    assert.equal(aboutOk, true);

    const policy = await evaluate(session.client, `(() => {
      const violations = performance.getEntriesByType('securitypolicyviolation');
      return violations.length === 0;
    })()`);
    assert.equal(policy, true);
    assert.equal(await evaluate(session.client, 'window.obeliskStyleNonce === ' + JSON.stringify(nonce)), true);
  } finally {
    await finish();
  }
});