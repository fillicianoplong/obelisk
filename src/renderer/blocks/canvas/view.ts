import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import type { CanvasDiagramObject, CanvasInkObject } from '../../../shared/canvas/model.js';
import { SHAPE_DIAGRAM_SOURCE, scaleDiagramCanvasBox } from '../../../shared/diagram/shape-model.js';
import { ShapeDiagramSession, type EmbeddedDiagramHost } from '../diagram/canvas-editor.js';
import { diagramPayloadJson, type DiagramBlockPayload } from '../diagram/document.js';
import { stringifyPayload } from '../structured/payload.js';
import { dockBubbleRoot, globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { scaleStrokes } from '../../../shared/drawing/strokes.js';
import { bindStrokeSurface } from '../drawing/stroke-surface.js';
import { DrawingToolbar, type DrawingToolbarToolState } from '../drawing/toolbar.js';
import { DEFAULT_INK, DEFAULT_PEN_SIZE, isHighlighterStroke } from '../../../shared/drawing/strokes.js';
import { renderStrokeElement } from '../../../shared/drawing/render.js';
import { attachStructuredFrameResize } from '../structured/frame-resize-handles.js';
import { structuredColumnWidthPx } from '../structured/content-width.js';
import { applyStructuredBlockLayoutStyles } from '../structured/block-layout-payload.js';
import { enterAfterSelectedBlockCommand } from '../../editor/structured-block-caret.js';
import { clearBlockGapCaret } from '../../editor/block-gap-caret.js';
import { blockStartPos } from '../table/position.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { registerSharedBlockLayoutTools } from '../bubble/shared-block-layout-tools.js';
import { parseCanvasPayload, defaultCanvasBody } from './document.js';
import { replaceCanvasPayload } from './commands.js';
import { DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import { syncGlobalBlockToolbar } from '../../editor/global-block-toolbar-plugin.js';
import { syncBlockFocusRing, bubbleInteractionTarget } from '../bubble/block-focus.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import './canvas.css';
import '../structured/structured-frame.css';
import '../bubble/bubble.css';

const MIN_SIZE = 120;
const MAX_SIZE = 8000;
const STROKE_OPTIONS = { useDocumentColors: true } as const;

function primaryInk(objects: CanvasInkObject[]): CanvasInkObject | null {
  for (const object of objects) {
    if (object.kind === 'ink') {
      return object;
    }
  }
  return null;
}

export class CanvasBlockView implements NodeView {
  dom: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  private readonly frameHost: HTMLElement;

  private readonly surface: HTMLElement;

  private readonly svg: SVGSVGElement;

  private readonly liveLayer: SVGGElement;

  private readonly toolbarRoot: HTMLElement;

  private drawingToolbar!: DrawingToolbar;

  private detachFrameResize: (() => void) | null = null;

  private unbindSurface: (() => void) | null = null;

  private liveW = 0;

  private liveH = 0;

  private diagramSession: ShapeDiagramSession | null = null;

  private diagramHost: EmbeddedDiagramHost | null = null;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'canvas-block structured-block block-bubble-host';
    this.dom.dataset.blockType = 'canvas';
    this.toolbarRoot = document.createElement('div');
    this.toolbarRoot.className = 'canvas-toolbar-row';
    this.diagramHost = this.createDiagramHost();
    this.drawingToolbar = new DrawingToolbar({
      getState: () => this.toolState,
      setState: (patch) => {
        this.toolState = { ...this.toolState, ...patch };
        this.drawingToolbar.sync();
      },
      onUndo: () => {},
      onRedo: () => {},
      onClear: () => {
        const ink = this.inkLayer();
        if (ink !== null && ink.strokes.length > 0) {
          this.commitInk({ ...ink, strokes: [] });
        }
      },
      ownerDocument: view.dom.ownerDocument,
      prepare: (bubble) => {
        registerSharedBlockLayoutTools(bubble, view.dom.ownerDocument, view, { dividerId: 'div-canvas-layout' });
      },
    });
    this.drawingToolbar.root.classList.add('drawing-toolbar');
    this.toolbarRoot.append(this.drawingToolbar.root);
    this.surface = document.createElement('div');
    this.surface.className = 'canvas-surface drawing-surface';
    this.surface.setAttribute('role', 'img');
    this.surface.setAttribute('aria-label', 'Graphics canvas');
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.liveLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.liveLayer.setAttribute('class', 'drawing-live-stroke');
    this.svg.append(this.liveLayer);
    this.surface.append(this.svg);
    this.frameHost = document.createElement('div');
    this.frameHost.className = 'canvas-frame-host structured-content-frame';
    this.frameHost.append(this.surface);
    this.dom.append(this.toolbarRoot, this.frameHost);
    this.detachFrameResize = attachStructuredFrameResize({
      host: this.frameHost,
      minWidth: MIN_SIZE,
      maxWidth: MAX_SIZE,
      minHeight: MIN_SIZE,
      maxHeight: MAX_SIZE,
      readSize: () => {
        const body = parseCanvasPayload(this.node.attrs);
        return {
          width: body?.width ?? this.liveW,
          height: body?.height ?? this.liveH,
        };
      },
      onPreview: (size) => {
        this.liveW = size.width;
        this.liveH = size.height;
        this.applyFrameSize(size.width, size.height);
      },
      onCommit: (size) => {
        const body = this.bodyFromNode();
        if (body === null) {
          return;
        }
        let objects = body.objects;
        const ink = primaryInk(body.objects as CanvasInkObject[]);
        if (ink !== null) {
          const strokes = scaleStrokes(ink.strokes, ink.width, ink.height, size.width, size.height);
          objects = objects.map((object) => (
            object.kind === 'ink'
              ? { ...object, x: 0, y: 0, width: size.width, height: size.height, strokes }
              : object
          ));
        }
        const diagram = objects.find((object): object is CanvasDiagramObject => object.kind === 'diagram');
        if (diagram !== undefined) {
          const canvas = scaleDiagramCanvasBox(diagram.canvas, size.width, size.height);
          objects = objects.map((object) => (
            object.kind === 'diagram'
              ? { ...object, canvas, width: size.width, height: size.height }
              : object
          ));
        }
        this.commitBody({ ...body, width: size.width, height: size.height, objects });
      },
      cornerLocksAspect: false,
    });
    this.bindSurface();
    this.bindSelect();
    this.render(node);
  }

  private toolState: DrawingToolbarToolState = {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium',
    width: DEFAULT_PEN_SIZE,
  };

  private createDiagramHost(): EmbeddedDiagramHost {
    return {
      readPayload: (): DiagramBlockPayload | null => {
        const body = this.bodyFromNode();
        const diagram = body?.objects.find((object): object is CanvasDiagramObject => object.kind === 'diagram');
        if (body === null || diagram === undefined) {
          return null;
        }
        return {
          source: SHAPE_DIAGRAM_SOURCE,
          canvas: diagram.canvas,
          frameWidth: body.width,
          frameHeight: body.height,
          grid: body.grid,
        };
      },
      commitPayload: (payload) => {
        const body = this.bodyFromNode();
        if (body === null || payload.canvas === null) {
          return;
        }
        const objects = body.objects.map((object) => (
          object.kind === 'diagram'
            ? { ...object, canvas: payload.canvas!, width: body.width, height: body.height }
            : object
        ));
        this.commitBody({
          ...body,
          objects,
          grid: payload.grid ?? body.grid,
        });
      },
      commitFrameSize: (width, height) => {
        const body = this.bodyFromNode();
        if (body === null) {
          return;
        }
        let objects = body.objects;
        const diagram = objects.find((object): object is CanvasDiagramObject => object.kind === 'diagram');
        if (diagram !== undefined) {
          const canvas = scaleDiagramCanvasBox(diagram.canvas, width, height);
          objects = objects.map((object) => (
            object.kind === 'diagram'
              ? { ...object, canvas, width, height }
              : object
          ));
        }
        this.commitBody({ ...body, width, height, objects });
      },
    };
  }

  private bodyFromNode(node: ProseNode = this.node): NonNullable<ReturnType<typeof parseCanvasPayload>> | null {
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

  private syncDiagramLayer(body: NonNullable<ReturnType<typeof parseCanvasPayload>>): void {
    const diagram = body.objects.find((object): object is CanvasDiagramObject => object.kind === 'diagram');
    if (diagram === undefined) {
      if (this.diagramSession !== null) {
        this.diagramSession.destroy();
        this.diagramSession = null;
      }
      this.surface.hidden = false;
      this.drawingToolbar.root.hidden = false;
      return;
    }
    this.surface.hidden = true;
    if (this.diagramSession === null && this.diagramHost !== null) {
      const payload = diagramPayloadJson({
        source: SHAPE_DIAGRAM_SOURCE,
        canvas: diagram.canvas,
        frameWidth: body.width,
        frameHeight: body.height,
        grid: body.grid,
      });
      const proxy = this.node.type.create({
        blockId: body.id,
        blockType: 'diagram',
        payload: stringifyPayload(payload),
      });
      this.diagramSession = new ShapeDiagramSession(proxy, this.view, this.getPos, this.diagramHost);
      this.frameHost.append(this.diagramSession.dom);
      this.toolbarRoot.append(this.diagramSession.toolbarElement);
      this.diagramSession.dom.addEventListener('mousedown', (event) => {
        event.stopPropagation();
      });
    }
    this.drawingToolbar.root.hidden = body.objects.some((object) => object.kind === 'ink') === false;
    this.applyFrameSize(body.width, body.height);
  }

  private inkLayer(): CanvasInkObject | null {
    const body = parseCanvasPayload(this.node.attrs);
    if (body === null) {
      return null;
    }
    return primaryInk(body.objects as CanvasInkObject[]);
  }

  private commitInk(ink: CanvasInkObject): void {
    const body = parseCanvasPayload(this.node.attrs);
    if (body === null) {
      return;
    }
    const objects = body.objects.map((object) => (object.kind === 'ink' && object.id === ink.id ? ink : object));
    this.commitBody({ ...body, objects });
  }

  private commitBody(body: NonNullable<ReturnType<typeof parseCanvasPayload>>): void {
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    const tr = markCloseHistoryGroup(replaceCanvasPayload(this.view.state.tr, index, body));
    this.view.dispatch(tr);
  }

  private blockIndex(): number | null {
    const fromGetPos = this.getPos();
    const resolved = typeof fromGetPos === 'number' ? fromGetPos : this.view.posAtDOM(this.dom, 0);
    if (typeof resolved !== 'number' || resolved < 0) {
      return null;
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private applyFrameSize(width: number, height: number): void {
    this.frameHost.style.width = `min(${width}px, 100%)`;
    this.frameHost.style.height = `${height}px`;
    this.surface.style.width = '100%';
    this.surface.style.height = '100%';
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  private renderStrokes(): void {
    const ink = this.inkLayer();
    if (ink === null) {
      return;
    }
    while (this.svg.childNodes.length > 1) {
      this.svg.removeChild(this.svg.firstChild!);
    }
    const strokeLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const ordered = [
      ...ink.strokes.map((stroke, index) => ({ stroke, index })).filter((item) => isHighlighterStroke(item.stroke)),
      ...ink.strokes.map((stroke, index) => ({ stroke, index })).filter((item) => !isHighlighterStroke(item.stroke)),
    ];
    for (const item of ordered) {
      strokeLayer.append(renderStrokeElement(this.view.dom.ownerDocument, item.stroke, item.index, STROKE_OPTIONS));
    }
    this.svg.insertBefore(strokeLayer, this.liveLayer);
    this.applyFrameSize(ink.width, ink.height);
  }

  private bindSurface(): void {
    this.unbindSurface = bindStrokeSurface({
      surface: this.surface,
      svg: this.svg,
      liveLayer: this.liveLayer,
      getLayer: () => {
        const ink = this.inkLayer();
        return ink === null ? null : { width: ink.width, height: ink.height, strokes: ink.strokes };
      },
      onCommit: (strokes) => {
        const ink = this.inkLayer();
        if (ink !== null) {
          this.commitInk({ ...ink, strokes });
        }
      },
      getToolState: () => this.toolState,
    });
    this.surface.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        enterAfterSelectedBlockCommand()(this.view.state, this.view.dispatch, this.view);
      }
    });
  }

  private bindSelect(): void {
    this.dom.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || bubbleInteractionTarget(event.target)) {
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('.structured-frame-handle') !== null) {
        return;
      }
      const pos = typeof this.getPos() === 'number' ? this.getPos()! : blockStartPos(this.view.state.doc, this.blockIndex() ?? 0);
      const tr = clearBlockGapCaret(this.view.state.tr)
        .setSelection(NodeSelection.create(this.view.state.doc, pos))
        .setMeta('pointer', true);
      this.view.dispatch(tr);
      this.selectNode();
      this.view.focus();
    });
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
    const columnPx = structuredColumnWidthPx(this.dom, DEFAULT_DRAWING_WIDTH);
    if (body.width < columnPx - 4) {
      const ink = primaryInk(body.objects as CanvasInkObject[]);
      if (ink !== null && ink.strokes.length === 0) {
        const nextWidth = Math.min(MAX_SIZE, columnPx);
        const frameHeight = body.height;
        body = {
          ...body,
          width: nextWidth,
          objects: body.objects.map((object) => (
            object.kind === 'ink'
              ? { ...object, width: nextWidth, height: frameHeight }
              : object
          )),
        };
      }
    }
    this.syncDiagramLayer(body);
    if (!this.surface.hidden) {
      this.renderStrokes();
      this.applyFrameSize(body.width, body.height);
    }
    this.drawingToolbar.sync();
  }

  update(node: ProseNode): boolean {
    if (node.attrs.blockType !== 'canvas') {
      return false;
    }
    this.render(node);
    return true;
  }

  selectNode(): void {
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    this.dom.classList.add('ProseMirror-selectednode');
    this.drawingToolbar.root.classList.add('bubble--shown');
    const doc = this.view.dom.ownerDocument;
    if (globalToolbarEnabled(doc)) {
      dockBubbleRoot(this.drawingToolbar.root);
      if (this.diagramSession !== null) {
        dockBubbleRoot(this.diagramSession.toolbarElement);
      }
    }
    this.diagramSession?.selectNode();
    syncGlobalBlockToolbar(this.view);
  }

  deselectNode(): void {
    this.diagramSession?.deselectNode();
    syncBlockFocusRing(this.dom, { selected: false });
    this.dom.classList.remove('ProseMirror-selectednode');
    this.drawingToolbar.root.classList.remove('bubble--shown');
  }

  stopEvent(event: Event): boolean {
    if (this.diagramSession !== null) {
      const handled = this.diagramSession.stopEvent(event);
      if (handled) {
        return true;
      }
    }
    if (event instanceof KeyboardEvent) {
      return false;
    }
    return bubbleInteractionTarget(event.target);
  }

  destroy(): void {
    this.diagramSession?.destroy();
    this.diagramSession = null;
    this.unbindSurface?.();
    this.detachFrameResize?.();
    this.drawingToolbar.destroy();
  }

  ignoreMutation(): boolean {
    return true;
  }
}