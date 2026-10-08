import type { EditorView } from 'prosemirror-view';
import type { PageBox } from '../../editor/layout/paginate.js';
import { textAreaHeight } from '../../editor/layout/paginate.js';

const TEXT_SLACK_PX = 1;

interface LineBand {
  top: number;
  bottom: number;
}

interface LineInfo extends LineBand {
  textNode: Text;
}

function spacerHeightToNextBand(lineTop: number, nextBandTop: number): number {
  return Math.max(0, Math.ceil(nextBandTop - lineTop));
}

function pageTextBands(box: PageBox, pageCount: number, canvas: HTMLElement): LineBand[] {
  const frames = canvas.querySelectorAll<HTMLElement>('.page-frame');
  const bands: LineBand[] = [];
  const limit = Math.min(frames.length, pageCount);
  for (let index = 0; index < limit; index += 1) {
    const frame = frames[index];
    if (frame === undefined) {
      continue;
    }
    const rect = frame.getBoundingClientRect();
    bands.push({
      top: rect.top + box.marginTop,
      bottom: rect.top + box.marginTop + textAreaHeight(box),
    });
  }
  return bands;
}

function linesInStack(stack: HTMLElement): LineInfo[] {
  const doc = stack.ownerDocument;
  const range = doc.createRange();
  const walker = doc.createTreeWalker(stack, NodeFilter.SHOW_TEXT);
  const lines: LineInfo[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!(text instanceof Text) || text.textContent === null || text.textContent.length === 0) {
      continue;
    }
    if (text.parentElement?.closest('.column-page-spacer, .page-flow-spacer')) {
      continue;
    }
    range.selectNodeContents(text);
    for (const rect of range.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) {
        continue;
      }
      const last = lines[lines.length - 1];
      if (last !== undefined && Math.abs(last.top - rect.top) < 1) {
        last.bottom = Math.max(last.bottom, rect.bottom);
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom, textNode: text });
      }
    }
  }
  return lines;
}

function bandIndexForTop(top: number, bands: readonly LineBand[]): number {
  for (let index = 0; index < bands.length; index += 1) {
    const band = bands[index];
    if (band === undefined) {
      continue;
    }
    if (top >= band.top - 1 && top < band.bottom) {
      return index;
    }
  }
  return Math.max(0, bands.length - 1);
}

function insertSpacerBefore(textNode: Text, height: number): void {
  const doc = textNode.ownerDocument;
  const spacer = doc.createElement('span');
  spacer.className = 'column-page-spacer';
  spacer.setAttribute('contenteditable', 'false');
  spacer.setAttribute('aria-hidden', 'true');
  spacer.style.display = 'block';
  spacer.style.height = `${height}px`;
  spacer.style.margin = '0';
  spacer.style.padding = '0';
  spacer.style.width = '100%';
  const parent = textNode.parentNode;
  if (parent !== null) {
    parent.insertBefore(spacer, textNode);
  }
}

function offsetForLineTop(text: Text, lineTop: number): number {
  const content = text.textContent ?? '';
  if (content.length === 0) {
    return 0;
  }
  const range = text.ownerDocument.createRange();
  let low = 0;
  let high = content.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    range.setStart(text, 0);
    range.setEnd(text, mid);
    let bottom = 0;
    for (const rect of range.getClientRects()) {
      bottom = Math.max(bottom, rect.bottom);
    }
    if (bottom <= lineTop + 0.5) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return Math.min(content.length, low);
}

function insertSpacerBeforeLine(line: LineInfo, height: number): void {
  const text = line.textNode;
  const splitAt = offsetForLineTop(text, line.top);
  if (splitAt > 0 && splitAt < (text.textContent?.length ?? 0)) {
    const tail = text.splitText(splitAt);
    insertSpacerBefore(tail, height);
    return;
  }
  insertSpacerBefore(text, height);
}

function flowSpacersInStack(
  stack: HTMLElement,
  textBands: readonly LineBand[],
  box: PageBox,
  clearExisting = true,
): void {
  if (clearExisting) {
    stack.querySelectorAll('.column-page-spacer').forEach((node) => {
      node.remove();
    });
  }
  const lines = linesInStack(stack);
  if (lines.length === 0 || textBands.length === 0) {
    return;
  }

  const breaks: { line: LineInfo; height: number; top: number }[] = [];
  let bandIndex = bandIndexForTop(lines[0]!.top, textBands);
  let band = textBands[bandIndex];
  if (band === undefined) {
    return;
  }
  let pageLimit = Math.max(1, band.bottom - lines[0]!.top);
  let usedOnBand = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const previousBottom = index === 0 ? line.top : lines[index - 1]!.bottom;
    const lineHeight = Math.max(0, line.bottom - previousBottom);
    if (usedOnBand > TEXT_SLACK_PX && usedOnBand + lineHeight > pageLimit + TEXT_SLACK_PX) {
      const nextBand = textBands[bandIndex + 1];
      if (nextBand === undefined) {
        break;
      }
      breaks.push({
        line,
        height: spacerHeightToNextBand(line.top, nextBand.top),
        top: line.top,
      });
      bandIndex += 1;
      band = nextBand;
      if (band === undefined) {
        break;
      }
      pageLimit = textAreaHeight(box);
      usedOnBand = lineHeight;
      continue;
    }
    usedOnBand += lineHeight;
  }

  breaks.sort((left, right) => right.top - left.top);
  for (const entry of breaks) {
    insertSpacerBeforeLine(entry.line, entry.height);
  }
}

/** Mask bands are 0–100% bands along an element where column chrome may paint (page text areas only). */
export function linearMaskForBands(
  rect: Pick<DOMRect, 'top' | 'bottom' | 'height'>,
  bands: readonly LineBand[],
): string {
  const height = rect.height;
  if (height <= 0) {
    return 'linear-gradient(to bottom, transparent 0%, transparent 100%)';
  }
  const stops: string[] = ['transparent 0%'];
  let visible = false;
  for (const band of bands) {
    const y0 = Math.max(band.top, rect.top);
    const y1 = Math.min(band.bottom, rect.bottom);
    if (y1 <= y0 + 0.5) {
      continue;
    }
    visible = true;
    const startPct = Math.max(0, Math.min(100, ((y0 - rect.top) / height) * 100));
    const endPct = Math.max(0, Math.min(100, ((y1 - rect.top) / height) * 100));
    stops.push(
      `transparent ${startPct}%`,
      `black ${startPct}%`,
      `black ${endPct}%`,
      `transparent ${endPct}%`,
    );
  }
  stops.push('transparent 100%');
  if (!visible) {
    return 'linear-gradient(to bottom, transparent 0%, transparent 100%)';
  }
  return `linear-gradient(to bottom, ${stops.join(', ')})`;
}

/** Parse black intervals (0–100% top-to-bottom) from a chrome clip mask. */
export function visibleMaskIntervalsFromLinearGradient(maskImage: string): [number, number][] {
  if (!maskImage.includes('linear-gradient')) {
    return [];
  }
  const intervals: [number, number][] = [];
  const stops = maskImage
    .replace(/^linear-gradient\(to bottom,\s*/i, '')
    .replace(/\)\s*$/, '')
    .split(',')
    .map((part) => part.trim());
  let currentStart: number | null = null;
  for (const stop of stops) {
    const match = /^(black|transparent)\s+([\d.]+)%$/.exec(stop);
    if (match === null) {
      continue;
    }
    const color = match[1];
    const pct = Number.parseFloat(match[2]!);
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
}

/** Shell outlines need clipping only when the column row spans multiple page text bands. */
export function intersectingTextBandCount(
  rect: Pick<DOMRect, 'top' | 'bottom'>,
  bands: readonly LineBand[],
): number {
  return bands.filter((band) => band.bottom > rect.top + 0.5 && band.top < rect.bottom - 0.5).length;
}

export function shouldApplyShellChromeMask(
  rect: Pick<DOMRect, 'top' | 'bottom'>,
  bands: readonly LineBand[],
): boolean {
  return intersectingTextBandCount(rect, bands) > 1;
}

function applyGutterBandLines(gutter: HTMLElement, rect: DOMRect, bands: readonly LineBand[]): void {
  gutter.querySelectorAll('.column-gutter-band-line').forEach((node) => {
    node.remove();
  });
  gutter.style.position = 'relative';
  for (const band of bands) {
    const y0 = Math.max(band.top, rect.top);
    const y1 = Math.min(band.bottom, rect.bottom);
    if (y1 <= y0 + 0.5) {
      continue;
    }
    const line = gutter.ownerDocument.createElement('span');
    line.className = 'column-gutter-band-line';
    line.setAttribute('aria-hidden', 'true');
    line.style.left = '2px';
    line.style.top = `${y0 - rect.top}px`;
    line.style.height = `${y1 - y0}px`;
    line.style.background = 'var(--color-border-strong, #888)';
    gutter.append(line);
  }
}

function applyColumnChromeClip(block: HTMLElement, textBands: readonly LineBand[]): void {
  const shells = [...block.querySelectorAll<HTMLElement>('.column-shell')];
  const spansPages = textBands.length > 1 && shells.some((element) => (
    shouldApplyShellChromeMask(element.getBoundingClientRect(), textBands)
  ));
  if (!spansPages) {
    delete block.dataset.columnChromeClip;
    for (const element of shells) {
      element.style.removeProperty('mask-image');
      element.style.removeProperty('-webkit-mask-image');
      element.style.removeProperty('mask-repeat');
      element.style.removeProperty('mask-size');
    }
    block.querySelectorAll('.column-gutter-band-line').forEach((node) => {
      node.remove();
    });
    return;
  }
  block.dataset.columnChromeClip = 'true';
  shells.forEach((element) => {
    const rect = element.getBoundingClientRect();
    if (!shouldApplyShellChromeMask(rect, textBands)) {
      element.style.removeProperty('mask-image');
      element.style.removeProperty('-webkit-mask-image');
      element.style.removeProperty('mask-repeat');
      element.style.removeProperty('mask-size');
      return;
    }
    const mask = linearMaskForBands(rect, textBands);
    element.style.maskImage = mask;
    element.style.setProperty('-webkit-mask-image', mask);
    element.style.maskRepeat = 'no-repeat';
    element.style.maskSize = '100% 100%';
  });
  block.querySelectorAll<HTMLElement>('.column-resize-gutter').forEach((gutter) => {
    const rect = gutter.getBoundingClientRect();
    applyGutterBandLines(gutter, rect, textBands);
  });
}

export function clearColumnChromeClip(view: EditorView): void {
  view.dom.querySelectorAll<HTMLElement>('.columns-block').forEach((block) => {
    delete block.dataset.columnChromeClip;
  });
  view.dom.querySelectorAll<HTMLElement>('.column-shell').forEach((element) => {
    element.style.removeProperty('mask-image');
    element.style.removeProperty('-webkit-mask-image');
    element.style.removeProperty('mask-repeat');
    element.style.removeProperty('mask-size');
  });
  view.dom.querySelectorAll<HTMLElement>('.column-resize-gutter').forEach((gutter) => {
    gutter.querySelectorAll('.column-gutter-band-line').forEach((node) => {
      node.remove();
    });
  });
}

export function clearColumnPageFlow(view: EditorView): void {
  view.dom.querySelectorAll('.column-page-spacer').forEach((node) => {
    node.remove();
  });
  clearColumnChromeClip(view);
}

/** Push column lines across page gaps with in-flow spacers (same geometry as page-flow-spacer). */
export function applyColumnPageFlow(
  view: EditorView,
  box: PageBox,
  pageCount: number,
  mode: 'pages' | 'pageless',
): void {
  clearColumnPageFlow(view);
  if (mode === 'pageless') {
    return;
  }
  const canvas = view.dom.closest<HTMLElement>('.page-canvas');
  if (canvas === null) {
    return;
  }
  const textBands = pageTextBands(box, pageCount, canvas);
  if (textBands.length === 0) {
    return;
  }
  view.dom.querySelectorAll<HTMLElement>('.columns-block').forEach((block) => {
    block.querySelectorAll<HTMLElement>('.column-stack').forEach((stack) => {
      flowSpacersInStack(stack, textBands, box, true);
    });
    applyColumnChromeClip(block, textBands);
  });
}

export { lineBandsInStack as columnLineBandsForTests, pageTextBands as columnPageTextBandsForTests };

function lineBandsInStack(element: HTMLElement): LineBand[] {
  return linesInStack(element).map(({ top, bottom }) => ({ top, bottom }));
}