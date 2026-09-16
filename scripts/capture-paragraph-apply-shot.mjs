import { mkdir, writeFile } from 'node:fs/promises';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  debuggerTargets,
  electronBinary,
  evaluate,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../tests/integration/electron-launch.mjs';
import {
  applyParagraphDialogCenterToSelection,
  openFormatParagraphDialog,
  paragraphDomState,
  selectBlockRangeWithGutter,
  typeParagraphLines,
} from '../tests/integration/editor/cdp-editor.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = '/opt/cursor/artifacts';
const dialogName = 'paragraph-dialog-apply-three-blocks-1280x800.png';
const afterName = 'paragraph-dialog-apply-three-blocks-after-ok-1280x800.png';

const LINES = [
  'We met with the client on Tuesday to walk through the revised scope.',
  'The engineering team committed to a staged rollout beginning next month.',
  'Budget remains within the approved range after the tooling adjustment.',
  'Legal asked for one more pass on the data-processing addendum.',
  'Everyone agreed to reconvene after the pilot ends.',
];

async function launchSession() {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-paragraph-apply-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    env: { ELECTRON_DISABLE_GPU: '1' },
    cwd: repoRoot,
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (!page) {
          return null;
        }
        session.client = openCdp(page.webSocketDebuggerUrl);
        return evaluate(session.client, `(() => {
          const editor = document.querySelector('[data-region="page-editor"]');
          return Boolean(editor?.editorCommands && document.documentElement.dataset.shellCommands === 'ready');
        })()`);
      }, 20_000);
    },
  });
  return { session, client: session.client };
}

async function waitForDialog(client) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const ready = await evaluate(client, `(() => {
      const form = document.querySelector('[data-paragraph-dialog]');
      const apply = form?.querySelector('.paragraph-dialog-apply-block');
      return Boolean(form && apply);
    })()`);
    if (ready) {
      return;
    }
    await sleep(50);
  }
  throw new Error('dialog not ready with Apply to and three selected blocks');
}

async function assertThreeBlocksSelected(client) {
  const state = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const count = editor?.editorCommands?.selectedBlockCount?.() ?? 0;
    const selectedNodes = [...editor.querySelectorAll(':scope > .block-is-selected, :scope > [data-block-selected="true"]')];
    const ps = [...editor.querySelectorAll(':scope > p')];
    return { count, decorated: selectedNodes.length, paragraphs: ps.length };
  })()`);
  if (state.count !== 3 || state.paragraphs !== 5) {
    throw new Error(`selection mismatch: ${JSON.stringify(state)}`);
  }
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const { session, client } = await launchSession();
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate(client, `document.documentElement.setAttribute('data-theme', 'light')`);
  await sleep(80);
  await typeParagraphLines(client, LINES);
  const before = await paragraphDomState(client);
  if (before.editorParagraphs !== 5) {
    throw new Error(`expected 5 paragraphs, got ${before.editorParagraphs}`);
  }
  await selectBlockRangeWithGutter(client, 1, 3);
  await assertThreeBlocksSelected(client);
  await openFormatParagraphDialog(client);
  await waitForDialog(client);
  const dialogState = await paragraphDomState(client);
  console.log('dialog open', dialogState);
  const captured = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(outDir, dialogName), Buffer.from(captured.data, 'base64'));

  await applyParagraphDialogCenterToSelection(client);
  const after = await paragraphDomState(client);
  const centerOk = after.aligns[1] === 'center' && after.aligns[2] === 'center' && after.aligns[3] === 'center';
  const outerLeft = (after.aligns[0] === 'left' || after.aligns[0] === null) && (after.aligns[4] === 'left' || after.aligns[4] === null);
  if (!centerOk || !outerLeft) {
    throw new Error(`alignment mismatch after OK: ${JSON.stringify(after.aligns)}`);
  }
  const afterShot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(outDir, afterName), Buffer.from(afterShot.data, 'base64'));

  session.client?.close();
  session.child?.kill();
  console.log(JSON.stringify({
    dialog: path.join(outDir, dialogName),
    afterOk: path.join(outDir, afterName),
    aligns: after.aligns,
  }));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});