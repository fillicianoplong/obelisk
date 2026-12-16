import type { Node as ProseNode } from 'prosemirror-model';
import { textAreaHeight, type PageBox } from './paginate.js';

/** Structured blocks that paginate as a single atomic unit (not columns or tables). */
const ATOMIC_STRUCTURED = new Set([
  'image',
  'diagram',
  'drawing',
  'signature',
  'formula',
  'equation',
  'foreign',
  'canvas',
]);

export interface RawFlowUnit {
  kind: 'line' | 'page-break';
  pos: number;
  blockPos: number;
  top: number;
  bottom: number;
  startsBlock: boolean;
  columnsInternal?: boolean;
  tableInternal?: boolean;
  tableRowIndex?: number;
  tableStartsPastPageContent?: boolean;
  atomic?: boolean;
  spacerAtBlock?: boolean;
  blockFitsOnePage?: boolean;
  blockHeight?: number;
  listItemInternal?: boolean;
  listItemFirstLine?: boolean;
  listItemPos?: number;
  listItemFitsOnePage?: boolean;
  listItemHeight?: number;
}

export function topLevelBlockKind(node: ProseNode): string {
  return node.type.name;
}

export function structuredBlockType(node: ProseNode): string | null {
  if (node.type.name !== 'structured_block') {
    return null;
  }
  const blockType = node.attrs.blockType;
  return typeof blockType === 'string' ? blockType : null;
}

export function isAtomicStructuredType(blockType: string): boolean {
  return ATOMIC_STRUCTURED.has(blockType);
}

export function codeBlockContentElement(dom: HTMLElement): HTMLElement {
  if (dom.classList.contains('code-block-host')) {
    const pre = dom.querySelector('pre[data-code-block]');
    if (pre instanceof HTMLElement) {
      return pre;
    }
  }
  return dom;
}

export function measureElementBand(
  element: HTMLElement,
  pos: number,
  blockPos: number,
  startsBlock: boolean,
  atomic: boolean,
): RawFlowUnit {
  const rect = element.getBoundingClientRect();
  return {
    kind: 'line',
    pos,
    blockPos,
    top: rect.top,
    bottom: rect.bottom,
    startsBlock,
    atomic,
    spacerAtBlock: atomic,
  };
}

export function measureTableRows(
  dom: HTMLElement,
  blockPos: number,
  pageContentBottom: number | null,
  stackTopBeforeTable: number | null = null,
): RawFlowUnit[] {
  const raw: RawFlowUnit[] = [];
  const rows = [...dom.querySelectorAll('.obelisk-table tr')].filter(
    (row) => !row.classList.contains('table-page-spacer-row'),
  );
  const multiRow = rows.length > 1;
  rows.forEach((row, index) => {
    if (typeof row.getBoundingClientRect !== 'function') {
      return;
    }
    const rect = row.getBoundingClientRect();
    const startsPastContent = index === 0
      && multiRow
      && pageContentBottom !== null
      && rect.top >= pageContentBottom - 1
      && stackTopBeforeTable !== null
      && stackTopBeforeTable < pageContentBottom - 1;
    raw.push({
      kind: 'line',
      pos: blockPos,
      blockPos,
      top: rect.top,
      bottom: rect.bottom,
      startsBlock: index === 0,
      atomic: multiRow ? false : true,
      spacerAtBlock: multiRow && index === 0 ? true : multiRow ? undefined : true,
      tableInternal: multiRow ? true : undefined,
      tableRowIndex: multiRow ? index : undefined,
      tableStartsPastPageContent: startsPastContent ? true : undefined,
    });
  });
  if (raw.length === 0) {
    return [measureElementBand(dom, blockPos, blockPos, true, true)];
  }
  return raw;
}

/** Split bands taller than one page into stacked line slices so pagination can break mid-paragraph. */
export function segmentTallLineRects(
  rects: DOMRect[],
  limitCssPx: number,
  heightScale: number,
  element?: HTMLElement,
): DOMRect[] {
  if (element?.closest('td, th, .table-cell-input') !== null) {
    return rects;
  }
  const scale = Number.isFinite(heightScale) && heightScale > 0 ? heightScale : 1;
  const lineCss = element === undefined ? 0 : estimatedLineHeightCss(element);
  const out: DOMRect[] = [];
  for (const rect of rects) {
    const cssHeight = rect.height / scale;
    if (cssHeight <= limitCssPx + 1) {
      out.push(rect);
      continue;
    }
    const stepCss = lineCss > 0
      ? Math.min(limitCssPx, lineCss)
      : limitCssPx;
    const stepScreen = stepCss * scale;
    let top = rect.top;
    const bottom = rect.bottom;
    while (top < bottom - 0.5) {
      const nextBottom = Math.min(top + stepScreen, bottom);
      out.push(new DOMRect(rect.left, top, rect.width, nextBottom - top));
      top = nextBottom;
    }
  }
  return out;
}

function estimatedLineHeightCss(element: HTMLElement): number {
  const view = element.ownerDocument.defaultView;
  const style = view?.getComputedStyle(element);
  if (style === undefined) {
    return 0;
  }
  const lineHeight = Number.parseFloat(style.lineHeight);
  if (Number.isFinite(lineHeight) && lineHeight > 0) {
    return lineHeight;
  }
  const fontSize = Number.parseFloat(style.fontSize);
  if (Number.isFinite(fontSize) && fontSize > 0) {
    return fontSize * 1.2;
  }
  return 0;
}

export function measureCodeBlockLines(
  pre: HTMLElement,
  contentStart: number,
  blockPos: number,
  box: PageBox,
  lineRects: (element: HTMLElement) => DOMRect[],
  lineStart: (rect: DOMRect, fallback: number) => number,
  heightScale: number,
): RawFlowUnit[] {
  const scale = Number.isFinite(heightScale) && heightScale > 0 ? heightScale : 1;
  const rects = lineRects(pre);
  const blockRect = pre.getBoundingClientRect();
  const blockHeight = blockRect.height / scale;
  const limit = textAreaHeight(box);
  const fitsOnePage = blockHeight <= limit + 1;
  if (rects.length === 0) {
    return [{
      kind: 'line',
      pos: contentStart,
      blockPos,
      top: blockRect.top,
      bottom: blockRect.top,
      startsBlock: true,
      blockFitsOnePage: fitsOnePage,
      blockHeight: fitsOnePage ? blockHeight : undefined,
      spacerAtBlock: fitsOnePage,
    }];
  }
  if (!fitsOnePage) {
    return rects.map((rect, index) => ({
      kind: 'line' as const,
      pos: index === 0 ? contentStart : lineStart(rect, contentStart),
      blockPos,
      top: rect.top,
      bottom: rect.bottom,
      startsBlock: index === 0,
    }));
  }
  return rects.map((rect, index) => ({
    kind: 'line',
    pos: index === 0 ? contentStart : lineStart(rect, contentStart),
    blockPos,
    top: rect.top,
    bottom: rect.bottom,
    startsBlock: index === 0,
    blockFitsOnePage: fitsOnePage && index === 0 ? true : undefined,
    blockHeight: fitsOnePage && index === 0 ? blockHeight : undefined,
    spacerAtBlock: fitsOnePage ? true : undefined,
  }));
}