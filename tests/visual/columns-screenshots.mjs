// Captures column screenshots at 1280×800, 100% zoom.
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ensureElectronBinary } from '../../scripts/electron-binary.mjs';
import {
  closeElectron,
  evaluate,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  repoRoot,
  sleep,
  waitFor,
} from '../integration/electron-launch.mjs';

const root = repoRoot;
const outDir = process.env.OBELISK_COLUMNS_OUT
  ? path.resolve(process.env.OBELISK_COLUMNS_OUT)
  : '/opt/cursor/artifacts';

const WIDTH = 1280;
const HEIGHT = 800;

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor?.editorCommands || document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const NEWSLETTER_LEFT = [
  'This week the campus lab published its soil sampling summary. Field teams logged moisture at six depths and compared plots across the irrigation trial.',
  'Methods stayed consistent with last month: each core was split, dried at 110 °C, and logged in the shared spreadsheet before review.',
  'Next Tuesday the class will review the tables together. Bring your notes on outliers from the north plot.',
].join('\n\n');

const NEWSLETTER_RIGHT = [
  'Highlights: plot B held moisture longest after rain; plot C showed the quickest rebound.',
  'The advisory group meets Friday at noon to sign off the one-page summary for parents.',
].join('\n\n');

const BREAK_LEFT = [
  'Monday crews finished the south trench profile and bagged samples from the loam layer.',
  'Rain on Tuesday slowed the weigh station, so duplicate cores were labeled and stored in the cold room.',
  'The spectrometer calibration drifted before lunch; we re-ran the blank and noted it in the shared log.',
  'Students mapped wilt lines along plot edges and photographed leaf curl on the control row.',
  'Mulch depth varied by almost two inches west of the drip tape—worth flagging before the write-up.',
  'Night temperatures dropped to 41 °F; we checked insulation on the sensor bundle and replaced one battery.',
  'Lab manager asked for a short methods paragraph for the field binder by Thursday morning.',
  'Inventory counts show we have enough jars for one more sampling pass if weather holds.',
  'Root wash took longer than expected; finer roots clogged the sieve until we switched to the coarser mesh.',
  'Email from extension office confirmed the visit window for the irrigation audit next month.',
  'Photo set 14 needs captions that tie each frame to its GPS waypoint from the handheld.',
  'The north plot still shows patchy emergence; we will compare that row in the final table.',
  'Draft charts are in the team folder—bar charts for moisture, line chart for soil temperature.',
  'Parking permit renewals are due Friday; carpool list is pinned on the lab board.',
  'Reminder: rinse boots at the wash station before walking back through the classroom wing.',
  'Once the last bag is logged, we can close out week one in the shared spreadsheet.',
  'Wind picked up Thursday afternoon; we staked row markers that had loosened near the path.',
  'Friday walk-through covers retention goals and how the columns will read in the final report.',
].join('\n\n');

const BREAK_RIGHT = [
  'Irrigation ran 22 minutes on Wednesday instead of the usual 18 after the pressure valve stuck open.',
  'Compost delivery is scheduled for 7:30 a.m. Monday—someone will need to unlock the east gate.',
  'Parent volunteers signed up to help label student plots before the open-house tour.',
  'The budget line for soil testing still has room if we send two more composite samples.',
  'Borrowed light meters must return to the stockroom by the 15th or the deposit will not clear.',
  'Greenhouse staff offered overflow space if the cold room shelves fill up again.',
  'Class discussion on Thursday should cover how to read the moisture table without double-counting outliers.',
  'Safety sheet addendum lists sunscreen and closed-toe shoes for the next outdoor lab block.',
  'Extension newsletter wants a two-sentence blurb about the drip trial before copy goes to print.',
  'Plot C continues to rebound fastest after rain; note that in the column beside the depth chart.',
  'Warehouse confirmed replacement nozzles ship on Monday with the other small-equipment order.',
  'We still owe the advisor a one-page outline—bullet milestones are fine for the first pass.',
  'Weather apps disagree on weekend rain; schedule the extra pass for early Monday if skies stay clear.',
  'Snack signup for the Saturday work session is half full; text the group chat if you can bring fruit.',
  'Camera card 7 holds the midweek aerial stills—offload before someone formats it by mistake.',
  'Final numbers lock after the second sampling pass, so check your column notes before we merge files.',
].join('\n\n');

async function openPage(port, session) {
  const { debuggerTargets } = await import('../integration/electron-launch.mjs');
  const page = (await debuggerTargets(port)).find(
    (target) => target.type === 'page' && target.webSocketDebuggerUrl,
  );
  if (!page) {
    return null;
  }
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function capture(client, file) {
  const shot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(path.join(outDir, file), Buffer.from(shot.data, 'base64'));
}

async function setViewport(client) {
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(80);
}

async function runSession(theme, setup, file) {
  await mkdir(outDir, { recursive: true });
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-columns-shot-'));
  await writeFile(path.join(userDataDir, 'settings.json'), `${JSON.stringify({ theme })}\n`);
  const port = await freePort();
  const session = { client: undefined, child: undefined, userDataDir };
  const binary = ensureElectronBinary(root);
  const args = [
    '--force-device-scale-factor=1',
    '.',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
  ];
  try {
    session.child = await launchWithSandboxFallback({
      binary,
      args,
      ready(child) {
        return waitFor(
          child,
          async () => {
            const client = await openPage(port, session);
            if (!client) {
              return null;
            }
            return (await evaluate(client, READY)) ? true : null;
          },
          25_000,
        );
      },
    });
    const client = session.client;
    await evaluate(client, `window.resizeTo(${WIDTH + 16}, ${HEIGHT + 88})`);
    await sleep(200);
    await setViewport(client);
    await setup(client);
    await sleep(500);
    await capture(client, file);
    console.log(`wrote ${path.join(outDir, file)}`);
  } finally {
    await closeElectron(session.child, session.userDataDir);
    await sleep(1200);
  }
}

async function insertTwoColumns(client) {
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-columns')`);
  await sleep(350);
}

async function fillStacks(client, left, right) {
  await evaluate(client, `(() => {
    const stacks = document.querySelectorAll('.column-stack');
    const leftField = stacks[0]?.querySelector('[data-nested-editable]');
    const rightField = stacks[1]?.querySelector('[data-nested-editable]');
    if (!leftField || !rightField) throw new Error('column fields missing');
    leftField.textContent = ${JSON.stringify(left)};
    rightField.textContent = ${JSON.stringify(right)};
    for (const field of [leftField, rightField]) {
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    rightField.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  })()`);
  await sleep(600);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
  await sleep(300);
}

async function setColumnHeadingParagraph(client, columnIndex, level, title, body) {
  await evaluate(client, `(() => {
    const stack = document.querySelectorAll('.column-stack')[${columnIndex}];
    if (!stack) throw new Error('column stack missing');
    stack.innerHTML = '';
    const headingWrap = document.createElement('div');
    headingWrap.className = 'columns-nested-block';
    headingWrap.dataset.nestedType = 'heading';
    const heading = document.createElement('div');
    heading.className = 'columns-nested-editable columns-nested-h${level}';
    heading.dataset.nestedEditable = 'true';
    heading.contentEditable = 'true';
    heading.textContent = ${JSON.stringify(title)};
    headingWrap.append(heading);
    const bodyWrap = document.createElement('div');
    bodyWrap.className = 'columns-nested-block';
    bodyWrap.dataset.nestedType = 'paragraph';
    const bodyField = document.createElement('div');
    bodyField.className = 'columns-nested-editable';
    bodyField.dataset.nestedEditable = 'true';
    bodyField.contentEditable = 'true';
    bodyField.textContent = ${JSON.stringify(body)};
    bodyWrap.append(bodyField);
    stack.append(headingWrap, bodyWrap);
    for (const field of [heading, bodyField]) {
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    bodyField.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  })()`);
}

async function newsletterDoc(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const commands = editor.editorCommands;
    commands.replaceText('Campus Field Notes');
    commands.runMenuCommand('block-turn-into-heading-1');
  })()`);
  await sleep(200);
  await insertTwoColumns(client);
  await fillStacks(client, NEWSLETTER_LEFT, NEWSLETTER_RIGHT);
  await evaluate(client, `(() => {
    const snap = document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot();
    const heading = snap?.[0];
  const h1 = document.querySelector('[data-region="page-editor"] h1');
    if (heading?.type !== 'heading' || heading?.level !== 1 || heading?.text !== 'Campus Field Notes' || !h1) {
      throw new Error('document title must be heading level 1 above columns: ' + JSON.stringify({ heading, hasH1: !!h1 }));
    }
  })()`);
}

async function scrollToPageBreak(client) {
  await evaluate(client, `(() => {
    const region = document.querySelector('.page-region');
    const canvas = document.querySelector('.page-canvas');
    const frame1 = document.querySelector('.page-frame[data-page="1"]');
    const frame2 = document.querySelector('.page-frame[data-page="2"]');
    if (!region || !canvas || !frame1 || !frame2) return;
    const padTop = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-top')) || 96;
    const padBottom = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-bottom')) || 96;
    const page1TextBottom = frame1.getBoundingClientRect().bottom - padBottom;
    const page2TextTop = frame2.getBoundingClientRect().top + padTop;
    const bounds = region.getBoundingClientRect();
    const targetY = bounds.top + bounds.height * 0.36;
    const anchor = (page1TextBottom + page2TextTop) / 2;
    region.scrollTop += anchor - targetY;
  })()`);
  await sleep(250);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
  await sleep(300);
}

async function columnCount(client, count) {
  await insertTwoColumns(client);
  let stacks = await evaluate(client, 'document.querySelectorAll(".column-stack").length');
  for (let attempt = 0; stacks < count && attempt < 6; attempt += 1) {
    await evaluate(client, `(() => {
      const field = document.querySelector('.columns-block [data-nested-editable]');
      field?.focus();
    })()`);
    await sleep(80);
    await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('column-add')`);
    await sleep(350);
    stacks = await evaluate(client, 'document.querySelectorAll(".column-stack").length');
  }
  if (stacks < count) {
    throw new Error(`expected ${count} columns, found ${stacks}`);
  }
}

const only = process.env.OBELISK_COLUMNS_ONLY ?? 'all';

if (only === 'all' || only === 'light-rest') {
  await runSession('light', async (client) => {
    await evaluate(client, `window.getSelection()?.removeAllRanges()`);
    await newsletterDoc(client);
  }, 'columns-2-light.png');
}

if (only === 'all' || only === 'light-hover') {
  await runSession('light', async (client) => {
    await newsletterDoc(client);
    await evaluate(client, `(() => {
      const block = document.querySelector('.columns-block');
      block?.classList.add('columns-guide-preview');
    })()`);
  }, 'columns-2-light-hover.png');
}

if (only === 'all' || only === 'dark') {
  await runSession('light', async (client) => {
    await evaluate(client, `document.documentElement.setAttribute('data-theme', 'dark')`);
    await evaluate(client, `window.getSelection()?.removeAllRanges()`);
    await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('')`);
    await columnCount(client, 3);
    await setColumnHeadingParagraph(
      client,
      0,
      3,
      'Policy brief',
      'The facilities committee reviewed ventilation logs and deferred the roof quote until March. Custodial hours stay unchanged through midterms.',
    );
    await setColumnHeadingParagraph(
      client,
      1,
      3,
      'Budget outlook',
      'Travel requests need department approval before purchase cards are issued. Seminar reimbursements post within two weeks.',
    );
    await setColumnHeadingParagraph(
      client,
      2,
      3,
      'Event calendar',
      'Open lab night is Wednesday. Volunteers should sign the safety sheet and bring closed-toe shoes.',
    );
    await sleep(400);
    await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
    await evaluate(client, `(() => {
      document.querySelector('[data-region="page-editor"]')?.blur();
      window.getSelection()?.removeAllRanges();
    })()`);
  }, 'columns-3-dark.png');
}

if (only === 'all' || only === 'break') {
  await runSession('light', async (client) => {
    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      const commands = editor.editorCommands;
      commands.replaceText('Soil Trial Report');
      commands.runMenuCommand('block-turn-into-heading-1');
    })()`);
    await sleep(200);
    await insertTwoColumns(client);
    await evaluate(client, `window.getSelection()?.removeAllRanges()`);
    await fillStacks(client, BREAK_LEFT, BREAK_RIGHT);
    await scrollToPageBreak(client);
    await evaluate(client, `(() => {
      document.querySelector('[data-region="page-editor"]')?.blur();
      window.getSelection()?.removeAllRanges();
    })()`);
  }, 'columns-page-break.png');
}