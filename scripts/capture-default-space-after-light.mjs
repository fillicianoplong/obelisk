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
  applyParagraphDialogWholeDocumentAfterZero,
  paragraphDomState,
  paragraphPitchMetrics,
  typeParagraphLines,
} from '../tests/integration/editor/cdp-editor.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = '/opt/cursor/artifacts';
const defaultName = 'default-paragraph-space-after-8pt-light-1280x800.png';
const zeroName = 'default-paragraph-space-after-0pt-light-1280x800.png';

const LINES = [
  'Planning memo',
  'The campus interview schedule ships next week once facilities confirms the rooms and both interview panels need overflow space in the east wing lobby for visiting employers.',
  'Career services asked students to upload portfolios.',
  'We will publish the FAQ after legal reviews the privacy wording for students, alumni mentors, and community partners who access the shared career directory each semester.',
  'Alumni panel recordings stay on the shared drive through the semester.',
];

async function main() {
  await mkdir(outDir, { recursive: true });
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-default-space-'));
  const port = await freePort();
  let client;
  const child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    env: { ELECTRON_DISABLE_GPU: '1' },
    cwd: repoRoot,
    ready(running) {
      return waitFor(
        running,
        async () => {
          const page = (await debuggerTargets(port)).find(
            (t) => t.type === 'page' && t.webSocketDebuggerUrl,
          );
          if (!page) {
            return null;
          }
          client = openCdp(page.webSocketDebuggerUrl);
          return evaluate(
            client,
            `(() => {
              const editor = document.querySelector('[data-region="page-editor"]');
              return Boolean(editor?.editorCommands && document.documentElement.dataset.shellCommands === 'ready');
            })()`,
          );
        },
        20_000,
      );
    },
  });
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await evaluate(client, `document.documentElement.setAttribute('data-theme', 'light')`);
  await sleep(80);
  await typeParagraphLines(client, LINES);
  await sleep(300);
  let metrics = await paragraphPitchMetrics(client);
  const dom = await paragraphDomState(client);
  if (dom.editorParagraphs !== 5) {
    throw new Error(`expected 5 paragraphs, got ${dom.editorParagraphs}`);
  }
  if (metrics.perBlock[1].lineCount < 2 || metrics.perBlock[3].lineCount < 2) {
    throw new Error(`expected wrapped paragraphs: ${JSON.stringify(metrics.perBlock)}`);
  }
  if (metrics.medianParagraphGap < 10) {
    throw new Error(`8pt gaps too small: ${JSON.stringify(metrics.gaps)}`);
  }
  if (metrics.medianLinePitch <= 0) {
    throw new Error(`expected in-paragraph line pitch, got ${JSON.stringify(metrics.perBlock)}`);
  }
  await evaluate(client, `(() => {
    const ed = document.querySelector('[data-region="page-editor"]');
    const region = ed.closest('.page-region');
    if (region instanceof HTMLElement) {
      region.scrollTop = 0;
    }
  })()`);
  const defaultMetrics = metrics;
  console.log('default metrics', defaultMetrics);
  const defaultShot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(outDir, defaultName), Buffer.from(defaultShot.data, 'base64'));

  await applyParagraphDialogWholeDocumentAfterZero(client);
  await sleep(400);
  const zeroMetrics = await paragraphPitchMetrics(client);
  if (zeroMetrics.minGap >= 4) {
    throw new Error(`expected zero gap, got ${JSON.stringify(zeroMetrics.gaps)}`);
  }
  console.log('zero-after metrics', zeroMetrics);
  const zeroShot = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(path.join(outDir, zeroName), Buffer.from(zeroShot.data, 'base64'));

  client.close();
  child.kill();
  console.log(JSON.stringify({
    default8pt: path.join(outDir, defaultName),
    zeroAfter: path.join(outDir, zeroName),
    defaultMetrics,
    zeroMetrics,
  }));
}

await main();