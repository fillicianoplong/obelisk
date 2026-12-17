import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection, type Transaction } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { attachStructuredFrameResize } from '../structured/frame-resize-handles.js';
import { structuredColumnWidthPx } from '../structured/content-width.js';
import { applyStructuredBlockLayoutStyles } from '../structured/block-layout-payload.js';
import { enterAfterSelectedBlockCommand } from '../../editor/structured-block-caret.js';
import { clearBlockGapCaret } from '../../editor/block-gap-caret.js';
import { blockStartPos } from '../table/position.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { canvasObjectsUseLayers } from '../../../shared/canvas/scene.js';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { parsePayload } from '../structured/payload.js';
import { activeImageStore } from '../image/assets.js';
import { parseCanvasPayload, defaultCanvasBody } from './document.js';
import { replaceCanvasPayload, selectedCanvasBlockIndex } from './commands.js';
import { armCanvasForInsert } from './selection.js';
import { runImagePick } from '../image/pick.js';
import { DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import { syncGlobalBlockToolbar } from '../../editor/global-block-toolbar-plugin.js';
import { syncBlockFocusRing, bubbleInteractionTarget } from '../bubble/block-focus.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import { bubbleLayoutPaused } from '../bubble/bubble-pointer-lock.js';
import { dockBubbleRoot, globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { scheduleFrame } from '../bubble/schedule-frame.js';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
import { CanvasGraphicsToolbar } from './toolbar.js';
import { CanvasStage } from './stage.js';
import { scaleCanvasBody } from './scale-body.js';
import './canvas.css';
import '../structured/structured-frame.css';
import '../bubble/bubble.css';

const MIN_SIZE = 120;
const MAX_SIZE = 8000;

type Body = NonNullable<ReturnType<typeof parseCanvasPayload>>;

export class CanvasBlockView implements NodeView {
  dom: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  private readonly frameHost: HTMLElement;

  private readonly toolbarRoot: HTMLElement;

  private toolbar!: CanvasGraphicsToolbar;

  private stage!: CanvasStage;

  private detachFrameResize: (() => void) | null = null;

  private destroyed = false;

  private repairQueued = false;

  private liveW = 0;

  private liveH = 0;

  private liveOffsetTop = 0;

  private liveOffsetLeft = 0;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'canvas-block structured-block block-bubble-host';
    this.dom.dataset.blockType = 'canvas';
    this.toolbarRoot = document.createElement('div');
    this.toolbarRoot.className = 'canvas-toolbar-row';
    this.frameHost = document.createElement('div');
    this.frameHost.className = 'canvas-frame-host structured-content-frame';
    this.dom.append(this.toolbarRoot, this.frameHost);

    this.stage = new CanvasStage({
      view,
      getPos,
      frameHost: this.frameHost,
      onCommit: (body) => this.commitBody(body),
      readBody: () => this.bodyFromNode(),
      readNode: () => this.node,
      onActivate: () => this.activateBlock(),
    });
    const callbacks = this.stage.createToolbarCallbacks(view);
    this.toolbar = new CanvasGraphicsToolbar(view, {
      ...callbacks,
      onInsertImage: () => {
        this.armForInsert();
        runImagePick(view);
      },
      onInsertSignature: () => {
        this.armForInsert();
        callbacks.onInsertSignature();
      },
      setMode: (mode) => {
        callbacks.setMode(mode);
        this.toolbar.syncMode();
        const body = this.bodyFromNode();
        if (body !== null) {
          this.stage.sync(body, this.node);
        }
      },
    });
    this.toolbarRoot.append(this.toolbar.root);

    this.detachFrameResize = attachStructuredFrameResize({
      host: this.frameHost,
      minWidth: MIN_SIZE,
      maxWidth: MAX_SIZE,
      minHeight: MIN_SIZE,
      maxHeight: MAX_SIZE,
      readSize: () => {
        const body = this.bodyFromNode();
        return {
          width: body?.width ?? this.liveW,
          height: body?.height ?? this.liveH,
          offsetTop: this.liveOffsetTop,
          offsetLeft: this.liveOffsetLeft,
        };
      },
      onPreview: (size) => {
        this.liveW = size.width;
        this.liveH = size.height;
        this.liveOffsetTop = size.offsetTop ?? 0;
        this.liveOffsetLeft = size.offsetLeft ?? 0;
        this.frameHost.style.setProperty('--canvas-frame-width', `${size.width}px`);
        this.frameHost.style.setProperty('--canvas-frame-height', `${size.height}px`);
        this.frameHost.style.marginTop = this.liveOffsetTop !== 0 ? `${this.liveOffsetTop}px` : '';
        this.frameHost.style.marginLeft = this.liveOffsetLeft !== 0 ? `${this.liveOffsetLeft}px` : '';
        const body = this.bodyFromNode();
        if (body !== null && (body.width !== size.width || body.height !== size.height)) {
          const scaled = scaleCanvasBody(body, size.width, size.height);
          this.stage.sync({ ...scaled, id: body.id }, this.node);
        }
      },
      onCommit: (size) => {
        const body = this.bodyFromNode();
        if (body === null) {
          return;
        }
        this.liveOffsetTop = 0;
        this.liveOffsetLeft = 0;
        this.frameHost.style.marginTop = '';
        this.frameHost.style.marginLeft = '';
        this.commitBody({ ...scaleCanvasBody(body, size.width, size.height), id: body.id });
      },
      cornerLocksAspect: false,
    });

    this.bindSelect();
    this.bindKeys();
    this.render(node);
  }

  private bodyFromNode(node: ProseNode = this.node): Body | null {
    const parsed = parseCanvasPayload(node.attrs);
    if (parsed !== null) {
      return parsed;
    }
    const blockId = typeof node.attrs.blockId === 'string' ? node.attrs.blockId : '';
    if (blockId.length === 0) {
      return null;
    }
    return { ...defaultCanvasBody(), id: blockId };
  }

  private commitBody(body: Body): void {
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    const { id: _blockId, ...payloadBody } = body;
    const tr = markCloseHistoryGroup(replaceCanvasPayload(this.view.state.tr, index, payloadBody));
    this.view.dispatch(tr);
  }

  private activateBlock(): void {
    const pos = typeof this.getPos() === 'number'
      ? this.getPos()!
      : blockStartPos(this.view.state.doc, this.blockIndex() ?? 0);
    const tr = clearBlockGapCaret(this.view.state.tr)
      .setSelection(NodeSelection.create(this.view.state.doc, pos))
      .setMeta('pointer', true);
    this.view.dispatch(tr);
    this.selectNode();
    this.view.focus();
  }

  private blockIndex(): number | null {
    const fromGetPos = this.getPos();
    if (typeof fromGetPos === 'number') {
      return this.view.state.doc.resolve(fromGetPos).index(0);
    }
    const resolved = this.view.posAtDOM(this.dom, 0);
    if (typeof resolved === 'number' && resolved >= 0) {
      return this.view.state.doc.resolve(resolved).index(0);
    }
    const fromSelection = selectedCanvasBlockIndex(this.view.state);
    if (fromSelection !== null) {
      return fromSelection;
    }
    const blockId = typeof this.node.attrs.blockId === 'string' ? this.node.attrs.blockId : '';
    if (blockId.length > 0) {
      for (let index = 0; index < this.view.state.doc.childCount; index += 1) {
        const child = this.view.state.doc.child(index);
        if (child.type.name === 'structured_block'
          && child.attrs.blockType === 'canvas'
          && child.attrs.blockId === blockId) {
          return index;
        }
      }
    }
    return null;
  }

  private render(node: ProseNode): void {
    this.node = node;
    let body = this.bodyFromNode(node);
    if (body === null) {
      return;
    }
    applyStructuredBlockLayoutStyles(this.dom, { align: undefined, indents: undefined });
    this.liveW = body.width;
    this.liveH = body.height;
    this.liveOffsetTop = 0;
    this.liveOffsetLeft = 0;
    this.frameHost.style.setProperty('--canvas-frame-width', `${body.width}px`);
    this.frameHost.style.setProperty('--canvas-frame-height', `${body.height}px`);
    this.frameHost.style.marginTop = '';
    this.frameHost.style.marginLeft = '';
    const columnPx = structuredColumnWidthPx(this.dom, DEFAULT_DRAWING_WIDTH);
    if (body.width < columnPx - 4 && body.objects.length === 0) {
      const nextWidth = Math.min(MAX_SIZE, columnPx);
      body = { ...scaleCanvasBody({ ...body, width: nextWidth }, nextWidth, body.height), id: body.id };
    }
    this.stage.sync(body, node);
    this.toolbar.syncMode();
    this.scheduleRepair();
  }

  private armForInsert(): void {
    const blockId = typeof this.node.attrs.blockId === 'string' ? this.node.attrs.blockId : '';
    if (blockId.length > 0) {
      armCanvasForInsert(blockId);
    }
    this.activateBlock();
  }

  private missingCanvasBytes(object: Body['objects'][number]): boolean {
    if (object.kind !== 'image' && object.kind !== 'signature') {
      return false;
    }
    return !isStoredSha256(object.sha256) || activeImageStore().get(object.sha256) === undefined;
  }

  private scheduleRepair(): void {
    const current = this.bodyFromNode();
    const raw = parsePayload(this.node.attrs.payload);
    const layered = raw !== null && canvasObjectsUseLayers(raw.objects);
    const missing = current?.objects.some((object) => this.missingCanvasBytes(object)) === true;
    if (!layered && !missing) {
      return;
    }
    if (this.repairQueued) {
      return;
    }
    this.repairQueued = true;
    queueMicrotask(() => {
      this.repairQueued = false;
      if (this.destroyed) {
        return;
      }
      const latest = this.bodyFromNode();
      const latestRaw = parsePayload(this.node.attrs.payload);
      if (latest === null) {
        return;
      }
      const stillLayered = latestRaw !== null && canvasObjectsUseLayers(latestRaw.objects);
      const objects = latest.objects.filter((object) => !this.missingCanvasBytes(object));
      if (!stillLayered && objects.length === latest.objects.length) {
        return;
      }
      this.commitBody({ ...latest, objects });
    });
  }

  private bindSelect(): void {
    this.dom.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || bubbleInteractionTarget(event.target)) {
        return;
      }
      if (this.stage.isDiagramTextEditing()) {
        return;
      }
      if (event.target instanceof HTMLElement && event.target.closest('.canvas-objects-stage') !== null) {
        return;
      }
      if (event.target instanceof HTMLElement && event.target.closest('.structured-frame-handle') !== null) {
        return;
      }
      const pos = typeof this.getPos() === 'number'
        ? this.getPos()!
        : blockStartPos(this.view.state.doc, this.blockIndex() ?? 0);
      const tr = clearBlockGapCaret(this.view.state.tr)
        .setSelection(NodeSelection.create(this.view.state.doc, pos))
        .setMeta('pointer', true);
      this.view.dispatch(tr);
      this.selectNode();
      this.view.focus();
    });
  }

  private bindKeys(): void {
    this.dom.addEventListener('keydown', (event) => {
      if (!(this.dom.classList.contains('ProseMirror-selectednode'))) {
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (event.target instanceof HTMLElement && event.target.closest('textarea, input') !== null) {
          return;
        }
        if (this.stage.isDiagramTextEditing()) {
          return;
        }
        if (this.stage.getSelectedObjectId() !== null) {
          event.preventDefault();
          event.stopPropagation();
          this.stage.deleteSelectedObject();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        deleteSelectedBlocksCommand()(this.view.state, this.view.dispatch, this.view);
        return;
      }
      if (event.key === 'Enter' && !event.shiftKey
        && this.stage.getInteractionMode() !== 'diagram'
        && !this.stage.isDiagramTextEditing()) {
        event.preventDefault();
        event.stopPropagation();
        const dispatch = (tr: Transaction) => {
          this.view.dispatch(markCloseHistoryGroup(tr));
        };
        enterAfterSelectedBlockCommand()(this.view.state, dispatch, this.view);
      }
    });
  }

  update(node: ProseNode): boolean {
    if (node.attrs.blockType !== 'canvas') {
      return false;
    }
    this.render(node);
    return true;
  }

  selectNode(): void {
    if (bubbleLayoutPaused()) {
      return;
    }
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    this.dom.classList.add('ProseMirror-selectednode');
    this.toolbar.root.classList.add('bubble--shown');
    const doc = this.view.dom.ownerDocument;
    if (globalToolbarEnabled(doc)) {
      dockBubbleRoot(this.toolbar.root);
      const row = doc.querySelector('[data-global-toolbar-row]');
      if (row instanceof HTMLElement) {
        this.toolbar.bindLayoutHost(row);
        this.toolbar.root.style.maxWidth = `${row.clientWidth}px`;
      }
      this.toolbar.layout();
      scheduleFrame(doc, () => this.toolbar.layout());
    }
    syncGlobalBlockToolbar(this.view);
  }

  deselectNode(): void {
    if (bubbleLayoutPaused()) {
      return;
    }
    syncBlockFocusRing(this.dom, { selected: false });
    this.dom.classList.remove('ProseMirror-selectednode');
    this.toolbar.root.classList.remove('bubble--shown');
  }

  stopEvent(event: Event): boolean {
    if (event instanceof KeyboardEvent) {
      if (this.stage.isDiagramTextEditing()) {
        return true;
      }
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('.canvas-inline-text') !== null) {
        return true;
      }
      if (this.dom.classList.contains('ProseMirror-selectednode')) {
        const key = event.key;
        if (
          key === 'Delete'
          || key === 'Backspace'
          || (key === 'Enter' && !event.shiftKey)
          || key === 'ArrowUp'
          || key === 'ArrowDown'
          || key === 'ArrowLeft'
          || key === 'ArrowRight'
        ) {
          return true;
        }
      }
      return false;
    }
    if (bubbleInteractionTarget(event.target)) {
      return true;
    }
    const target = event.target;
    return target instanceof Node && this.dom.contains(target);
  }

  destroy(): void {
    this.destroyed = true;
    this.stage.destroy();
    this.toolbar.destroy();
    this.detachFrameResize?.();
  }

  ignoreMutation(): boolean {
    return true;
  }
}