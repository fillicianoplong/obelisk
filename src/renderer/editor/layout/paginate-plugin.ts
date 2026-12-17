import type { Node as ProseNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { EditorView } from 'prosemirror-view';
import {
  pageBandMarginAtPoint,
  pagesViewActive,
  pointerOverBlockContentBox,
  posAtCoordsForEditor,
} from './page-pointer.js';
import { dispatchTextblockBlankCaret } from './page-pointer.js';
import { pointerHitsTextInk } from './text-ink-pointer.js';
import { requestShellBandEdit, requestShellBandSelect } from '../editor-command-event.js';
import { pageBreakIndexAtClientPoint, pageZoomFactorForView } from '../page-break-pointer.js';
import { blockContentElement, blockIndexAtPos, pageBreakIndexBesideGap, selectBlockByIndex } from '../block-handle-plugin.js';
import { selectDrawingBlockAtClientPoint } from '../../blocks/drawing/pointer-selection.js';
import { pointerPosInListItem } from '../structured-block-caret.js';
import { caretLineVisible } from '../../../shared/zoom.js';
import type { FlowUnit, LayoutSpacer, PageBox, PageLayout } from './paginate.js';
import { applyColumnPageFlow, clearColumnPageFlow } from '../../blocks/columns/column-paging.js';
import { applyTablePageFlow, clearTablePageFlow } from '../../blocks/table/table-paging.js';
import {
  type BlockSegment,
  caretBlockIndex,
  concatFlowUnits,
  cursorBeforeBlock,
  firstChangedBlockIndex,
  measureThroughStableBlock,
  prefixSegments,
  tailBlocksUnchanged,
} from './paginate-incremental.js';
import {
  columnRowSegmentHeights,
  letterPageBox,
  pageCountLabel,
  pageIndexAt,
  pageBoxAtZoom100,
  paginateFlow,
  scaleFlowUnitsToLayout,
  sheetStackHeight,
  spacerRenderHeight,
  textAreaHeight,
} from './paginate.js';
import {
  codeBlockContentElement,
  isAtomicStructuredType,
  measureCodeBlockLines,
  measureElementBand,
  measureTableRows,
  segmentTallLineRects,
  structuredBlockType,
} from './paginate-measure.js';

export interface PageLayoutReport {
  pageCount: number;
  /** 1-based page that holds the caret. */
  page: number;
  label: string;
}

export interface PaginationHost {
  getMode: () => 'pages' | 'pageless';
  getBox: () => PageBox;
  onLayout: (report: PageLayoutReport) => void;
}

interface PaginationState {
  decorations: DecorationSet;
  signature: string;
  pageCount: number;
  page: number;
  label: string;
  /** Zoom factor used for spacer widget pixel heights (layout signature ignores zoom). */
  spacerPaintZoom: number;
}

interface MeasureCache {
  doc: ProseNode;
  width: number;
  boxKey: string;
  units: FlowUnit[];
  segments: BlockSegment[];
  endCursor: number;
  layout: ReturnType<typeof paginateFlow>;
}

interface MeasureFlowResult {
  units: FlowUnit[];
  segments: BlockSegment[];
  endCursor: number;
}

const paginationKey = new PluginKey<PaginationState>('pagination');

function pageBreakCount(doc: ProseNode): number {
  let count = 0;
  doc.forEach((child) => {
    if (child.type.name === 'page_break') {
      count += 1;
    }
  });
  return count;
}

export function paginationPluginKey(): PluginKey<PaginationState> {
  return paginationKey;
}
const caches = new WeakMap<EditorView, MeasureCache>();
const layoutRunning = new WeakMap<EditorView, boolean>();
const typingLayoutTimers = new WeakMap<EditorView, ReturnType<typeof setTimeout>>();

/** Structure-only edits layout on the next animation frame so Enter/typing at a page edge reflows immediately. */
const TYPING_LAYOUT_DEBOUNCE_MS = 0;

function attrsRecordEqual(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (left[key] !== right[key]) {
      return false;
    }
  }
  return true;
}

/** True when typing only changed text inside existing blocks (same block list and attrs). */
function docStructureUnchanged(before: ProseNode, after: ProseNode): boolean {
  if (before.childCount !== after.childCount) {
    return false;
  }
  for (let index = 0; index < before.childCount; index += 1) {
    const left = before.child(index);
    const right = after.child(index);
    if (left.type !== right.type) {
      return false;
    }
    if (!attrsRecordEqual(left.attrs as Record<string, unknown>, right.attrs as Record<string, unknown>)) {
      return false;
    }
  }
  return true;
}

const pageBreakCaretScrollViews = new WeakSet<EditorView>();

export function markPageBreakCaretScroll(view: EditorView): void {
  pageBreakCaretScrollViews.add(view);
}

function scrollCaretIntoPageRegion(view: EditorView): void {
  const region = view.dom.closest('.page-region');
  if (!(region instanceof HTMLElement)) {
    return;
  }
  try {
    const coords = view.coordsAtPos(view.state.selection.head);
    const bounds = region.getBoundingClientRect();
    const padding = 56;
    if (coords.top < bounds.top + padding) {
      region.scrollTop += coords.top - bounds.top - padding;
    } else if (coords.bottom > bounds.bottom - padding) {
      region.scrollTop += coords.bottom - bounds.bottom + padding;
    }
  } catch {
    // The caret is not mapped yet.
  }
}

const EMPTY: PaginationState = {
  decorations: DecorationSet.empty,
  signature: '',
  pageCount: 1,
  page: 1,
  label: pageCountLabel(1, 1),
  spacerPaintZoom: 1,
};

export type ScrollAnchor =
  | { kind: 'caret'; top: number }
  | { kind: 'top'; scrollTop: number; scrollHeight: number };

let heldAnchor: ScrollAnchor | null = null;

export function holdCaretAnchor(top: number): void {
  heldAnchor = { kind: 'caret', top };
}

export function holdTopLineAnchor(scrollTop: number, scrollHeight: number): void {
  heldAnchor = { kind: 'top', scrollTop, scrollHeight };
}

export function takeScrollAnchor(): ScrollAnchor | null {
  const anchor = heldAnchor;
  heldAnchor = null;
  return anchor;
}

// Keeps the caret line at the same height. If that line is off screen, the
// line at the top of the window stays instead.
export function holdAnchorForZoom(): void {
  const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
  const region = page?.closest('.page-region');
  const editorView = (page as (HTMLElement & {
    editorView?: { coordsAtPos: (pos: number) => { top: number; bottom: number }; state: { selection: { head: number } } };
  }) | null)?.editorView;
  if (editorView === undefined || !(region instanceof HTMLElement)) {
    return;
  }
  try {
    const coords = editorView.coordsAtPos(editorView.state.selection.head);
    const bounds = region.getBoundingClientRect();
    if (caretLineVisible(coords.top, coords.bottom, bounds.top, bounds.bottom)) {
      holdCaretAnchor(coords.top);
      return;
    }
  } catch {
    // The caret cannot be measured. Keep the top line.
  }
  holdTopLineAnchor(region.scrollTop, region.scrollHeight);
}

export function paginationPlugin(host: PaginationHost): Plugin<PaginationState> {
  return new Plugin<PaginationState>({
    key: paginationKey,
    state: {
      init() {
        return EMPTY;
      },
      apply(tr, value) {
        const next = tr.getMeta(paginationKey) as PaginationState | undefined;
        if (next !== undefined) {
          return next;
        }
        if (tr.docChanged) {
          return {
            ...value,
            decorations: value.decorations.map(tr.mapping, tr.doc),
          };
        }
        return value;
      },
    },
    props: {
      decorations(state) {
        return paginationKey.getState(state)?.decorations ?? DecorationSet.empty;
      },
      handleDOMEvents: {
        mousedown(view, event) {
          if (event.button !== 0) {
            return false;
          }
          if (!pagesViewActive(view)) {
            return false;
          }
          const breakIndex = pageBreakIndexAtClientPoint(view, event.clientX, event.clientY)
            ?? pageBreakIndexBesideGap(view, event.target, event.clientX, event.clientY);
          if (breakIndex !== null) {
            event.preventDefault();
            const tr = selectBlockByIndex(view.state, breakIndex, false);
            if (tr !== null) {
              view.dispatch(tr.setMeta('pointer', true).setMeta('blockHandleKeep', true));
              view.focus();
            }
            return true;
          }
          const target = event.target;
          if (target instanceof HTMLElement && target.closest('.block-handle') !== null) {
            return false;
          }
          if (selectDrawingBlockAtClientPoint(view, event.clientX, event.clientY)) {
            return true;
          }
          const marginBand = pageBandMarginAtPoint(view, event.clientX, event.clientY);
          if (marginBand !== null) {
            event.preventDefault();
            event.stopPropagation();
            const win = view.dom.ownerDocument.defaultView;
            if (event.detail >= 2) {
              requestShellBandEdit(marginBand.part, marginBand.page, win);
            } else {
              requestShellBandSelect(marginBand.part, marginBand.page, win);
            }
            return true;
          }
          if (!(target instanceof HTMLElement)) {
            return false;
          }
          const hit = posAtCoordsForEditor(view, event.clientX, event.clientY);
          if (hit === null) {
            return false;
          }
          const index = blockIndexAtPos(view.state.doc, hit.pos);
          if (!pointerOverBlockContentBox(view, index, event.clientX, event.clientY)) {
            return false;
          }
          const node = view.state.doc.child(index);
          if (!node.isTextblock && !pointerPosInListItem(view.state.doc, index, hit.pos)) {
            return false;
          }
          if (node.isTextblock && !pointerHitsTextInk(view, event.clientX, event.clientY, hit.pos)) {
            const { doc } = view.state;
            if (!dispatchTextblockBlankCaret(view, event.clientX, event.clientY, hit.pos)) {
              try {
                view.dispatch(view.state.tr
                  .setSelection(TextSelection.create(doc, hit.pos))
                  .setMeta('pointer', true));
              } catch {
                return false;
              }
            }
            event.preventDefault();
            return true;
          }
          const { doc } = view.state;
          try {
            const tr = view.state.tr
              .setSelection(TextSelection.create(doc, hit.pos))
              .setMeta('pointer', true);
            view.dispatch(tr);
          } catch {
            return false;
          }
          return true;
        },
        dblclick(view, event) {
          if (event.button !== 0 || !pagesViewActive(view)) {
            return false;
          }
          const marginBand = pageBandMarginAtPoint(view, event.clientX, event.clientY);
          if (marginBand === null) {
            return false;
          }
          event.preventDefault();
          event.stopPropagation();
          requestShellBandEdit(marginBand.part, marginBand.page, view.dom.ownerDocument.defaultView);
          return true;
        },
      },
    },
    view(editorView) {
      let frame = 0;
      let destroyed = false;
      const runLayout = () => {
        if (!destroyed && !editorView.isDestroyed) {
          layoutPagination(editorView, host);
          if (pageBreakCaretScrollViews.has(editorView)) {
            pageBreakCaretScrollViews.delete(editorView);
            scrollCaretIntoPageRegion(editorView);
          }
        }
      };
      const schedule = (debounceTyping: boolean) => {
        if (destroyed) {
          return;
        }
        if (debounceTyping) {
          if (TYPING_LAYOUT_DEBOUNCE_MS > 0) {
            const existing = typingLayoutTimers.get(editorView);
            if (existing !== undefined) {
              clearTimeout(existing);
            }
            const timer = setTimeout(() => {
              typingLayoutTimers.delete(editorView);
              runLayout();
            }, TYPING_LAYOUT_DEBOUNCE_MS);
            typingLayoutTimers.set(editorView, timer);
            return;
          }
          if (frame !== 0) {
            return;
          }
          const winTyping = editorView.dom.ownerDocument.defaultView;
          if (winTyping === null) {
            runLayout();
            return;
          }
          frame = winTyping.requestAnimationFrame(() => {
            frame = 0;
            runLayout();
          });
          return;
        }
        const pending = typingLayoutTimers.get(editorView);
        if (pending !== undefined) {
          clearTimeout(pending);
          typingLayoutTimers.delete(editorView);
        }
        if (frame !== 0) {
          return;
        }
        const win = editorView.dom.ownerDocument.defaultView;
        if (win === null) {
          runLayout();
          return;
        }
        frame = win.requestAnimationFrame(() => {
          frame = 0;
          runLayout();
        });
      };
      const observer = new ResizeObserver(() => {
        caches.delete(editorView);
        schedule(false);
      });
      observer.observe(editorView.dom);
      return {
        update(view, previous) {
          if (view.state.doc.eq(previous.doc) && view.state.selection.eq(previous.selection)) {
            return;
          }
          const typing = view.state.doc.eq(previous.doc) === false
            && docStructureUnchanged(previous.doc, view.state.doc);
          schedule(typing);
        },
        destroy() {
          destroyed = true;
          observer.disconnect();
          const pending = typingLayoutTimers.get(editorView);
          if (pending !== undefined) {
            clearTimeout(pending);
            typingLayoutTimers.delete(editorView);
          }
          const win = editorView.dom.ownerDocument.defaultView;
          if (frame !== 0 && win !== null) {
            win.cancelAnimationFrame(frame);
          }
          caches.delete(editorView);
        },
      };
    },
  });
}

export function layoutPagination(view: EditorView, host: PaginationHost): PageLayoutReport {
  if (view.isDestroyed) {
    return EMPTY;
  }
  if (layoutRunning.get(view) === true) {
    return currentReport(view);
  }
  layoutRunning.set(view, true);
  try {
  const box = host.getBox();
  const mode = host.getMode();
  const width = Math.round(view.dom.clientWidth);
  if (width < 1) {
    return currentReport(view);
  }
  const zoomFactor = pageZoomFactorForView(view);
  const layoutBox = pageBoxAtZoom100(box, zoomFactor);
  const boxKey = `${layoutBox.pageWidth}:${layoutBox.pageHeight}:${layoutBox.marginTop}:${layoutBox.marginRight}:${layoutBox.marginBottom}:${layoutBox.marginLeft}:${layoutBox.gap}:${zoomFactor}`;
  const hasColumns = view.dom.querySelector('.columns-block') !== null;
  clearColumnPageFlow(view);
  clearTablePageFlow(view);
  let units: FlowUnit[];
  let layout: ReturnType<typeof paginateFlow>;
  const cached = caches.get(view);
  const breakCountChanged = cached !== undefined
    && !cached.doc.eq(view.state.doc)
    && pageBreakCount(cached.doc) !== pageBreakCount(view.state.doc);
  if (
    cached !== undefined
    && cached.doc.eq(view.state.doc)
    && cached.width === width
    && cached.boxKey === boxKey
    && !hasColumns
  ) {
    units = cached.units;
    layout = cached.layout;
  } else {
    // Column rows reflow across pages, so a document with columns is always measured in full.
    const structureUnchanged = cached !== undefined
      && docStructureUnchanged(cached.doc, view.state.doc);
    const reusable = hasColumns
      || cached?.boxKey !== boxKey
      || breakCountChanged
      || !structureUnchanged
      ? undefined
      : cached;
    let measured = measureFlow(view, layoutBox, reusable, view.state.selection.head, zoomFactor);
    if (mode === 'pages' && hasColumns) {
      const initial = paginateFlow(measured.units, layoutBox);
      applyColumnPageFlow(view, box, initial.pageCount, mode);
      measured = measureFlow(view, layoutBox, undefined, view.state.selection.head, zoomFactor);
    }
    units = measured.units;
    layout = paginateFlow(units, layoutBox);
    if (
      mode === 'pages'
      && layout.pageCount <= 1
      && contentOverflowsSinglePageArea(view, layoutBox, zoomFactor)
    ) {
      caches.delete(view);
      measured = measureFlow(view, layoutBox, undefined, view.state.selection.head, zoomFactor);
      units = measured.units;
      layout = paginateFlow(units, layoutBox);
    }
    caches.set(view, {
      doc: view.state.doc,
      width,
      boxKey,
      units,
      segments: measured.segments,
      endCursor: measured.endCursor,
      layout,
    });
  }
  const page = Math.min(
    pageIndexAt(units, layout.unitPage, view.state.selection.head) + 1,
    layout.pageCount,
  );
  const pageCount = layout.pageCount;
  const label = pageCountLabel(page, pageCount);
  const signature = decorationSignature(mode, layout);
  const previous = paginationKey.getState(view.state) ?? EMPTY;
  applySheetBox(view, mode, box, pageCount);
  const spacerPaintZoom = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
  const changed = previous.signature !== signature
    || previous.page !== page
    || previous.label !== label
    || previous.pageCount !== pageCount
    || previous.spacerPaintZoom !== spacerPaintZoom;
    if (changed) {
      const reuseDecorations = previous.signature === signature
        && !breakCountChanged
        && previous.spacerPaintZoom === spacerPaintZoom;
      const decorations = reuseDecorations
        ? previous.decorations
        : mode === 'pages'
          ? decorationsFor(view.state.doc, layout, layoutBox, spacerPaintZoom)
          : DecorationSet.empty;
      const next: PaginationState = {
        decorations,
        signature,
        pageCount,
        page,
        label,
        spacerPaintZoom,
      };
      view.dispatch(view.state.tr
        .setMeta('addToHistory', false)
        .setMeta(paginationKey, next));
    }
    host.onLayout({ pageCount, page, label });
    if (mode === 'pages') {
      if (hasColumns) {
        applyColumnPageFlow(view, box, layout.pageCount, mode);
      } else {
        clearColumnPageFlow(view);
      }
      applyTablePageFlow(view, box, layout, units);
    } else {
      clearColumnPageFlow(view);
      clearTablePageFlow(view);
    }
    return { pageCount, page, label };
  } finally {
    layoutRunning.set(view, false);
  }
}

export function paginationSnapshot(view: EditorView): PageLayoutReport {
  return currentReport(view);
}

function currentReport(view: EditorView): PageLayoutReport {
  const state = paginationKey.getState(view.state);
  if (state === undefined) {
    return { pageCount: 1, page: 1, label: pageCountLabel(1, 1) };
  }
  return { pageCount: state.pageCount, page: state.page, label: state.label };
}

function decorationSignature(mode: 'pages' | 'pageless', layout: PageLayout): string {
  if (mode !== 'pages') {
    return `pageless:${layout.pageCount}`;
  }
  const parts = layout.spacers.map((spacer) => `${spacer.where}:${spacer.pos}:${Math.round(spacer.height)}`);
  return `pages:${layout.pageCount}:${parts.join('|')}`;
}

export function paginationWidgetPos(doc: ProseNode, pos: number): number | null {
  if (pos < 0 || pos > doc.content.size) {
    return null;
  }
  const $pos = doc.resolve(pos);
  const listParent = $pos.parent.type.name;
  if (listParent === 'bullet_list' || listParent === 'ordered_list' || listParent === 'checklist') {
    const after = $pos.nodeAfter;
    if (after !== null && (after.type.name === 'list_item' || after.type.name === 'checklist_item')) {
      return pos + 1;
    }
  }
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const name = $pos.node(depth).type.name;
    if (name === 'code_block') {
      const blockStart = $pos.before(depth);
      return pos > blockStart ? pos : blockStart;
    }
    if (name === 'list_item' || name === 'checklist_item') {
      // Gap widgets cannot be direct children of <ul>/<ol>; place them inside the item.
      return $pos.before(depth) + 1;
    }
  }
  return pos;
}

function decorationsFor(
  doc: ProseNode,
  layout: PageLayout,
  box: PageBox,
  zoomFactor: number,
): DecorationSet {
  const decorations = [];
  const paint = (spacer: LayoutSpacer, layoutBox: PageBox) => {
    const base = spacerRenderHeight(spacer, layoutBox);
    return Number.isFinite(zoomFactor) && zoomFactor > 0 && zoomFactor !== 1
      ? base * zoomFactor
      : base;
  };
  for (const spacer of layout.spacers) {
    if (spacer.height < 1 || spacer.pos < 0 || spacer.pos > doc.content.size) {
      continue;
    }
    const height = paint(spacer, box);
    if (spacer.where === 'break') {
      const node = doc.nodeAt(spacer.pos);
      if (node === null || node.type.name !== 'page_break') {
        continue;
      }
      const afterBreak = spacer.pos + node.nodeSize;
      decorations.push(Decoration.widget(afterBreak, () => spacerElement(height), {
        side: -1,
        ignoreSelection: true,
        key: `page-gap-${spacer.pos}-${Math.round(height)}`,
      }));
      continue;
    }
    const widgetPos = paginationWidgetPos(doc, spacer.pos);
    if (widgetPos === null) {
      continue;
    }
    decorations.push(Decoration.widget(widgetPos, () => spacerElement(height), {
      side: -1,
      ignoreSelection: true,
      key: `page-gap-${widgetPos}-${Math.round(height)}`,
    }));
  }
  return DecorationSet.create(doc, decorations);
}

function spacerElement(height: number): HTMLElement {
  const element = document.createElement('span');
  element.className = 'page-flow-spacer';
  element.setAttribute('contenteditable', 'false');
  element.setAttribute('aria-hidden', 'true');
  element.style.height = `${height}px`;
  return element;
}

function applySheetBox(view: EditorView, mode: 'pages' | 'pageless', box: PageBox, pageCount: number): void {
  const sheet = view.dom;
  const canvas = sheet.closest('.page-canvas');
  if (canvas instanceof HTMLElement) {
    canvas.style.setProperty('--page-pad-top', `${box.marginTop}px`);
    canvas.style.setProperty(
      '--page-pad-right',
      mode === 'pageless' ? '0px' : `${box.marginRight}px`,
    );
    canvas.style.setProperty('--page-pad-bottom', `${box.marginBottom}px`);
    canvas.style.setProperty(
      '--page-pad-left',
      mode === 'pageless' ? '0px' : `${box.marginLeft}px`,
    );
    if (mode === 'pages') {
      canvas.style.setProperty('--page-stack-height', `${sheetStackHeight(pageCount, box)}px`);
    } else {
      canvas.style.removeProperty('--page-stack-height');
    }
  }
  sheet.dataset.pageCount = String(pageCount);
}

type RawUnit = import('./paginate-measure.js').RawFlowUnit;

/** Space below the block before a page break, which the break's gap cannot reclaim. */
function blockMarginInsetsPx(dom: HTMLElement): { top: number; bottom: number } {
  const style = dom.ownerDocument.defaultView?.getComputedStyle(dom);
  if (style === undefined) {
    return { top: 0, bottom: 0 };
  }
  return {
    top: Math.max(0, Number.parseFloat(style.marginTop) || 0),
    bottom: Math.max(0, Number.parseFloat(style.marginBottom) || 0),
  };
}

/** Include block margins in raw bands so pagination breaks before the footer margin. */
function applySheetChildMargins(
  view: EditorView,
  blockIndex: number,
  raw: RawUnit[],
  blockPos: number,
  fallbackDom: HTMLElement,
): void {
  const host = blockContentElement(view, blockIndex) ?? fallbackDom;
  extendRawWithBlockMargins(raw, blockPos, host);
}

function extendRawWithBlockMargins(raw: RawUnit[], blockPos: number, dom: HTMLElement): void {
  const { top, bottom } = blockMarginInsetsPx(dom);
  if (top <= 0 && bottom <= 0) {
    return;
  }
  let first: number | null = null;
  let last: number | null = null;
  for (let index = 0; index < raw.length; index += 1) {
    const unit = raw[index];
    if (unit.blockPos !== blockPos) {
      continue;
    }
    if (first === null) {
      first = index;
    }
    last = index;
  }
  if (first === null || last === null) {
    return;
  }
  const firstUnit = raw[first];
  const lastUnit = raw[last];
  if (firstUnit.startsBlock && top > 0) {
    firstUnit.top -= top;
  }
  if (bottom > 0) {
    lastUnit.bottom += bottom;
  }
  if (firstUnit.blockHeight !== undefined) {
    firstUnit.blockHeight += top + bottom;
  }
}

function contentOverflowsSinglePageArea(
  view: EditorView,
  layoutBox: PageBox,
  zoomFactor: number,
): boolean {
  const scale = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
  const limit = textAreaHeight(layoutBox);
  for (let index = 0; index < view.state.doc.childCount; index += 1) {
    const el = blockContentElement(view, index) ?? view.nodeDOM(blockPosForIndex(view.state.doc, index));
    if (!(el instanceof HTMLElement)) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    const margins = blockMarginInsetsPx(el);
    const height = rect.height / scale + margins.top + margins.bottom;
    if (height > limit + 2) {
      return true;
    }
  }
  return false;
}

function blockPosForIndex(doc: ProseNode, blockIndex: number): number {
  let pos = 0;
  doc.forEach((_child, offset, index) => {
    if (index === blockIndex) {
      pos = offset;
    }
  });
  return pos;
}

function marginBeforeBreak(view: EditorView, pos: number): number {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) {
    return 0;
  }
  let previous = dom.previousElementSibling;
  while (previous instanceof HTMLElement && previous.classList.contains('page-flow-spacer')) {
    previous = previous.previousElementSibling;
  }
  if (!(previous instanceof HTMLElement)) {
    return 0;
  }
  if (
    previous.classList.contains('structured-block')
    || previous.dataset.blockType === 'table'
    || previous.dataset.blockType === 'image'
    || previous.classList.contains('table-block')
    || previous.classList.contains('image-block')
  ) {
    return 0;
  }
  const style = view.dom.ownerDocument.defaultView?.getComputedStyle(previous);
  return style === undefined ? 0 : Number.parseFloat(style.marginBottom) || 0;
}

function markCollapsedCaretParagraphs(view: EditorView): void {
  view.state.doc.forEach((node, offset, index) => {
    const dom = view.nodeDOM(offset);
    if (!(dom instanceof HTMLElement) || dom.tagName !== 'P') {
      return;
    }
    if (!emptyParagraphBetweenStructured(view.state.doc, index, node)) {
      delete dom.dataset.caretOnly;
      return;
    }
    dom.dataset.caretOnly = 'true';
  });
}

function measureFlow(
  view: EditorView,
  box: PageBox,
  cached: MeasureCache | undefined,
  caretHead: number,
  zoomFactor: number,
): MeasureFlowResult {
  const sheet = view.dom;
  sheet.classList.add('page-measuring');
  // Collapse the empty caret between blocks before reading line boxes, so a
  // table and the image on the next page are not separated by that line.
  markCollapsedCaretParagraphs(view);
  // Spacers and page-break gaps are hidden so line heights stay the unpaginated flow.
  void sheet.offsetHeight;
  try {
    const style = view.dom.ownerDocument.defaultView?.getComputedStyle(sheet);
    const padTop = style === undefined ? 0 : Number.parseFloat(style.paddingTop) || 0;
    const contentTop = sheet.getBoundingClientRect().top + padTop;
    const blockCount = view.state.doc.childCount;
    const structureUnchanged = cached !== undefined
      && docStructureUnchanged(cached.doc, view.state.doc);
    const fromBlockIndex = cached !== undefined && !cached.doc.eq(view.state.doc)
      ? firstChangedBlockIndex(cached.doc, view.state.doc)
      : 0;
    const reuse = fromBlockIndex > 0
      && cached !== undefined
      && cached.segments.length >= fromBlockIndex
      && cached.width === Math.round(view.dom.clientWidth);
    const prefix = reuse ? prefixSegments(cached.segments, fromBlockIndex) : [];
    const initialCursor = reuse
      ? cursorBeforeBlock(prefix, fromBlockIndex, contentTop)
      : contentTop;

    let segments: BlockSegment[];
    let endCursor: number;
    const incremental = fromBlockIndex > 0
      && cached !== undefined
      && !cached.doc.eq(view.state.doc)
      && structureUnchanged
      && reuse;
    if (incremental) {
      let runningCursor = initialCursor;
      const measureBlock = (blockIndex: number): BlockSegment => {
        const segment = measureBlockAt(view, box, blockIndex, runningCursor, zoomFactor);
        runningCursor = segment.cursorAfter;
        return segment;
      };
      const caretIndex = caretBlockIndex(view.state.doc, caretHead);
      const tailReusable = tailBlocksUnchanged(cached.doc, view.state.doc, fromBlockIndex);
      const stable = measureThroughStableBlock(
        box,
        blockCount,
        fromBlockIndex,
        caretIndex,
        cached.layout,
        cached.units,
        cached.segments,
        tailReusable,
        measureBlock,
        contentTop,
        prefix,
      );
      segments = stable.segments;
      endCursor = stable.endCursor;
    } else {
      segments = [];
      endCursor = contentTop;
      for (let blockIndex = 0; blockIndex < blockCount; blockIndex += 1) {
        const segment = measureBlockAt(view, box, blockIndex, endCursor, zoomFactor);
        segments.push(segment);
        endCursor = segment.cursorAfter;
      }
    }

    return {
      units: scaleFlowUnitsToLayout(concatFlowUnits(segments), zoomFactor),
      segments,
      endCursor,
    };
  } finally {
    sheet.classList.remove('page-measuring');
    view.state.doc.forEach((node, offset, index) => {
      if (node.type.name !== 'paragraph') {
        return;
      }
      const dom = view.nodeDOM(offset);
      if (!(dom instanceof HTMLElement)) {
        return;
      }
      if (!emptyParagraphBetweenStructured(view.state.doc, index, node)) {
        delete dom.dataset.caretOnly;
      }
    });
  }
}

function emptyParagraphBetweenStructured(doc: ProseNode, blockIndex: number, node: ProseNode): boolean {
  if (node.type.name !== 'paragraph' || node.content.size > 0) {
    return false;
  }
  const prev = blockIndex > 0 ? doc.child(blockIndex - 1) : null;
  const next = blockIndex < doc.childCount - 1 ? doc.child(blockIndex + 1) : null;
  // Only the gap sandwiched between two structured blocks collapses.
  // The paragraph after the last one is the line the caret stays on.
  return prev?.type.name === 'structured_block' && next?.type.name === 'structured_block';
}

function measureBlockAt(
  view: EditorView,
  box: PageBox,
  blockIndex: number,
  startCursor: number,
  zoomFactor: number,
): BlockSegment {
  const node = view.state.doc.child(blockIndex);
  let blockPos = 0;
  view.state.doc.forEach((child, offset) => {
    if (child === node) {
      blockPos = offset;
    }
  });
  const heightScale = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
  const sheet = view.dom;
  const sheetStyle = sheet.ownerDocument.defaultView?.getComputedStyle(sheet);
  const padTop = sheetStyle === undefined ? 0 : Number.parseFloat(sheetStyle.paddingTop) || 0;
  const contentTop = sheet.getBoundingClientRect().top + padTop;
  const pageContentBottom = contentTop + textAreaHeight(box) * heightScale;
  const raw = collectRawForNode(view, box, node, blockPos, blockIndex, zoomFactor, startCursor);
  const { units, cursorAfter } = flowUnitsFromRaw(view, raw, startCursor, pageContentBottom);
  return { blockIndex, blockPos, units, cursorAfter };
}

const MEASURE_TEXT_SLACK_PX = 1;

export function flowUnitsFromRaw(
  view: EditorView,
  raw: RawUnit[],
  startCursor: number,
  pageContentBottom?: number,
): { units: FlowUnit[]; cursorAfter: number } {
  let cursor = startCursor;
  const units: FlowUnit[] = [];
  for (const item of raw) {
    if (item.kind === 'page-break') {
      const leadingMargin = marginBeforeBreak(view, item.pos);
      units.push({
        kind: 'page-break',
        pos: item.pos,
        blockPos: item.blockPos,
        height: 0,
        startsBlock: true,
        leadingMargin,
      });
      cursor += leadingMargin;
      continue;
    }
    const bottom = item.bottom;
    const bandHeight = Math.max(0, item.bottom - item.top);
    const stackedHeight = bottom <= cursor ? bandHeight : Math.max(bandHeight, bottom - cursor);
    const height = item.atomic === true && item.startsBlock === true
      ? stackedHeight
      : bottom <= cursor
        ? 0
        : bottom - cursor;
    let tableStartsPastPageContent = item.tableStartsPastPageContent;
    if (
      tableStartsPastPageContent === true
      && pageContentBottom !== undefined
      && cursor >= pageContentBottom - MEASURE_TEXT_SLACK_PX
    ) {
      tableStartsPastPageContent = undefined;
    }
    units.push({
      kind: 'line',
      pos: item.pos,
      blockPos: item.blockPos,
      height,
      startsBlock: item.startsBlock,
      columnsInternal: item.columnsInternal,
      atomic: item.atomic,
      spacerAtBlock: item.spacerAtBlock,
      blockFitsOnePage: item.blockFitsOnePage,
      blockHeight: item.blockHeight,
      tableInternal: item.tableInternal,
      tableRowIndex: item.tableInternal === true ? item.tableRowIndex : undefined,
      tableStartsPastPageContent: item.tableInternal === true ? tableStartsPastPageContent : undefined,
      listItemInternal: item.listItemInternal,
      listItemFirstLine: item.listItemFirstLine,
      listItemPos: item.listItemPos,
      listItemFitsOnePage: item.listItemFitsOnePage,
      listItemHeight: item.listItemHeight,
    });
    if (bottom > cursor) {
      cursor = bottom;
    }
  }
  return { units, cursorAfter: cursor };
}

function collectRawForNode(
  view: EditorView,
  box: PageBox,
  node: ProseNode,
  pos: number,
  blockIndex: number,
  zoomFactor: number,
  stackTopBeforeBlock: number,
): RawUnit[] {
  const raw: RawUnit[] = [];
  const walk = (inner: ProseNode, innerPos: number) => {
    if (inner.type.name === 'page_break') {
      raw.push({
        kind: 'page-break',
        pos: innerPos,
        blockPos: innerPos,
        top: 0,
        bottom: 0,
        startsBlock: true,
      });
      return;
    }
    if (inner.isTextblock || inner.isLeaf) {
      measureBlock(view, inner, innerPos, raw, box, blockIndex, zoomFactor, stackTopBeforeBlock);
      return;
    }
    inner.forEach((child, offset) => {
      walk(child, innerPos + 1 + offset);
    });
  };
  walk(node, pos);
  return raw;
}

function measureColumnsBlock(_view: EditorView, dom: HTMLElement, pos: number, raw: RawUnit[], box: PageBox): void {
  const rowBox = dom.getBoundingClientRect();
  if (rowBox.height <= 0) {
    return;
  }
  const limit = textAreaHeight(box);
  const segments = columnRowSegmentHeights(rowBox.height, limit);
  let top = rowBox.top;
  segments.forEach((height, index) => {
    const bottom = top + height;
    raw.push({
      kind: 'line',
      pos,
      blockPos: pos,
      top,
      bottom,
      startsBlock: index === 0,
      columnsInternal: true,
    });
    top = bottom;
  });
}

function measureBlock(
  view: EditorView,
  node: ProseNode,
  pos: number,
  raw: RawUnit[],
  box: PageBox,
  blockIndex: number,
  zoomFactor: number,
  stackTopBeforeBlock: number,
): void {
  const heightScale = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) {
    return;
  }
  if (dom.classList.contains('columns-block')) {
    measureColumnsBlock(view, dom, pos, raw, box);
    return;
  }
  const structuredType = structuredBlockType(node);
  if (structuredType === 'table') {
    const sheet = view.dom;
    const sheetStyle = sheet.ownerDocument.defaultView?.getComputedStyle(sheet);
    const padTop = sheetStyle === undefined ? 0 : Number.parseFloat(sheetStyle.paddingTop) || 0;
    const contentTop = sheet.getBoundingClientRect().top + padTop;
    const pageContentBottom = contentTop + textAreaHeight(box) * heightScale;
    const rows = measureTableRows(dom, pos, pageContentBottom, stackTopBeforeBlock);
    const tableRect = dom.getBoundingClientRect();
    const tableMargins = blockMarginInsetsPx(dom);
    const tableHeight = tableRect.height / heightScale + tableMargins.top + tableMargins.bottom;
    const limit = textAreaHeight(box);
    const tableFitsOnePage = tableHeight > 0 && tableHeight <= limit + 1;
    if (rows.length === 1) {
      rows[0].blockFitsOnePage = tableFitsOnePage;
      rows[0].blockHeight = tableFitsOnePage ? tableHeight : undefined;
      if (tableFitsOnePage) {
        rows[0].spacerAtBlock = true;
      }
    } else if (tableFitsOnePage) {
      rows[0].blockFitsOnePage = true;
      rows[0].blockHeight = tableHeight;
    }
    raw.push(...rows);
    applySheetChildMargins(view, blockIndex, raw, pos, dom);
    return;
  }
  if (structuredType !== null && isAtomicStructuredType(structuredType)) {
    const rect = dom.getBoundingClientRect();
    const limit = textAreaHeight(box);
    const margins = blockMarginInsetsPx(dom);
    const blockHeight = rect.height / heightScale + margins.top + margins.bottom;
    const fitsOnePage = blockHeight > 0 && blockHeight <= limit + 1;
    raw.push({
      ...measureElementBand(dom, pos, pos, true, true),
      blockFitsOnePage: fitsOnePage,
      blockHeight: fitsOnePage ? blockHeight : undefined,
    });
    applySheetChildMargins(view, blockIndex, raw, pos, dom);
    return;
  }
  if (node.type.name === 'code_block') {
    const pre = codeBlockContentElement(dom);
    const contentStart = pos + 1;
    const lineStartAt = (rect: DOMRect, fallback: number) => lineStart(view, rect, fallback);
    raw.push(...measureCodeBlockLines(pre, contentStart, pos, box, lineRects, lineStartAt, heightScale));
    applySheetChildMargins(view, blockIndex, raw, pos, dom);
    return;
  }
  if (node.type.name === 'horizontal_rule' || node.type.name === 'foreign_block') {
    raw.push(measureElementBand(dom, pos, pos, true, true));
    applySheetChildMargins(view, blockIndex, raw, pos, dom);
    return;
  }
  const contentStart = pos + 1;
  const caretOnly = emptyParagraphBetweenStructured(view.state.doc, blockIndex, node);
  const $block = view.state.doc.resolve(pos);
  let listRootPos: number | null = null;
  let listItemPos: number | null = null;
  let listItemStartsBlock = true;
  for (let depth = $block.depth; depth > 0; depth -= 1) {
    const name = $block.node(depth).type.name;
    if (name === 'list_item' || name === 'checklist_item') {
      listItemStartsBlock = $block.index(depth) === 0;
      listItemPos = $block.before(depth);
      for (let parent = depth - 1; parent > 0; parent -= 1) {
        const parentName = $block.node(parent).type.name;
        if (parentName === 'bullet_list' || parentName === 'ordered_list' || parentName === 'checklist') {
          listRootPos = $block.before(parent);
          break;
        }
      }
      break;
    }
  }
  const unitBlockPos = listRootPos !== null && listItemStartsBlock ? listRootPos : pos;
  const limit = textAreaHeight(box);
  let listItemHeight: number | undefined;
  let listItemFitsOnePage: boolean | undefined;
  if (listItemPos !== null) {
    const listItemEl = dom.closest('li[data-list-item], li[data-checklist-item]');
    if (listItemEl instanceof HTMLElement) {
      const itemRect = listItemEl.getBoundingClientRect();
      const itemMargins = blockMarginInsetsPx(listItemEl);
      listItemHeight = itemRect.height / heightScale + itemMargins.top + itemMargins.bottom;
      listItemFitsOnePage = listItemHeight > 0 && listItemHeight <= limit + 1;
    }
  }
  const listLineMeta = (
    lineIndex: number,
  ): Pick<RawUnit, 'listItemInternal' | 'listItemFirstLine' | 'listItemPos' | 'listItemFitsOnePage' | 'listItemHeight'> => (
    listItemPos === null
      ? {}
      : {
          listItemInternal: true,
          listItemFirstLine: lineIndex === 0,
          listItemPos,
          listItemFitsOnePage: lineIndex === 0 ? listItemFitsOnePage : undefined,
          listItemHeight: lineIndex === 0 ? listItemHeight : undefined,
        }
  );
  const blockRect = dom.getBoundingClientRect();
  const margins = blockMarginInsetsPx(dom);
  const blockHeight = blockRect.height / heightScale + margins.top + margins.bottom;
  const fitsOnePage = blockHeight > 0
    && blockHeight <= limit + 1
    && node.type.name !== 'list_item'
    && node.type.name !== 'checklist_item'
    && listRootPos === null;
  const exceedsOnePage = blockHeight > limit + 1;
  const paragraphBandSplit = exceedsOnePage && dom.closest('td, th, .table-cell-input') === null;
  let rects = caretOnly ? [] : lineRects(dom);
  if (paragraphBandSplit && rects.length > 0) {
    rects = segmentTallLineRects(rects, limit, heightScale, dom);
  }
  if (rects.length === 0) {
    const rect = dom.getBoundingClientRect();
    if (caretOnly || rect.height <= 0) {
      raw.push({
        kind: 'line',
        pos: node.isTextblock ? contentStart : pos,
        blockPos: unitBlockPos,
        top: rect.top,
        bottom: rect.top,
        startsBlock: listRootPos === null ? true : listItemStartsBlock,
        blockFitsOnePage: fitsOnePage,
        blockHeight: fitsOnePage ? blockHeight : undefined,
        spacerAtBlock: fitsOnePage ? true : undefined,
        ...listLineMeta(0),
      });
      applySheetChildMargins(view, blockIndex, raw, unitBlockPos, dom);
      return;
    }
    const tallBands = paragraphBandSplit
      ? segmentTallLineRects([rect], limit, heightScale, dom)
      : [rect];
    tallBands.forEach((band, index) => {
      raw.push({
        kind: 'line',
        pos: node.isTextblock ? contentStart : pos,
        blockPos: unitBlockPos,
        top: band.top,
        bottom: band.bottom,
        startsBlock: listRootPos === null ? index === 0 : listItemStartsBlock && index === 0,
        blockFitsOnePage: fitsOnePage && index === 0 ? true : undefined,
        blockHeight: fitsOnePage && index === 0 ? blockHeight : undefined,
        spacerAtBlock: fitsOnePage && index === 0 ? true : undefined,
        ...listLineMeta(index),
      });
    });
    applySheetChildMargins(view, blockIndex, raw, unitBlockPos, dom);
    return;
  }
  rects.forEach((rect, index) => {
    const at = index === 0
      ? (node.isTextblock ? contentStart : pos)
      : lineStart(view, rect, contentStart);
    raw.push({
      kind: 'line',
      pos: at,
      blockPos: unitBlockPos,
      top: rect.top,
      bottom: rect.bottom,
      startsBlock: listRootPos === null ? index === 0 : listItemStartsBlock && index === 0,
      blockFitsOnePage: fitsOnePage ? true : undefined,
      blockHeight: fitsOnePage && index === 0 ? blockHeight : undefined,
      spacerAtBlock: fitsOnePage && index === 0 ? true : undefined,
      ...listLineMeta(index),
    });
  });
  applySheetChildMargins(view, blockIndex, raw, unitBlockPos, dom);
}

function lineRects(element: HTMLElement): DOMRect[] {
  const rects: DOMRect[] = [];
  const doc = element.ownerDocument;
  const range = doc.createRange();
  const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (text.textContent === null || text.textContent.length === 0) {
      continue;
    }
    if (text.parentElement?.closest('.page-flow-spacer, .bubble, .drawing-toolbar, .bubble-layer') !== null) {
      continue;
    }
    range.selectNodeContents(text);
    for (const rect of range.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) {
        continue;
      }
      const last = rects[rects.length - 1];
      if (last !== undefined && Math.abs(last.top - rect.top) < 1) {
        const left = Math.min(last.left, rect.left);
        const top = Math.min(last.top, rect.top);
        const right = Math.max(last.right, rect.right);
        const bottom = Math.max(last.bottom, rect.bottom);
        rects[rects.length - 1] = new DOMRect(left, top, right - left, bottom - top);
      } else {
        rects.push(new DOMRect(rect.left, rect.top, rect.width, rect.height));
      }
    }
  }
  if (rects.length > 0) {
    return rects;
  }
  const box = element.getBoundingClientRect();
  if (box.height > 0) {
    return [new DOMRect(box.left, box.top, box.width, box.height)];
  }
  return [];
}

function lineStart(view: EditorView, rect: DOMRect, fallback: number): number {
  const x = rect.left + Math.min(2, Math.max(0, rect.width / 2));
  const y = rect.top + rect.height / 2;
  const doc = view.dom.ownerDocument;
  const range = typeof doc.caretRangeFromPoint === 'function' ? doc.caretRangeFromPoint(x, y) : null;
  if (range !== null) {
    try {
      const pos = view.posAtDOM(range.startContainer, range.startOffset);
      if (pos > 0) {
        return pos;
      }
    } catch {
      // The point missed the text. Fall through to the block start.
    }
  }
  const found = view.posAtCoords({ left: x, top: y });
  return found?.pos ?? fallback;
}

export function defaultPageBox(): PageBox {
  return letterPageBox();
}
