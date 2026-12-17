import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  boxFromDrag,
  connectShapes,
  connectorAtPoint,
  connectorGeometry,
  createShape,
  deleteConnector,
  deleteShape,
  DIAGRAM_FILL,
  DIAGRAM_PLACEHOLDER,
  DIAGRAM_STROKE,
  DIAGRAM_TEXT,
  dragCreatesShape,
  emptyDiagramCanvas,
  isShapeKind,
  mintDiagramPartId,
  moveShape,
  resizeShape,
  snapDiagramBox,
  setDiagramSnapSettings,
  setConnectorLabel,
  setConnectorStroke,
  setConnectorStyle,
  type DiagramConnectorArrow,
  setShapeColors,
  setShapeText,
  shapeAtPoint,
  shapeOutline,
  type DiagramCanvas,
  type DiagramColors,
  type DiagramConnector,
  type DiagramPoint,
  type DiagramShape,
  type ShapeKind,
} from '../../../shared/diagram/shape-model.js';
import { appendConnectorLabelPill } from './connector-label-svg.js';
import { blockGapCaretAfterBlock, clearBlockGapCaret } from '../../editor/block-gap-caret.js';
import { enterAfterSelectedBlockCommand } from '../../editor/structured-block-caret.js';
import { applyStructuredBlockLayoutStyles } from '../structured/block-layout-payload.js';
import { attachStructuredFrameResize } from '../structured/frame-resize-handles.js';
import {
  DEFAULT_DIAGRAM_GRID,
  diagramFrameHeightPx,
  diagramFrameWidthPx,
  type DiagramBlockPayload,
  type DiagramGridSettings,
} from './document.js';
import { updateDiagramFrameSizeCommand } from './commands.js';
import {
  DIAGRAM_CANVAS_MAX,
  DIAGRAM_CANVAS_MIN,
} from '../../../shared/diagram/shape-model.js';
import '../structured/structured-frame.css';
import { blockStartPos } from '../table/position.js';
import { bubbleInteractionTarget, syncBlockFocusRing } from '../bubble/block-focus.js';
import { colorPickerOpen } from '../bubble/color-swatch-menu.js';
import { dockBubbleRoot, globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { syncGlobalBlockToolbar } from '../../editor/global-block-toolbar-plugin.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
import { replaceDiagramPayload } from './commands.js';
import { parseDiagramPayload } from './document.js';
import {
  DiagramBubble,
  type DiagramColorChannel,
  type DiagramTool,
  type ShapeDiagramBubbleCallbacks,
} from './diagram-bubble.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

type Handle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'se' | 'sw';

type Drag =
  | { kind: 'create'; tool: ShapeKind; x0: number; y0: number; x: number; y: number }
  | { kind: 'move'; id: string; originX: number; originY: number; px: number; py: number }
  | { kind: 'resize'; id: string; handle: Handle; origin: DiagramShape }
  | { kind: 'connect'; fromId: string; x: number; y: number };

type TextTarget = { kind: 'shape' | 'connector'; id: string };

type Selection =
  | { kind: 'none' }
  | { kind: 'shape'; id: string }
  | { kind: 'connector'; id: string };

export interface EmbeddedDiagramHost {
  readPayload: () => DiagramBlockPayload | null;
  commitPayload: (payload: DiagramBlockPayload) => void;
  commitFrameSize: (width: number, height: number) => void;
}

export class ShapeDiagramSession {
  readonly dom: HTMLElement;

  private node: ProseNode;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private readonly bubble: DiagramBubble;

  private readonly svg: SVGSVGElement;

  private readonly placeholder: HTMLElement;

  private readonly textEditor: HTMLTextAreaElement;

  private readonly contentFrame: HTMLElement;

  private detachFrameResize: (() => void) | null = null;

  private readonly markerId: string;

  private tool: DiagramTool = 'select';

  private colors: DiagramColors = { fill: DIAGRAM_FILL, stroke: DIAGRAM_STROKE, textColor: DIAGRAM_TEXT };

  private connectorStyle: { strokeWidth: number; arrow: DiagramConnectorArrow } = { strokeWidth: 2, arrow: 'end' };

  private selection: Selection = { kind: 'none' };

  private drag: Drag | null = null;

  private preview: DiagramCanvas | null = null;

  private textTarget: TextTarget | null = null;

  private skipTextCommit = false;

  private shapeTextTap: { id: string; at: number } | null = null;

  private gridSettings: DiagramGridSettings = { ...DEFAULT_DIAGRAM_GRID };

  private readonly embedded: EmbeddedDiagramHost | null;

  readonly frameElement: HTMLElement;

  readonly toolbarElement: HTMLElement;

  private readonly onKeyDown: (event: KeyboardEvent) => void;

  private readonly onPointerDown: (event: PointerEvent) => void;

  private readonly onPointerMove: (event: PointerEvent) => void;

  private readonly onPointerUp: (event: PointerEvent) => void;

  constructor(
    node: ProseNode,
    view: EditorView,
    getPos: () => number | undefined,
    embedded: EmbeddedDiagramHost | null = null,
  ) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.embedded = embedded;
    this.markerId = `diagram-arrow-${mintDiagramPartId('s')}`;
    this.dom = document.createElement('div');
    this.dom.className = 'diagram-block diagram-shape-block block-bubble-host';
    this.dom.dataset.blockType = 'diagram';
    this.dom.dataset.diagramBlock = 'true';
    this.dom.dataset.diagramEditor = 'shapes';
    this.dom.dataset.mode = 'shapes';
    this.dom.contentEditable = 'false';

    this.bubble = new DiagramBubble(view, {
      getTool: () => this.tool,
      setTool: (tool) => {
        this.tool = tool;
        this.bubble.syncTool(tool);
        this.render();
      },
      getColors: () => this.colors,
      setColor: (channel, color) => this.applyColor(channel, color),
      getConnectorStyle: () => this.connectorStyle,
      setConnectorStyle: (patch) => this.applyConnectorStyle(patch),
      deleteSelection: () => this.deleteSelection(),
      getGrid: () => this.gridSettings,
      setGrid: (patch) => this.applyGrid(patch),
    });

    const host = document.createElement('div');
    host.className = 'diagram-canvas-host';
    this.contentFrame = document.createElement('div');
    this.contentFrame.className = 'structured-content-frame diagram-canvas-host-wrap';
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'diagram-surface');
    this.svg.setAttribute('width', '100%');
    this.svg.setAttribute('preserveAspectRatio', 'xMidYMin meet');
    this.svg.setAttribute('role', 'application');
    this.svg.setAttribute('aria-label', 'Diagram canvas');
    host.tabIndex = 0;
    host.setAttribute('aria-label', 'Diagram');
    this.placeholder = document.createElement('p');
    this.placeholder.className = 'diagram-placeholder';
    this.placeholder.textContent = DIAGRAM_PLACEHOLDER;
    this.textEditor = document.createElement('textarea');
    this.textEditor.className = 'diagram-inline-text';
    this.textEditor.hidden = true;
    this.textEditor.rows = 2;
    this.textEditor.setAttribute('aria-label', 'Shape text');
    host.append(this.svg, this.placeholder, this.textEditor);
    this.contentFrame.append(host);
    this.frameElement = this.contentFrame;
    this.toolbarElement = this.bubble.toolbar.root;
    if (embedded === null) {
      this.dom.append(this.bubble.toolbar.root, this.contentFrame);
      this.bubble.bindHost(this.dom);
    } else {
      this.dom.append(this.contentFrame);
      this.dom.classList.add('diagram-shape-embedded');
    }
    this.detachFrameResize = attachStructuredFrameResize({
      host: this.contentFrame,
      minWidth: DIAGRAM_CANVAS_MIN,
      maxWidth: DIAGRAM_CANVAS_MAX,
      minHeight: DIAGRAM_CANVAS_MIN,
      maxHeight: DIAGRAM_CANVAS_MAX,
      readSize: () => {
        const payload = parseDiagramPayload(this.node.attrs);
        if (payload === null) {
          return { width: DIAGRAM_CANVAS_MIN, height: DIAGRAM_CANVAS_MIN };
        }
        return {
          width: diagramFrameWidthPx(payload),
          height: diagramFrameHeightPx(payload),
        };
      },
      onPreview: (size) => {
        this.contentFrame.style.width = `min(${size.width}px, 100%)`;
        this.contentFrame.style.height = `${size.height}px`;
      },
      onCommit: (size) => {
        if (this.embedded !== null) {
          this.embedded.commitFrameSize(size.width, size.height);
          return;
        }
        updateDiagramFrameSizeCommand(size.width, size.height)(
          this.view.state,
          this.view.dispatch.bind(this.view),
        );
      },
      cornerLocksAspect: false,
    });

    this.onPointerDown = (event) => this.pointerDown(event);
    this.onPointerMove = (event) => this.pointerMove(event);
    this.onPointerUp = (event) => this.pointerUp(event);
    this.svg.addEventListener('pointerdown', this.onPointerDown);
    this.svg.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }
      this.activate();
    });
    this.svg.addEventListener('pointermove', this.onPointerMove);
    this.svg.addEventListener('pointerup', this.onPointerUp);
    this.svg.addEventListener('pointercancel', this.onPointerUp);
    this.svg.addEventListener('dblclick', (event) => this.onDoubleClick(event));
    this.textEditor.addEventListener('keydown', (event) => {
      event.stopPropagation();
      this.onTextKey(event);
    });
    this.textEditor.addEventListener('beforeinput', (event) => {
      event.stopPropagation();
    });
    this.textEditor.addEventListener('input', () => {
      if (this.textTarget !== null) {
        this.render();
      }
    });
    this.textEditor.addEventListener('blur', () => this.scheduleTextBlurCommit());
    this.onKeyDown = (event) => this.onEditorKey(event);
    host.addEventListener('keydown', this.onKeyDown);
    host.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      const target = event.target;
      if (target instanceof Node && (target === this.svg || this.svg.contains(target))) {
        return;
      }
      this.activate();
    });
    const onBlockMouse = (event: MouseEvent) => {
      if (event.button !== 0) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node) || bubbleInteractionTarget(target)) {
        return;
      }
      if (this.bubble.toolbar.root.contains(target)) {
        return;
      }
      if (this.textTarget !== null) {
        return;
      }
      if (target === this.textEditor || this.textEditor.contains(target)) {
        return;
      }
      if (this.view.dom.ownerDocument.activeElement === this.textEditor) {
        return;
      }
      this.activate();
    };
    this.dom.addEventListener('mousedown', (event) => {
      if (event.button === 0 && event.target instanceof HTMLElement && event.target.closest('.diagram-canvas-host') !== null) {
        event.stopPropagation();
      }
    }, true);
    this.dom.addEventListener('mousedown', onBlockMouse, true);
    view.dom.addEventListener('keydown', this.onKeyDown, true);
    this.render();
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'diagram') {
      return false;
    }
    const payload = parseDiagramPayload(node.attrs);
    if (payload?.canvas == null) {
      return false;
    }
    this.node = node;
    if (this.textTarget !== null) {
      return true;
    }
    const selection = this.view.state.selection;
    const pos = this.selectionPos();
    const blockIndex = this.blockIndex();
    const gapAfter = blockIndex !== null && blockGapCaretAfterBlock(this.view.state, blockIndex);
    const nodeSelected = selection instanceof NodeSelection
      && pos !== null
      && selection.from === pos
      && !gapAfter;
    if (nodeSelected) {
      this.selectNode();
    } else if (this.textTarget === null) {
      this.deselectNode();
    }
    if (this.drag === null) {
      this.render();
    }
    return true;
  }

  destroy(): void {
    this.detachFrameResize?.();
    this.detachFrameResize = null;
    this.view.dom.removeEventListener('keydown', this.onKeyDown, true);
    this.commitTextEdit();
    this.bubble.destroy();
  }

  stopEvent(event: Event): boolean {
    if (event instanceof KeyboardEvent) {
      const active = this.view.dom.ownerDocument.activeElement;
      if (active === this.textEditor || this.textTarget !== null) {
        return true;
      }
      const target = event.target;
      if (target instanceof Node && (target === this.textEditor || this.textEditor.contains(target))) {
        return true;
      }
      if (this.nodeIsSelected()) {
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
    if (!(target instanceof Node)) {
      return false;
    }
    if (target === this.textEditor || this.textEditor.contains(target)) {
      return true;
    }
    return this.dom.contains(target) || this.bubble.colorPopoverContains(target);
  }

  selectNode(): void {
    const blockIndex = this.blockIndex();
    if (blockIndex !== null && blockGapCaretAfterBlock(this.view.state, blockIndex)) {
      return;
    }
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    this.dom.classList.add('ProseMirror-selectednode');
    if (this.embedded !== null) {
      return;
    }
    this.bubble.toolbar.root.classList.add('bubble--portaled');
    this.dock();
  }

  deselectNode(): void {
    if (colorPickerOpen(this.view.dom.ownerDocument)) {
      return;
    }
    if (this.textTarget === null) {
      this.commitTextEdit();
    }
    this.bubble.closeColor();
    if (this.embedded !== null) {
      syncBlockFocusRing(this.dom, { selected: false });
      this.dom.classList.remove('ProseMirror-selectednode');
      return;
    }
    const root = this.bubble.toolbar.root;
    root.classList.remove('bubble--shown', 'bubble--docked', 'bubble--portaled');
    if (root.parentElement !== this.dom) {
      this.dom.insertBefore(root, this.dom.firstChild);
    }
    root.style.removeProperty('maxWidth');
    syncBlockFocusRing(this.dom, { selected: false });
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  ignoreMutation(): boolean {
    return true;
  }

  /** Used by diagram unit tests to pick a tool without driving the dropdown DOM. */
  setToolForTest(tool: DiagramTool): void {
    this.tool = tool;
    this.bubble.syncTool(tool);
    this.render();
  }

  getDiagramTool(): DiagramTool {
    return this.tool;
  }

  setDiagramTool(tool: DiagramTool): void {
    this.setToolForTest(tool);
  }

  diagramDeleteSelection(): void {
    this.deleteSelection();
  }

  isDiagramTextEditing(): boolean {
    return this.textTarget !== null;
  }

  diagramHostToolbarCallbacks(): ShapeDiagramBubbleCallbacks {
    return {
      getTool: () => this.tool,
      setTool: (tool) => {
        this.tool = tool;
        this.bubble.syncTool(tool);
        this.render();
      },
      getColors: () => this.colors,
      setColor: (channel, color) => this.applyColor(channel, color),
      getConnectorStyle: () => this.connectorStyle,
      setConnectorStyle: (patch) => this.applyConnectorStyle(patch),
      deleteSelection: () => this.deleteSelection(),
      getGrid: () => this.gridSettings,
      setGrid: (patch) => this.applyGrid(patch),
    };
  }

  private canvas(): DiagramCanvas {
    return this.preview ?? this.readCanvas();
  }

  private readCanvas(): DiagramCanvas {
    if (this.embedded !== null) {
      return this.embedded.readPayload()?.canvas ?? emptyDiagramCanvas();
    }
    return parseDiagramPayload(this.node.attrs)?.canvas ?? emptyDiagramCanvas();
  }

  private applyConnectorStyle(patch: { strokeWidth?: number; arrow?: DiagramConnectorArrow }): void {
    this.connectorStyle = {
      strokeWidth: patch.strokeWidth ?? this.connectorStyle.strokeWidth,
      arrow: patch.arrow ?? this.connectorStyle.arrow,
    };
    this.bubble.syncConnectorStyle(this.connectorStyle);
    if (this.selection.kind === 'connector') {
      this.commit(setConnectorStyle(this.readCanvas(), this.selection.id, patch));
    }
  }

  private applyGrid(patch: Partial<DiagramGridSettings>): void {
    this.gridSettings = { ...this.gridSettings, ...patch };
    setDiagramSnapSettings({ snap: this.gridSettings.snap, size: this.gridSettings.size });
    this.bubble.syncGrid(this.gridSettings);
    if (this.embedded !== null) {
      const payload = this.embedded.readPayload();
      if (payload !== null) {
        this.embedded.commitPayload({ ...payload, grid: { ...this.gridSettings } });
      }
      this.render();
      return;
    }
    const index = this.blockIndex();
    if (index === null) {
      this.render();
      return;
    }
    const pos = blockStartPos(this.view.state.doc, index);
    const payload = parseDiagramPayload(this.node.attrs);
    if (payload === null) {
      this.render();
      return;
    }
    const tr = replaceDiagramPayload(this.view.state.tr, pos, this.node.attrs, {
      ...payload,
      grid: { ...this.gridSettings },
    });
    this.view.dispatch(tr);
    const refreshed = this.view.state.doc.nodeAt(pos);
    if (refreshed !== null) {
      this.node = refreshed;
    }
    this.render();
  }

  private applyColor(channel: DiagramColorChannel, color: string): void {
    this.colors = { ...this.colors, [channel]: color };
    this.bubble.syncColors(this.colors);
    if (this.selection.kind === 'shape') {
      this.commit(setShapeColors(this.readCanvas(), this.selection.id, { [channel]: color }));
      return;
    }
    if (this.selection.kind === 'connector' && channel === 'stroke') {
      this.commit(setConnectorStroke(this.readCanvas(), this.selection.id, color));
    }
  }

  private deleteSelection(): void {
    if (this.selection.kind === 'shape') {
      const next = deleteShape(this.readCanvas(), this.selection.id);
      this.selection = { kind: 'none' };
      this.commit(next);
      return;
    }
    if (this.selection.kind === 'connector') {
      const next = deleteConnector(this.readCanvas(), this.selection.id);
      this.selection = { kind: 'none' };
      this.commit(next);
    }
  }

  private commit(next: DiagramCanvas): void {
    const current = this.readCanvas();
    if (JSON.stringify(current) === JSON.stringify(next)) {
      this.preview = null;
      this.render();
      return;
    }
    if (this.embedded !== null) {
      const payload = this.embedded.readPayload();
      if (payload !== null) {
        this.embedded.commitPayload({
          ...payload,
          source: payload.source || 'shape',
          canvas: next,
        });
      }
      this.preview = null;
      this.render();
      return;
    }
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    const pos = blockStartPos(this.view.state.doc, index);
    const payload = parseDiagramPayload(this.node.attrs);
    const tr = replaceDiagramPayload(this.view.state.tr, pos, this.node.attrs, {
      source: payload?.source ?? 'shape',
      canvas: next,
      align: payload?.align,
      indents: payload?.indents,
      grid: payload?.grid,
    });
    this.preview = null;
    this.view.dispatch(tr);
    const refreshed = this.view.state.doc.nodeAt(pos);
    if (refreshed !== null) {
      this.node = refreshed;
    }
  }

  private pointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.textTarget !== null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const host = this.svg.parentElement;
    if (host instanceof HTMLElement) {
      host.focus();
    }
    this.activate();
    const point = this.eventPoint(event);
    if (point === null) {
      return;
    }
    const tool = this.tool;
    if (isShapeKind(tool)) {
      this.drag = { kind: 'create', tool, x0: point.x, y0: point.y, x: point.x, y: point.y };
      this.capturePointer(event);
      return;
    }
    if (tool === 'connector') {
      const shape = shapeAtPoint(this.readCanvas(), point);
      if (shape !== null) {
        this.drag = { kind: 'connect', fromId: shape.id, x: point.x, y: point.y };
        this.selection = { kind: 'shape', id: shape.id };
        this.capturePointer(event);
        this.render();
      }
      return;
    }
    const selected = this.selectedShape(this.readCanvas());
    if (selected !== null) {
      const handle = this.handleAt(point, selected);
      if (handle !== null) {
        this.drag = { kind: 'resize', id: selected.id, handle, origin: selected };
        this.capturePointer(event);
        return;
      }
    }
    const shape = shapeAtPoint(this.readCanvas(), point);
    if (shape !== null) {
      const now = Date.now();
      if (
        this.tool === 'select'
        && this.shapeTextTap !== null
        && this.shapeTextTap.id === shape.id
        && now - this.shapeTextTap.at < 450
      ) {
        this.shapeTextTap = null;
        this.selection = { kind: 'shape', id: shape.id };
        this.beginTextEdit({ kind: 'shape', id: shape.id });
        return;
      }
      this.shapeTextTap = { id: shape.id, at: now };
      this.selection = { kind: 'shape', id: shape.id };
      this.drag = { kind: 'move', id: shape.id, originX: shape.x, originY: shape.y, px: point.x, py: point.y };
      this.capturePointer(event);
      this.render();
      return;
    }
    this.shapeTextTap = null;
    const connector = connectorAtPoint(this.readCanvas(), point);
    this.selection = connector === null ? { kind: 'none' } : { kind: 'connector', id: connector.id };
    this.render();
  }

  private pointerMove(event: PointerEvent): void {
    const drag = this.drag;
    const point = this.eventPoint(event);
    if (drag === null || point === null) {
      return;
    }
    if (drag.kind === 'create') {
      this.drag = { ...drag, x: point.x, y: point.y };
      this.render();
      return;
    }
    if (drag.kind === 'connect') {
      this.drag = { ...drag, x: point.x, y: point.y };
      this.render();
      return;
    }
    if (drag.kind === 'move') {
      this.preview = moveShape(this.readCanvas(), drag.id, drag.originX + (point.x - drag.px), drag.originY + (point.y - drag.py));
      this.render();
      return;
    }
    this.preview = resizeShape(this.readCanvas(), drag.id, resizeBox(drag.origin, drag.handle, point));
    this.render();
  }

  private pointerUp(event: PointerEvent): void {
    const drag = this.drag;
    const point = this.eventPoint(event);
    this.drag = null;
    if (drag === null) {
      return;
    }
    if (drag.kind === 'create') {
      this.finishCreate(drag);
      return;
    }
    if (drag.kind === 'connect') {
      this.finishConnect(drag, point);
      return;
    }
    const next = this.preview ?? this.readCanvas();
    this.preview = null;
    this.commit(next);
  }

  private finishCreate(drag: Extract<Drag, { kind: 'create' }>): void {
    const box = snapDiagramBox(boxFromDrag(drag.x0, drag.y0, drag.x, drag.y));
    if (!dragCreatesShape(box.width, box.height)) {
      this.render();
      return;
    }
    const id = mintDiagramPartId('s');
    const textTool = drag.tool === 'text';
    const next = createShape(this.readCanvas(), {
      ...box,
      kind: drag.tool,
      id,
      fill: textTool ? '#FFFFFF' : this.colors.fill,
      stroke: textTool ? '#FFFFFF' : this.colors.stroke,
      textColor: this.colors.textColor,
    });
    this.selection = { kind: 'shape', id };
    this.commit(next);
    if (textTool) {
      this.beginTextEdit({ kind: 'shape', id });
    }
  }

  private finishConnect(drag: Extract<Drag, { kind: 'connect' }>, point: DiagramPoint | null): void {
    const target = point === null ? null : shapeAtPoint(this.readCanvas(), point);
    if (target === null || target.id === drag.fromId) {
      this.render();
      return;
    }
    const id = mintDiagramPartId('c');
    const next = connectShapes(this.readCanvas(), drag.fromId, target.id, {
      id,
      stroke: this.colors.stroke,
      strokeWidth: this.connectorStyle.strokeWidth,
      arrow: this.connectorStyle.arrow,
    });
    if (next === null) {
      this.render();
      return;
    }
    this.selection = { kind: 'connector', id };
    this.commit(next);
  }

  private onDoubleClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.tool !== 'select') {
      return;
    }
    const point = this.eventPoint(event);
    if (point === null) {
      return;
    }
    const shape = shapeAtPoint(this.readCanvas(), point);
    if (shape !== null) {
      this.shapeTextTap = null;
      this.selection = { kind: 'shape', id: shape.id };
      this.beginTextEdit({ kind: 'shape', id: shape.id });
      return;
    }
    const connector = connectorAtPoint(this.readCanvas(), point);
    if (connector !== null) {
      this.selection = { kind: 'connector', id: connector.id };
      this.beginTextEdit({ kind: 'connector', id: connector.id });
    }
  }

  private beginTextEdit(target: TextTarget): void {
    const canvas = this.readCanvas();
    if (target.kind === 'shape') {
      const shape = canvas.shapes.find((entry) => entry.id === target.id);
      if (shape === undefined) {
        return;
      }
      this.textEditor.value = shape.text;
      this.textEditor.rows = Math.max(3, Math.min(8, Math.ceil(shape.text.length / 24) + 2));
      this.placeTextBox(shape.x, shape.y, Math.max(shape.width, 120), Math.max(shape.height, 40));
    } else {
      const connector = canvas.connectors.find((entry) => entry.id === target.id);
      const geometry = connector === undefined ? null : connectorGeometry(canvas, connector);
      if (connector === undefined || geometry === null) {
        return;
      }
      this.textEditor.value = connector.label;
      this.placeTextBox(geometry.labelX - 48, geometry.labelY - 14, 96, 28);
    }
    this.textTarget = target;
    this.textEditor.hidden = false;
    this.textEditor.focus();
    const end = this.textEditor.value.length;
    this.textEditor.setSelectionRange(end, end);
    this.bubble.syncTool(this.tool);
    this.render();
  }

  private placeTextBox(x: number, y: number, width: number, height: number): void {
    const canvas = this.readCanvas();
    this.textEditor.style.left = `${(x / canvas.width) * 100}%`;
    this.textEditor.style.top = `${(y / canvas.height) * 100}%`;
    this.textEditor.style.width = `${(width / canvas.width) * 100}%`;
    this.textEditor.style.height = `${(height / canvas.height) * 100}%`;
  }

  private onTextKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.skipTextCommit = true;
      this.textTarget = null;
      this.textEditor.hidden = true;
      this.textEditor.blur();
      this.skipTextCommit = false;
      this.render();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.textEditor.blur();
    }
  }

  private scheduleTextBlurCommit(): void {
    const win = this.view.dom.ownerDocument.defaultView;
    const run = (): void => {
      if (this.textTarget === null) {
        return;
      }
      const active = this.view.dom.ownerDocument.activeElement;
      if (active === this.textEditor) {
        return;
      }
      this.commitTextEdit();
    };
    if (win !== null && typeof win.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(run);
      return;
    }
    setTimeout(run, 0);
  }

  private commitTextEdit(): void {
    if (this.skipTextCommit || this.textTarget === null) {
      this.textEditor.hidden = true;
      return;
    }
    const target = this.textTarget;
    const value = this.textEditor.value;
    this.textTarget = null;
    this.textEditor.hidden = true;
    const canvas = this.readCanvas();
    const next = target.kind === 'shape'
      ? setShapeText(canvas, target.id, value)
      : setConnectorLabel(canvas, target.id, value);
    this.commit(next);
  }

  private onEditorKey(event: KeyboardEvent): void {
    if (this.textTarget !== null) {
      return;
    }
    if (this.embedded !== null) {
      if (event.key === 'Delete' || event.key === 'Backspace' || (event.key === 'Enter' && !event.shiftKey)) {
        return;
      }
    }
    if (!this.nodeIsSelected()) {
      return;
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('input, textarea') !== null && !this.dom.contains(target)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (this.selection.kind !== 'none') {
        this.deleteSelection();
        return;
      }
      deleteSelectedBlocksCommand()(this.view.state, this.view.dispatch.bind(this.view));
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      enterAfterSelectedBlockCommand()(
        this.view.state,
        this.view.dispatch.bind(this.view),
        this.view,
      );
    }
  }

  private render(): void {
    const payload = parseDiagramPayload(this.node.attrs);
    this.gridSettings = payload?.grid ?? { ...DEFAULT_DIAGRAM_GRID };
    setDiagramSnapSettings({ snap: this.gridSettings.snap, size: this.gridSettings.size });
    this.bubble.syncGrid(this.gridSettings);
    applyStructuredBlockLayoutStyles(this.dom, { align: payload?.align, indents: payload?.indents });
    if (payload !== null) {
      const frameWidth = diagramFrameWidthPx(payload);
      const frameHeight = diagramFrameHeightPx(payload);
      this.contentFrame.style.width = `min(${frameWidth}px, 100%)`;
      this.contentFrame.style.height = `${frameHeight}px`;
    }
    const canvas = this.canvas();
    this.svg.setAttribute('viewBox', `0 0 ${canvas.width} ${canvas.height}`);
    this.svg.setAttribute('width', '100%');
    this.svg.replaceChildren();
    const defs = document.createElementNS(SVG_NS, 'defs');
    const marker = document.createElementNS(SVG_NS, 'marker');
    marker.setAttribute('id', this.markerId);
    marker.setAttribute('markerWidth', '10');
    marker.setAttribute('markerHeight', '8');
    marker.setAttribute('refX', '9');
    marker.setAttribute('refY', '4');
    marker.setAttribute('orient', 'auto');
    const head = document.createElementNS(SVG_NS, 'path');
    head.setAttribute('d', 'M0,0 L10,4 L0,8 Z');
    head.setAttribute('fill', 'context-stroke');
    marker.append(head);
    defs.append(marker);
    this.svg.append(defs);

    const paper = document.createElementNS(SVG_NS, 'rect');
    paper.setAttribute('class', 'diagram-paper');
    paper.setAttribute('x', '0');
    paper.setAttribute('y', '0');
    paper.setAttribute('width', String(canvas.width));
    paper.setAttribute('height', String(canvas.height));
    this.svg.append(paper);

    if (this.gridSettings.visible) {
      const gridLayer = document.createElementNS(SVG_NS, 'g');
      gridLayer.setAttribute('class', 'diagram-grid-lines');
      const step = this.gridSettings.size;
      for (let x = step; x < canvas.width; x += step) {
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', String(x));
        line.setAttribute('y1', '0');
        line.setAttribute('x2', String(x));
        line.setAttribute('y2', String(canvas.height));
        gridLayer.append(line);
      }
      for (let y = step; y < canvas.height; y += step) {
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', '0');
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(canvas.width));
        line.setAttribute('y2', String(y));
        gridLayer.append(line);
      }
      this.svg.append(gridLayer);
    }

    for (const connector of canvas.connectors) {
      this.svg.append(this.connectorNode(canvas, connector));
    }
    this.appendConnectDraft(canvas);
    for (const shape of canvas.shapes) {
      this.svg.append(this.shapeNode(shape));
    }
    this.appendCreateDraft();
    const selected = this.selectedShape(canvas);
    if (selected !== null && this.tool === 'select' && this.textTarget === null) {
      this.svg.append(this.handleGroup(selected));
    }
    const empty = canvas.shapes.length === 0 && canvas.connectors.length === 0 && this.drag === null;
    this.placeholder.hidden = this.embedded !== null || !empty;
  }

  private connectorNode(canvas: DiagramCanvas, connector: DiagramConnector): SVGGElement {
    const group = document.createElementNS(SVG_NS, 'g');
    group.dataset.connectorId = connector.id;
    const geometry = connectorGeometry(canvas, connector);
    if (geometry === null) {
      return group;
    }
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', String(geometry.x1));
    line.setAttribute('y1', String(geometry.y1));
    line.setAttribute('x2', String(geometry.x2));
    line.setAttribute('y2', String(geometry.y2));
    line.setAttribute('stroke', connector.stroke);
    const width = connector.strokeWidth ?? 2;
    const selected = this.selection.kind === 'connector' && this.selection.id === connector.id;
    line.setAttribute('stroke-width', String(selected ? width + 1 : width));
    const arrow = connector.arrow ?? 'end';
    if (arrow === 'end' || arrow === 'both') {
      line.setAttribute('marker-end', `url(#${this.markerId})`);
    }
    if (arrow === 'start' || arrow === 'both') {
      line.setAttribute('marker-start', `url(#${this.markerId})`);
    }
    group.append(line);
    const labelText = this.connectorLabelText(connector);
    if (labelText.length > 0) {
      appendConnectorLabelPill(
        group,
        geometry.labelX,
        geometry.labelY,
        labelText,
        connector.stroke,
        this.diagramSurfaceColor(),
      );
    }
    return group;
  }

  private connectorLabelText(connector: DiagramConnector): string {
    if (this.textTarget?.kind === 'connector' && this.textTarget.id === connector.id) {
      return this.textEditor.value;
    }
    return connector.label;
  }

  private diagramSurfaceColor(): string {
    const value = this.dom.ownerDocument.defaultView
      ?.getComputedStyle(this.dom)
      .getPropertyValue('--color-surface-page');
    const trimmed = value?.trim();
    return trimmed !== undefined && trimmed.length > 0 ? trimmed : '#ffffff';
  }

  private shapeLabelText(shape: DiagramShape): string {
    if (this.textTarget?.kind === 'shape' && this.textTarget.id === shape.id) {
      return this.textEditor.value;
    }
    return shape.text;
  }

  private shapeNode(shape: DiagramShape): SVGGElement {
    const group = document.createElementNS(SVG_NS, 'g');
    group.dataset.shapeId = shape.id;
    group.dataset.shapeKind = shape.kind;
    const outline = shapeOutline(shape);
    switch (outline.kind) {
      case 'rect':
        group.append(this.rectNode(outline.x, outline.y, outline.width, outline.height, outline.radius, shape));
        break;
      case 'ellipse': {
        const ellipse = document.createElementNS(SVG_NS, 'ellipse');
        ellipse.setAttribute('cx', String(outline.cx));
        ellipse.setAttribute('cy', String(outline.cy));
        ellipse.setAttribute('rx', String(outline.rx));
        ellipse.setAttribute('ry', String(outline.ry));
        paintShape(ellipse, shape);
        group.append(ellipse);
        break;
      }
      case 'polygon': {
        const polygon = document.createElementNS(SVG_NS, 'polygon');
        polygon.setAttribute('points', outline.points.map((point) => `${point.x},${point.y}`).join(' '));
        paintShape(polygon, shape);
        group.append(polygon);
        break;
      }
      case 'cylinder':
        group.append(...cylinderNodes(outline, shape));
        break;
      default: {
        const unexpected: never = outline;
        return unexpected;
      }
    }
    const label = this.shapeLabelText(shape);
    if (label.length > 0) {
      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', String(shape.x + shape.width / 2));
      text.setAttribute('y', String(shape.y + shape.height / 2));
      text.setAttribute('fill', shape.textColor);
      text.setAttribute('font-size', '14');
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'middle');
      text.textContent = label;
      group.append(text);
    }
    return group;
  }

  private rectNode(
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
    shape: DiagramShape,
  ): SVGRectElement {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(width));
    rect.setAttribute('height', String(height));
    rect.setAttribute('rx', String(radius));
    rect.setAttribute('ry', String(radius));
    paintShape(rect, shape);
    return rect;
  }

  private handleGroup(shape: DiagramShape): SVGGElement {
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'diagram-handles');
    const frame = document.createElementNS(SVG_NS, 'rect');
    frame.setAttribute('class', 'diagram-selection');
    frame.setAttribute('x', String(shape.x));
    frame.setAttribute('y', String(shape.y));
    frame.setAttribute('width', String(shape.width));
    frame.setAttribute('height', String(shape.height));
    group.append(frame);
    const scale = this.unitScale();
    const size = 8 / scale;
    for (const [handle, point] of handlePoints(shape)) {
      const knob = document.createElementNS(SVG_NS, 'rect');
      knob.setAttribute('class', 'diagram-handle');
      knob.dataset.handle = handle;
      knob.setAttribute('x', String(point.x - size / 2));
      knob.setAttribute('y', String(point.y - size / 2));
      knob.setAttribute('width', String(size));
      knob.setAttribute('height', String(size));
      group.append(knob);
    }
    return group;
  }

  private appendCreateDraft(): void {
    const drag = this.drag;
    if (drag === null || drag.kind !== 'create') {
      return;
    }
    const box = boxFromDrag(drag.x0, drag.y0, drag.x, drag.y);
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('class', 'diagram-draft');
    rect.setAttribute('x', String(box.x));
    rect.setAttribute('y', String(box.y));
    rect.setAttribute('width', String(box.width));
    rect.setAttribute('height', String(box.height));
    this.svg.append(rect);
  }

  private appendConnectDraft(canvas: DiagramCanvas): void {
    const drag = this.drag;
    if (drag === null || drag.kind !== 'connect') {
      return;
    }
    const from = canvas.shapes.find((shape) => shape.id === drag.fromId);
    if (from === undefined) {
      return;
    }
    const target = shapeAtPoint(canvas, { x: drag.x, y: drag.y });
    const end = target !== null && target.id !== from.id
      ? connectorGeometry(canvas, { id: 'draft', from: from.id, to: target.id, label: '', stroke: this.colors.stroke })
      : null;
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('class', 'diagram-draft-line');
    line.setAttribute('x1', String(end?.x1 ?? from.x + from.width / 2));
    line.setAttribute('y1', String(end?.y1 ?? from.y + from.height / 2));
    line.setAttribute('x2', String(end?.x2 ?? drag.x));
    line.setAttribute('y2', String(end?.y2 ?? drag.y));
    line.setAttribute('stroke', this.colors.stroke);
    line.setAttribute('marker-end', `url(#${this.markerId})`);
    this.svg.append(line);
  }

  private selectedShape(canvas: DiagramCanvas): DiagramShape | null {
    const selection = this.selection;
    if (selection.kind !== 'shape') {
      return null;
    }
    return canvas.shapes.find((shape) => shape.id === selection.id) ?? null;
  }

  private handleAt(point: DiagramPoint, shape: DiagramShape): Handle | null {
    const slop = 8 / this.unitScale();
    for (const [handle, at] of handlePoints(shape)) {
      if (Math.abs(point.x - at.x) <= slop && Math.abs(point.y - at.y) <= slop) {
        return handle;
      }
    }
    return null;
  }

  private unitScale(): number {
    const rect = this.svg.getBoundingClientRect();
    const width = this.readCanvas().width;
    return rect.width > 0 && width > 0 ? rect.width / width : 1;
  }

  private eventPoint(event: MouseEvent): DiagramPoint | null {
    const rect = this.svg.getBoundingClientRect();
    const canvas = this.readCanvas();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  private capturePointer(event: PointerEvent): void {
    if (typeof this.svg.setPointerCapture === 'function') {
      try {
        this.svg.setPointerCapture(event.pointerId);
      } catch {
        // Linkedom and a lost pointer do not keep capture. The drag still commits on pointerup.
      }
    }
  }

  private selectionPos(): number | null {
    try {
      const domPos = this.view.posAtDOM(this.dom, 0);
      if (domPos >= 0) {
        return domPos;
      }
    } catch {
      // Node view not mounted in the document yet.
    }
    const fromPos = this.getPos();
    if (typeof fromPos === 'number' && fromPos >= 0) {
      return fromPos;
    }
    const index = this.blockIndex();
    if (index === null) {
      return null;
    }
    return blockStartPos(this.view.state.doc, index);
  }

  private activate(): void {
    const pos = this.selectionPos();
    if (pos === null) {
      return;
    }
    const selection = this.view.state.selection;
    const blockIndex = this.blockIndex();
    if (selection instanceof NodeSelection && selection.from === pos) {
      if (blockIndex !== null && blockGapCaretAfterBlock(this.view.state, blockIndex)) {
        this.view.dispatch(clearBlockGapCaret(this.view.state.tr).setMeta('pointer', true));
        this.selectNode();
        return;
      }
      this.dock();
      return;
    }
    this.view.dispatch(
      clearBlockGapCaret(this.view.state.tr)
        .setSelection(NodeSelection.create(this.view.state.doc, pos))
        .setMeta('pointer', true),
    );
    this.selectNode();
  }

  private nodeIsSelected(): boolean {
    const pos = this.selectionPos();
    if (pos === null) {
      return false;
    }
    const selection = this.view.state.selection;
    if (selection instanceof NodeSelection && selection.from === pos) {
      return true;
    }
    const active = this.view.dom.ownerDocument.activeElement;
    return active instanceof Node && this.dom.contains(active);
  }

  private blockIndex(): number | null {
    const fromGetPos = this.getPos();
    const resolved = typeof fromGetPos === 'number'
      ? fromGetPos
      : this.view.posAtDOM(this.dom, 0);
    if (typeof resolved !== 'number' || resolved < 0) {
      return this.blockIndexFromDom();
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private blockIndexFromDom(): number | null {
    const doc = this.view.state.doc;
    for (let index = 0; index < doc.childCount; index += 1) {
      const pos = blockStartPos(doc, index);
      const nodeDom = this.view.nodeDOM(pos);
      if (nodeDom === this.dom) {
        return index;
      }
      if (nodeDom instanceof Node && nodeDom.contains(this.dom)) {
        return index;
      }
    }
    return null;
  }

  private dock(): void {
    if (this.embedded !== null) {
      return;
    }
    const doc = this.view.dom.ownerDocument;
    this.bubble.toolbar.root.classList.add('bubble--shown', 'bubble--portaled');
    if (!globalToolbarEnabled(doc)) {
      return;
    }
    dockBubbleRoot(this.bubble.toolbar.root);
    const row = doc.querySelector('[data-global-toolbar-row]');
    if (row instanceof HTMLElement) {
      this.bubble.bindHost(row);
      this.bubble.toolbar.root.style.maxWidth = `${row.clientWidth}px`;
    }
    this.bubble.toolbar.layout();
    this.bubble.syncTool(this.tool);
    this.bubble.syncColors(this.colors);
    syncGlobalBlockToolbar(this.view);
  }
}

function paintShape(node: SVGElement, shape: DiagramShape): void {
  node.setAttribute('fill', shape.fill);
  node.setAttribute('stroke', shape.stroke);
  node.setAttribute('stroke-width', '2');
}

function cylinderNodes(
  outline: { x: number; y: number; width: number; height: number; cap: number },
  shape: DiagramShape,
): SVGElement[] {
  const { x, y, width, height, cap } = outline;
  const bodyTop = y + cap;
  const body = document.createElementNS(SVG_NS, 'rect');
  body.setAttribute('x', String(x));
  body.setAttribute('y', String(bodyTop));
  body.setAttribute('width', String(width));
  body.setAttribute('height', String(Math.max(0, height - cap * 2)));
  paintShape(body, shape);
  const bottom = document.createElementNS(SVG_NS, 'ellipse');
  bottom.setAttribute('cx', String(x + width / 2));
  bottom.setAttribute('cy', String(y + height - cap));
  bottom.setAttribute('rx', String(width / 2));
  bottom.setAttribute('ry', String(cap));
  paintShape(bottom, shape);
  const top = document.createElementNS(SVG_NS, 'ellipse');
  top.setAttribute('cx', String(x + width / 2));
  top.setAttribute('cy', String(bodyTop));
  top.setAttribute('rx', String(width / 2));
  top.setAttribute('ry', String(cap));
  paintShape(top, shape);
  return [body, bottom, top];
}

function handlePoints(shape: DiagramShape): [Handle, DiagramPoint][] {
  const right = shape.x + shape.width;
  const bottom = shape.y + shape.height;
  const cx = shape.x + shape.width / 2;
  const cy = shape.y + shape.height / 2;
  return [
    ['nw', { x: shape.x, y: shape.y }],
    ['n', { x: cx, y: shape.y }],
    ['ne', { x: right, y: shape.y }],
    ['e', { x: right, y: cy }],
    ['se', { x: right, y: bottom }],
    ['s', { x: cx, y: bottom }],
    ['sw', { x: shape.x, y: bottom }],
    ['w', { x: shape.x, y: cy }],
  ];
}

function resizeBox(origin: DiagramShape, handle: Handle, point: DiagramPoint): { x: number; y: number; width: number; height: number } {
  let left = origin.x;
  let right = origin.x + origin.width;
  let top = origin.y;
  let bottom = origin.y + origin.height;
  if (handle.includes('w')) {
    left = point.x;
  }
  if (handle.includes('e')) {
    right = point.x;
  }
  if (handle.includes('n')) {
    top = point.y;
  }
  if (handle.includes('s')) {
    bottom = point.y;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
