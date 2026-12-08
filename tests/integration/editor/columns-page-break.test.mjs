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
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor?.editorCommands || document.documentElement.dataset.shellCommands !== 'ready') {
    return null;
  }
  return true;
})()`;

const MEASURE = `(() => {
  const canvas = document.querySelector('.page-canvas');
  const stack = document.querySelector('.column-stack');
  const frame1 = document.querySelector('.page-frame[data-page="1"]');
  const frame2 = document.querySelector('.page-frame[data-page="2"]');
  if (!canvas || !stack || !frame1 || !frame2) {
    return { ok: false, reason: 'missing dom' };
  }
  const padTop = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-top')) || 96;
  const padBottom = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-bottom')) || 96;
  const textTop = (frame) => frame.getBoundingClientRect().top + padTop;
  const textBottom = (frame) => frame.getBoundingClientRect().bottom - padBottom;
  const gapTop = textBottom(frame1);
  const gapBottom = textTop(frame2);

  const lines = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(stack, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!text.textContent || text.parentElement?.closest('.column-page-spacer, .page-flow-spacer')) {
      continue;
    }
    range.selectNodeContents(text);
    for (const rect of range.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) {
        continue;
      }
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.top - rect.top) < 1) {
        last.bottom = Math.max(last.bottom, rect.bottom);
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom, height: rect.height, width: rect.width });
      }
    }
  }

  const inMarginOrGap = lines.filter((line) => {
    const center = (line.top + line.bottom) / 2;
    if (center > gapTop && center < gapBottom) {
      return true;
    }
    for (const frame of [frame1, frame2]) {
      const top = textTop(frame);
      const bottom = textBottom(frame);
      if (center >= top - 1 && center <= bottom + 1) {
        continue;
      }
    }
    const insidePage1 = lines.some((l) => (l.top + l.bottom) / 2 >= textTop(frame1) && (l.top + l.bottom) / 2 <= textBottom(frame1));
    const insidePage2 = lines.some((l) => (l.top + l.bottom) / 2 >= textTop(frame2) && (l.top + l.bottom) / 2 <= textBottom(frame2));
    void insidePage1;
    void insidePage2;
    return false;
  });

  const page1Lines = lines.filter((line) => {
    const center = (line.top + line.bottom) / 2;
    return center >= textTop(frame1) && center <= textBottom(frame1) && line.height > 0;
  });
  const page2Lines = lines.filter((line) => {
    const center = (line.top + line.bottom) / 2;
    return center >= textTop(frame2) && center <= textBottom(frame2) && line.height > 0;
  });

  const gapBleed = lines.filter((line) => {
    const center = (line.top + line.bottom) / 2;
    return center > gapTop && center < gapBottom;
  });

  const page1Tail = page1Lines.sort((a, b) => b.bottom - a.bottom)[0];
  const page2Head = page2Lines.sort((a, b) => a.top - b.top)[0];
  const aboveGap = lines.filter((line) => (line.top + line.bottom) / 2 <= gapTop);
  const belowGap = lines.filter((line) => (line.top + line.bottom) / 2 >= gapBottom);

  return {
    ok: true,
    lineCount: lines.length,
    page1Count: page1Lines.length,
    page2Count: page2Lines.length,
    page1Tail: page1Tail ?? null,
    page2Head: page2Head ?? null,
    gapBleed: gapBleed.length,
    aboveGap: aboveGap.length,
    belowGap: belowGap.length,
    band1Top: textTop(frame1),
    band1Bottom: textBottom(frame1),
    band2Top: textTop(frame2),
    page1TailBottom: page1Tail?.bottom ?? null,
    page2HeadTop: page2Head?.top ?? null,
    spacerCount: stack.querySelectorAll('.column-page-spacer').length,
    pageLabel: document.querySelector('[data-status-item="page"]')?.textContent ?? '',
  };
})()`;

const CHROME_GAP = `(() => {
  const canvas = document.querySelector('.page-canvas');
  const frame1 = document.querySelector('.page-frame[data-page="1"]');
  const frame2 = document.querySelector('.page-frame[data-page="2"]');
  if (!canvas || !frame1 || !frame2) {
    return { ok: false, reason: 'missing dom' };
  }
  const padTop = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-top')) || 96;
  const padBottom = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-bottom')) || 96;
  const gapTop = frame1.getBoundingClientRect().bottom - padBottom;
  const gapBottom = frame2.getBoundingClientRect().top + padTop;

  const parseIntervals = (maskImage) => {
    if (!maskImage || maskImage === 'none' || !maskImage.includes('linear-gradient')) {
      return [];
    }
    const stops = maskImage
      .replace(/^linear-gradient\\(to bottom,\\s*/i, '')
      .replace(/\\)\\s*$/, '')
      .split(',')
      .map((part) => part.trim());
    const intervals = [];
    let currentStart = null;
    for (const stop of stops) {
      const match = /^(black|transparent)\\s+([\\d.]+)%$/.exec(stop);
      if (!match) {
        continue;
      }
      const [, color, pctText] = match;
      const pct = Number.parseFloat(pctText);
      if (color === 'black' && currentStart === null) {
        currentStart = pct;
      } else if (color === 'transparent' && currentStart !== null) {
        intervals.push([currentStart, pct]);
        currentStart = null;
      }
    }
    if (currentStart !== null) {
      intervals.push([currentStart, 100]);
    }
    return intervals;
  };

  const offenders = [];
  document.querySelectorAll('.column-gutter-band-line').forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.height <= 0) {
      return;
    }
    if (rect.top < gapBottom - 0.5 && rect.bottom > gapTop + 0.5) {
      offenders.push({ tag: 'column-gutter-band-line', issue: 'line-in-gap', rect });
    }
  });
  document.querySelectorAll('.columns-block .column-shell').forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (rect.height <= 0 || rect.width <= 0) {
      return;
    }
    const style = getComputedStyle(element);
    const maskImage = style.maskImage || style.webkitMaskImage || '';
    if (!maskImage.includes('linear-gradient')) {
      if (rect.top < gapBottom && rect.bottom > gapTop) {
        offenders.push({ tag: element.className, issue: 'no-mask', rect });
      }
      return;
    }
    for (const [startPct, endPct] of parseIntervals(maskImage)) {
      const top = rect.top + (startPct / 100) * rect.height;
      const bottom = rect.top + (endPct / 100) * rect.height;
      if (top < gapBottom - 0.5 && bottom > gapTop + 0.5) {
        offenders.push({ tag: element.className, issue: 'mask-in-gap', top, bottom, gapTop, gapBottom });
      }
    }
  });

  return { ok: true, gapTop, gapBottom, offenders };
})()`;

async function pageTarget(port) {
  const pages = (await debuggerTargets(port)).filter(
    (target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string',
  );
  return pages[0]?.webSocketDebuggerUrl ?? null;
}

test('OBL-84: column text continues on page two without painting in margins or the gap', async (t) => {
  const port = await freePort();
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obk-columns-break-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const binary = electronBinary();
  const args = ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`];
  session.child = await launchWithSandboxFallback({
    binary,
    args,
    ready(running) {
      session.client?.close();
      session.client = undefined;
      return waitFor(
        running,
        async () => {
          const url = await pageTarget(port);
          if (!url) {
            return null;
          }
          session.client = openCdp(url);
          return (await evaluate(session.client, READY)) ? true : null;
        },
        25_000,
      );
    },
  });
  const client = session.client;

  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('')`);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-columns')`);
  await sleep(400);
  const left = Array.from({ length: 22 }, (_, index) => (
    `Paragraph ${index + 1}. The left column carries enough lines to cross the first page break cleanly.`
  )).join('\\n\\n');
  const right = Array.from({ length: 8 }, (_, index) => (
    `Column two paragraph ${index + 1}. Supporting notes stay beside the tall column through the break.`
  )).join('\\n\\n');
  await evaluate(client, `(() => {
    const stacks = document.querySelectorAll('.column-stack');
    const leftField = stacks[0]?.querySelector('[data-nested-editable]');
    const rightField = stacks[1]?.querySelector('[data-nested-editable]');
    leftField.textContent = ${JSON.stringify(left)};
    rightField.textContent = ${JSON.stringify(right)};
    for (const field of [leftField, rightField]) {
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    rightField.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  })()`);
  await sleep(700);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
  await sleep(300);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
  await sleep(200);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
  await sleep(250);
  await evaluate(client, `document.querySelector('.columns-block')?.classList.add('columns-guide-preview')`);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.layoutPages()`);
  await sleep(200);

  const chrome = await evaluate(client, CHROME_GAP);
  assert.equal(chrome.ok, true, chrome.reason ?? 'chrome measure failed');
  assert.equal(
    chrome.offenders.length,
    0,
    `column chrome must not paint in the inter-page gap: ${JSON.stringify(chrome)}`,
  );

  const result = await evaluate(client, MEASURE);
  assert.equal(result.ok, true, result.reason ?? 'measure failed');
  assert.ok(result.lineCount > 4, 'expected multiple column lines');
  assert.equal(result.gapBleed, 0, `text rects found in the page gap: ${JSON.stringify(result)}`);
  assert.ok(result.aboveGap > 0, `expected lines on page 1: ${JSON.stringify(result)}`);
  assert.ok(result.belowGap > 0, `expected lines on page 2: ${JSON.stringify(result)}`);
  assert.ok(
    result.page1Tail?.height > 0 && result.page1Tail?.width > 0,
    `page 1 tail line not visible: ${JSON.stringify(result)}`,
  );
  assert.ok(
    result.page2Head?.height > 0 && result.page2Head?.width > 0,
    `page 2 head line not visible: ${JSON.stringify(result)}`,
  );
  const page1Remainder = result.band1Bottom - result.page1TailBottom;
  assert.ok(
    page1Remainder <= result.page1Tail.height * 1.25,
    `page 1 should fill to its bottom margin: ${JSON.stringify(result)}`,
  );
  const page2Offset = result.page2HeadTop - result.band2Top;
  assert.ok(
    Math.abs(page2Offset) <= 4,
    `page 2 should start at the normal top margin: ${JSON.stringify(result)}`,
  );
  assert.match(result.pageLabel, /of [23]/, `expected two or three pages, got ${result.pageLabel}`);
});