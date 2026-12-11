import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import type { Stroke } from '../../../shared/schema/types.js';
import {
  DEFAULT_INK,
  DEFAULT_PEN_SIZE,
  isHighlighterStroke,
  scaleStrokes,
  type DrawingTool,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import { blockGapCaretAfterBlock, clearBlockGapCaret } from '../../editor/block-gap-caret.js';
import { enterAfterSelectedBlockCommand, landCaretAfterExitBlock } from '../../editor/structured-block-caret.js';
import { renderStrokeElement } from '../../../shared/drawing/render.js';
import { blockStartPos } from '../table/position.js';
import { DEFAULT_DRAWING_WIDTH, parseDrawingPayload } from './document.js';
import { attachStructuredFrameResize } from '../structured/frame-resize-handles.js';
import { structuredColumnWidthPx } from '../structured/content-width.js';
import '../structured/structured-frame.css';
import { applyStructuredBlockLayoutStyles } from '../structured/block-layout-payload.js';
import { drawingBlockFromAttrs, drawingMenuCommand } from './commands.js';
import { stringifyPayload } from '../structured/payload.js';
import { drawingPayloadFromBlock } from './document.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { registerSharedBlockLayoutTools } from '../bubble/shared-block-layout-tools.js';
import { DrawingToolbar } from './toolbar.js';
import { bindStrokeSurface } from './stroke-surface.js';
import './drawing.css';
import '../bubble/bubble.css';
import { dockBubbleRoot, globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { syncGlobalBlockToolbar } from '../../editor/global-block-toolbar-plugin.js';
import { syncBlockFocusRing, bubbleInteractionTarget } from '../bubble/block-focus.js';
import { colorPickerOpen } from '../bubble/color-swatch-menu.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import { drawingPassesHoverEvent } from './hover-events.js';

const MIN_DRAWING_HEIGHT = 120;
const MAX_DRAWING_HEIGHT = 8000;
const MIN_DRAWING_WIDTH = 120;
const MAX_DRAWING_WIDTH = 8000;

const DRAWING_PAD_STROKE_OPTIONS = { useDocumentColors: true } as const;

interface ToolState {
  tool: DrawingTool;
  color: string;
  widthKey: PenWidthKey;
  width?: number;
}

export class DrawingBlockView implements NodeView {
  dom: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  private toolbar: HTMLElement;

  private drawingToolbar!: DrawingToolbar;

  private unbindSurface: (() => void) | null = null;

  private surface: HTMLElement;

  private svg: SVGSVGElement;

  private liveLayer: SVGGElement;

  private padFrame: HTMLTableElement;

  private padHost: HTMLElement;

  private detachFrameResize: (() => void) | null = null;

  private expandedPadOnce = false;

  private livePadWidth = 0;

  private livePadHeight = 0;

  private toolState: ToolState = {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium',
    width: DEFAULT_PEN_SIZE,
  };

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'drawing-block structured-block block-bubble-host';
    this.dom.dataset.blockType = 'drawing';
    this.surface = document.createElement('div');
    this.surface.className = 'drawing-surface';
    this.surface.setAttribute('role', 'img');
    this.surface.setAttribute('aria-label', 'Drawing pad');
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.liveLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.liveLayer.setAttribute('class', 'drawing-live-stroke');
    this.svg.append(this.liveLayer);
    this.surface.append(this.svg);
    this.toolbar = this.buildToolbar();
    const cell = document.createElement('th');
    cell.className = 'drawing-pad-cell';
    cell.setAttribute('scope', 'row');
    cell.append(this.surface);
    const row = document.createElement('tr');
    row.append(cell);
    const body = document.createElement('tbody');
    body.append(row);
    const frame = document.createElement('table');
    frame.className = 'drawing-pad-frame';
    frame.setAttribute('role', 'presentation');
    this.padFrame = frame;
    frame.append(body);
    this.padHost = document.createElement('div');
    this.padHost.className = 'drawing-pad-host structured-content-frame';
    this.padHost.append(frame);
    this.dom.append(this.toolbar, this.padHost);
    this.detachFrameResize = attachStructuredFrameResize({
      host: this.padHost,
      minWidth: MIN_DRAWING_WIDTH,
      maxWidth: MAX_DRAWING_WIDTH,
      minHeight: MIN_DRAWING_HEIGHT,
      maxHeight: MAX_DRAWING_HEIGHT,
      readSize: () => {
        const drawing = this.drawingData();
        const width = drawing?.width ?? this.livePadWidth;
        const height = drawing?.height ?? this.livePadHeight;
        return {
          width: width > 0 ? width : MIN_DRAWING_WIDTH,
          height: height > 0 ? height : MIN_DRAWING_HEIGHT,
        };
      },
      onPreview: (size) => {
        this.livePadWidth = size.width;
        this.livePadHeight = size.height;
        this.applyPreviewFrame(size.width, size.height);
      },
      onCommit: (size) => {
        const drawing = this.drawingData();
        if (drawing === null) {
          return;
        }
        const strokes = scaleStrokes(
          drawing.strokes,
          drawing.width,
          drawing.height,
          size.width,
          size.height,
        );
        this.commitDrawing({ strokes, width: size.width, height: size.height });
      },
      cornerLocksAspect: true,
    });
    this.bindSelectNode();
    this.bindSurface();
    this.bindThemeRefresh();
    this.render(node);
  }

  private themeObserver: MutationObserver | null = null;

  private themeMedia: MediaQueryList | null = null;

  private pendingToolbarFrame: number | null = null;

  private bindThemeRefresh(): void {
    const doc = this.view.dom.ownerDocument;
    const root = doc.documentElement;
    this.themeObserver = new MutationObserver(() => {
      this.renderStrokes();
      this.syncToolbar();
    });
    this.themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    const media = doc.defaultView?.matchMedia('(prefers-color-scheme: dark)');
    if (media !== undefined && media !== null) {
      this.themeMedia = media;
      media.addEventListener('change', this.onThemeMedia);
    }
  }

  private onThemeMedia = (): void => {
    this.renderStrokes();
    this.syncToolbar();
  };

  private runDrawingCommand(commandId: string): void {
    const command = drawingMenuCommand(commandId);
    if (command !== null) {
      command(this.view.state, this.view.dispatch.bind(this.view));
    }
  }

  private blockIndex(): number | null {
    const fromGetPos = this.getPos();
    const resolved = typeof fromGetPos === 'number'
      ? fromGetPos
      : this.view.posAtDOM(this.dom, 0);
    if (typeof resolved !== 'number' || resolved < 0) {
      return null;
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private drawingData() {
    return parseDrawingPayload(this.node.attrs);
  }

  private buildToolbar(): HTMLElement {
    const doc = this.view.dom.ownerDocument;
    this.drawingToolbar = new DrawingToolbar({
      getState: () => this.toolState,
      setState: (patch) => {
        this.toolState = { ...this.toolState, ...patch };
        this.syncToolbar();
      },
      onUndo: () => this.runDrawingCommand('drawing-undo'),
      onRedo: () => this.runDrawingCommand('drawing-redo'),
      onClear: () => {
        const drawing = this.drawingData();
        if (drawing !== null && drawing.strokes.length > 0) {
          const ok = this.view.dom.ownerDocument.defaultView?.confirm('Clear all strokes in this drawing pad?') ?? true;
          if (!ok) {
            return;
          }
        }
        this.runDrawingCommand('drawing-clear');
      },
      ownerDocument: doc,
      prepare: (bubble) => {
        registerSharedBlockLayoutTools(bubble, doc, this.view, { dividerId: 'div-drawing-layout' });
      },
    });
    this.drawingToolbar.root.classList.add('drawing-toolbar');
    this.surface.dataset.tool = this.toolState.tool;
    return this.drawingToolbar.root;
  }

  private syncToolbar(): void {
    this.surface.dataset.tool = this.toolState.tool;
    this.drawingToolbar.sync();
  }

  private commitDrawing(next: { strokes: Stroke[]; width?: number; height?: number }): void {
    const blockIndex = this.blockIndex();
    const drawing = this.drawingData();
    if (blockIndex === null || drawing === null) {
      return;
    }
    const merged = {
      ...drawing,
      strokes: next.strokes,
      width: next.width ?? drawing.width,
      height: next.height ?? drawing.height,
    };
    const pos = blockStartPos(this.view.state.doc, blockIndex);
    const payload = stringifyPayload(drawingPayloadFromBlock(merged as never));
    const tr = markCloseHistoryGroup(this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      payload,
    }));
    this.view.dispatch(tr);
  }

  private applyPreviewFrame(width: number, height: number): void {
    this.padHost.style.width = `min(${width}px, 100%)`;
    this.padHost.style.height = `${height}px`;
    this.padFrame.style.width = '100%';
    this.padFrame.style.height = '100%';
    this.surface.style.width = '100%';
    this.surface.style.height = '100%';
    this.surface.style.aspectRatio = '';
  }

  private applyPreviewSize(width: number, height: number): void {
    this.applyPreviewFrame(width, height);
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.svg.removeAttribute('width');
    this.svg.removeAttribute('height');
  }

  private renderStrokes(): void {
    const drawing = this.drawingData();
    if (drawing === null) {
      return;
    }
    while (this.svg.childNodes.length > 1) {
      this.svg.removeChild(this.svg.firstChild!);
    }
    const strokeLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const ordered = [
      ...drawing.strokes.map((stroke, index) => ({ stroke, index })).filter((item) => isHighlighterStroke(item.stroke)),
      ...drawing.strokes.map((stroke, index) => ({ stroke, index })).filter((item) => !isHighlighterStroke(item.stroke)),
    ];
    for (const item of ordered) {
      strokeLayer.append(renderStrokeElement(
        this.view.dom.ownerDocument,
        item.stroke,
        item.index,
        DRAWING_PAD_STROKE_OPTIONS,
      ));
    }
    this.svg.insertBefore(strokeLayer, this.liveLayer);
    this.applyPreviewSize(drawing.width, drawing.height);
  }

  private clampDrawingWidth(width: number): number {
    return Math.min(MAX_DRAWING_WIDTH, Math.max(MIN_DRAWING_WIDTH, Math.round(width)));
  }

  private maybeExpandToColumnWidth(): void {
    if (this.expandedPadOnce) {
      return;
    }
    const drawing = this.drawingData();
    if (drawing === null || drawing.strokes.length > 0) {
      return;
    }
    const columnPx = structuredColumnWidthPx(this.dom, DEFAULT_DRAWING_WIDTH);
    const target = this.clampDrawingWidth(columnPx);
    if (target <= drawing.width + 2) {
      return;
    }
    if (drawing.width < DEFAULT_DRAWING_WIDTH || drawing.width < target - 4) {
      this.expandedPadOnce = true;
      this.commitDrawing({ strokes: drawing.strokes, width: target, height: drawing.height });
    }
  }

  private blockStartSelectionPos(): number | null {
    const index = this.blockIndex();
    if (index === null) {
      return null;
    }
    let pos = 0;
    for (let i = 0; i < index; i += 1) {
      pos += this.view.state.doc.child(i).nodeSize;
    }
    return pos;
  }

  private selectDrawingBlock(): void {
    const fromPos = this.getPos();
    const pos = typeof fromPos === 'number' && fromPos >= 0
      ? fromPos
      : this.blockStartSelectionPos();
    if (pos === null) {
      return;
    }
    const index = this.blockIndex();
    const sel = this.view.state.selection;
    if (sel instanceof NodeSelection && sel.from === pos) {
      if (index !== null && blockGapCaretAfterBlock(this.view.state, index)) {
        this.view.dispatch(clearBlockGapCaret(this.view.state.tr).setMeta('pointer', true));
      }
      this.selectNode();
      return;
    }
    const tr = clearBlockGapCaret(this.view.state.tr)
      .setSelection(NodeSelection.create(this.view.state.doc, pos))
      .setMeta('pointer', true);
    this.view.dispatch(tr);
    this.selectNode();
    this.view.focus();
  }

  private bindSelectNode(): void {
    this.dom.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (bubbleInteractionTarget(target)) {
        return;
      }
      if (target instanceof HTMLElement && target.closest('.structured-frame-handle') !== null) {
        return;
      }
      this.selectDrawingBlock();
    });
  }

  private bindSurface(): void {
    this.unbindSurface = bindStrokeSurface({
      surface: this.surface,
      svg: this.svg,
      liveLayer: this.liveLayer,
      getLayer: () => this.drawingData(),
      onCommit: (strokes) => this.commitDrawing({ strokes }),
      getToolState: () => this.toolState,
      onPopoverClose: () => this.drawingToolbar.closePopover(),
      onUndo: () => this.runDrawingCommand('drawing-undo'),
      onRedo: () => this.runDrawingCommand('drawing-redo'),
      getRenderOptions: () => DRAWING_PAD_STROKE_OPTIONS,
    });

    this.surface.addEventListener('pointerdown', () => {
      this.selectDrawingBlock();
    });

    this.surface.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        enterAfterSelectedBlockCommand()(this.view.state, this.view.dispatch, this.view);
      }
    });

    this.surface.addEventListener('blur', () => {
      const doc = this.view.dom.ownerDocument;
      const active = doc.activeElement;
      if (active instanceof Node) {
        if (this.dom.contains(active) || this.toolbar.contains(active)) {
          return;
        }
        const row = doc.querySelector('[data-global-toolbar-row]');
        if (row instanceof HTMLElement && row.contains(active)) {
          return;
        }
      }
      const index = this.blockIndex();
      if (index === null) {
        return;
      }
      const { selection } = this.view.state;
      if (
        selection instanceof NodeSelection
        && selection.$from.index(0) === index
        && selection.node.attrs.blockType === 'drawing'
      ) {
        return;
      }
      queueMicrotask(() => landCaretAfterExitBlock(this.view, index));
    });
  }

  private syncSelectionChrome(): void {
    const fromPos = this.getPos();
    const pos = typeof fromPos === 'number' ? fromPos : null;
    const { selection } = this.view.state;
    const index = this.blockIndex();
    const gapAfter = index !== null && blockGapCaretAfterBlock(this.view.state, index);
    const nodeSelected = selection instanceof NodeSelection
      && pos !== null
      && selection.from === pos
      && !gapAfter;
    if (nodeSelected || gapAfter) {
      this.selectNode();
    } else {
      this.deselectNode();
    }
  }

  private render(node: ProseNode): void {
    this.node = node;
    const drawing = drawingBlockFromAttrs(node.attrs);
    if (drawing === null) {
      return;
    }
    this.dom.dataset.blockId = drawing.id;
    applyStructuredBlockLayoutStyles(this.dom, { align: drawing.align, indents: drawing.indents });
    this.livePadWidth = drawing.width;
    this.livePadHeight = drawing.height;
    this.applyPreviewFrame(drawing.width, drawing.height);
    this.renderStrokes();
    this.syncToolbar();
    const win = this.view.dom.ownerDocument.defaultView;
    if (win !== null) {
      win.requestAnimationFrame(() => this.maybeExpandToColumnWidth());
    }
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'drawing') {
      return false;
    }
    this.syncSelectionChrome();
    this.render(node);
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }

  stopEvent(event: Event): boolean {
    if (event instanceof KeyboardEvent) {
      return false;
    }
    if (drawingPassesHoverEvent(event.type)) {
      return false;
    }
    if (bubbleInteractionTarget(event.target)) {
      return true;
    }
    const target = event.target;
    if (!(target instanceof Node)) {
      return false;
    }
    if (
      (event.type === 'mousedown' || event.type === 'click' || event.type === 'pointerdown')
      && (target === this.surface || this.surface.contains(target)
        || (target instanceof HTMLElement && target.closest('.structured-frame-handle') !== null))
    ) {
      return false;
    }
    return this.dom.contains(target);
  }

  private scheduleToolbarSync(): void {
    const win = this.view.dom.ownerDocument.defaultView;
    if (this.pendingToolbarFrame !== null && win !== null) {
      win.cancelAnimationFrame(this.pendingToolbarFrame);
      this.pendingToolbarFrame = null;
    }
    if (win === null || typeof win.requestAnimationFrame !== 'function') {
      return;
    }
    this.pendingToolbarFrame = win.requestAnimationFrame(() => {
      this.pendingToolbarFrame = null;
      if (!this.view.dom.isConnected) {
        return;
      }
      this.syncToolbar();
      syncGlobalBlockToolbar(this.view);
    });
  }

  selectNode(): void {
    const index = this.blockIndex();
    if (index !== null && blockGapCaretAfterBlock(this.view.state, index)) {
      return;
    }
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    this.dom.classList.add('ProseMirror-selectednode');
    this.toolbar.classList.add('bubble--shown', 'bubble--portaled');
    const doc = this.view.dom.ownerDocument;
    if (globalToolbarEnabled(doc)) {
      dockBubbleRoot(this.toolbar);
      const row = doc.querySelector('[data-global-toolbar-row]');
      if (row instanceof HTMLElement) {
        this.toolbar.style.maxWidth = `${row.clientWidth}px`;
      }
      this.toolbar.dispatchEvent(new Event('obelisk-bubble-layout', { bubbles: false }));
      syncGlobalBlockToolbar(this.view);
    }
    this.scheduleToolbarSync();
  }

  deselectNode(): void {
    if (colorPickerOpen(this.view.dom.ownerDocument)) {
      return;
    }
    this.toolbar.classList.remove('bubble--shown', 'bubble--docked', 'bubble--portaled');
    if (this.toolbar.parentElement !== this.dom) {
      this.dom.insertBefore(this.toolbar, this.dom.firstChild);
    }
    this.toolbar.style.removeProperty('maxWidth');
    syncBlockFocusRing(this.dom, { selected: false });
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  destroy(): void {
    const win = this.view.dom.ownerDocument.defaultView;
    if (this.pendingToolbarFrame !== null && win !== null) {
      win.cancelAnimationFrame(this.pendingToolbarFrame);
      this.pendingToolbarFrame = null;
    }
    this.unbindSurface?.();
    this.detachFrameResize?.();
    this.detachFrameResize = null;
    this.drawingToolbar.destroy();
    this.themeObserver?.disconnect();
    this.themeMedia?.removeEventListener('change', this.onThemeMedia);
  }
}
