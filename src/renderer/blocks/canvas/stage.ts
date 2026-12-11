import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import type {
  CanvasBlockBody,
  CanvasDiagramObject,
  CanvasImageObject,
  CanvasInkObject,
  CanvasObject,
  CanvasSignatureObject,
} from '../../../shared/canvas/model.js';
import {
  SHAPE_DIAGRAM_SOURCE,
  emptyDiagramCanvas,
  scaleDiagramCanvasBox,
} from '../../../shared/diagram/shape-model.js';
import { diagramCanvasToSvg } from '../../../shared/diagram/shape-svg.js';
import { DEFAULT_INK, DEFAULT_PEN_SIZE, isHighlighterStroke, scaleStrokes } from '../../../shared/drawing/strokes.js';
import { pageThemeIsDark } from '../../../shared/drawing/colors.js';
import { renderStrokeElement } from '../../../shared/drawing/render.js';
import { bindStrokeSurface } from '../drawing/stroke-surface.js';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { activeImageStore } from '../image/assets.js';
import {
  ShapeDiagramSession,
  type EmbeddedDiagramHost,
} from '../diagram/canvas-editor.js';
import { diagramPayloadJson, type DiagramBlockPayload } from '../diagram/document.js';
import { stringifyPayload } from '../structured/payload.js';
import { newBlockId } from '../../editor/block-id.js';
import { attachCanvasObjectBox, applyObjectBoxStyle, type CanvasObjectBox } from './object-box.js';
import type { CanvasInteractionMode } from './toolbar.js';
import type { DrawingToolbarToolState } from '../drawing/toolbar.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import { DEFAULT_SIGNATURE_WIDTH } from '../signature/document.js';
import type { ShapeDiagramBubbleCallbacks } from '../diagram/diagram-bubble.js';

const MIN_OBJECT = 24;

type Body = CanvasBlockBody & { id: string };

export interface CanvasStageOptions {
  view: EditorView;
  getPos: () => number | undefined;
  frameHost: HTMLElement;
  onCommit: (body: Body) => void;
  readBody: () => Body | null;
  readNode: () => ProseNode;
  onActivate?: () => void;
}

interface ObjectSlot {
  shell: HTMLElement;
  content: HTMLElement;
  detachResize: (() => void) | null;
  unbindInk: (() => void) | null;
  diagramSession: ShapeDiagramSession | null;
}

export class CanvasStage {
  readonly stage: HTMLElement;

  private readonly options: CanvasStageOptions;

  private readonly slots = new Map<string, ObjectSlot>();

  private selectedId: string | null = null;

  private mode: CanvasInteractionMode = 'select';

  private inkState: DrawingToolbarToolState = {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium',
    width: DEFAULT_PEN_SIZE,
  };

  private diagramHost: EmbeddedDiagramHost | null = null;

  private moveDrag: { id: string; startX: number; startY: number; originX: number; originY: number } | null = null;

  private canvasW = 0;

  private canvasH = 0;

  constructor(options: CanvasStageOptions) {
    this.options = options;
    this.stage = document.createElement('div');
    this.stage.className = 'canvas-objects-stage';
    this.options.frameHost.append(this.stage);
    this.diagramHost = this.createDiagramHost();
    this.bindStagePointer();
  }

  getSelectedObjectId(): string | null {
    return this.selectedId;
  }

  getInteractionMode(): CanvasInteractionMode {
    return this.mode;
  }

  isDiagramTextEditing(): boolean {
    if (this.selectedId === null) {
      return false;
    }
    return this.slots.get(this.selectedId)?.diagramSession?.isDiagramTextEditing() ?? false;
  }

  selectObject(id: string | null): void {
    this.selectedId = id;
    this.syncSelectionChrome();
    this.mountActiveDiagram();
  }

  sync(body: Body, node: ProseNode): void {
    this.canvasW = body.width;
    this.canvasH = body.height;
    this.stage.style.width = `${body.width}px`;
    this.stage.style.height = `${body.height}px`;
    const ids = new Set(body.objects.map((object) => object.id));
    for (const id of this.slots.keys()) {
      if (!ids.has(id)) {
        this.destroySlot(id);
      }
    }
    body.objects.forEach((object, index) => {
      this.ensureSlot(object, index);
      this.renderObject(object, node);
    });
    this.syncSelectionChrome();
    this.mountActiveDiagram();
  }

  deleteSelectedObject(): void {
    this.deleteSelected();
  }

  destroy(): void {
    for (const id of [...this.slots.keys()]) {
      this.destroySlot(id);
    }
    this.stage.remove();
  }

  createToolbarCallbacks(view: EditorView) {
    return {
      getMode: () => this.mode,
      setMode: (mode: CanvasInteractionMode) => {
        this.mode = mode;
        const body = this.options.readBody();
        if (body === null) {
          return;
        }
        if (mode === 'ink') {
          let ink = body.objects.find((object) => object.kind === 'ink');
          if (ink === undefined) {
            ink = defaultInkObject(body.width, body.height);
            this.options.onCommit(addCanvasObject(body, ink));
          }
          this.selectObject(ink.id);
        } else if (mode === 'diagram') {
          this.ensureDiagramEditing(body);
        }
      },
      getInkState: () => this.inkState,
      setInkState: (patch: Partial<DrawingToolbarToolState>) => {
        this.inkState = { ...this.inkState, ...patch };
      },
      onClearInk: () => {
        const ink = this.selectedInk();
        if (ink !== null) {
          this.updateObject(ink.id, { ...ink, strokes: [] } as CanvasObject);
        }
      },
      diagram: this.diagramCallbacks(),
      onInsertImage: () => requestShellCommand('insert-image-dialog', view.dom.ownerDocument.defaultView),
      onInsertSignature: () => {
        const body = this.options.readBody();
        if (body === null) {
          return;
        }
        const id = newBlockId();
        const widthPx = Math.round(DEFAULT_SIGNATURE_WIDTH * 96);
        const signature: CanvasSignatureObject = {
          kind: 'signature',
          id,
          x: 24,
          y: 24,
          width: widthPx,
          height: Math.round(widthPx * 0.35),
          sha256: '',
        };
        this.options.onCommit(addCanvasObject(body, signature));
        this.selectObject(id);
        requestShellCommand('insert-signature', view.dom.ownerDocument.defaultView);
      },
      onBringForward: () => this.reorderSelected(1),
      onSendBackward: () => this.reorderSelected(-1),
      onDeleteObject: () => this.deleteSelected(),
    };
  }

  private ensureDiagramEditing(body: Body): void {
    this.mode = 'diagram';
    let diagram = this.selectedDiagram()
      ?? body.objects.find((object) => object.kind === 'diagram');
    if (diagram === undefined) {
      diagram = defaultDiagramObject(body.width, body.height);
      this.options.onCommit(addCanvasObject(body, diagram));
      diagram = this.options.readBody()?.objects.find((object) => object.kind === 'diagram') ?? diagram;
    }
    this.selectObject(diagram.id);
    const fresh = this.options.readBody();
    if (fresh !== null) {
      this.sync(fresh, this.options.readNode());
    }
  }

  private diagramCallbacks(): ShapeDiagramBubbleCallbacks {
    const session = () => {
      const id = this.selectedId;
      if (id === null) {
        return null;
      }
      const body = this.options.readBody();
      const object = body?.objects.find((entry) => entry.id === id);
      if (object?.kind !== 'diagram') {
        return null;
      }
      return this.slots.get(id)?.diagramSession ?? null;
    };
    const fallbackGrid = () => this.options.readBody()?.grid ?? { size: 8, visible: false, snap: true };
    const fallbackColors = { fill: '#FFFFFF', stroke: '#1F2630', textColor: '#1F2630' };
    return {
      getTool: () => session()?.getDiagramTool() ?? 'select',
      setTool: (tool) => {
        const body = this.options.readBody();
        if (body !== null) {
          this.ensureDiagramEditing(body);
        }
        session()?.setDiagramTool(tool);
      },
      getColors: () => session()?.diagramHostToolbarCallbacks().getColors() ?? fallbackColors,
      setColor: (channel, color) => {
        session()?.diagramHostToolbarCallbacks().setColor(channel, color);
      },
      getConnectorStyle: () => session()?.diagramHostToolbarCallbacks().getConnectorStyle()
        ?? { strokeWidth: 2, arrow: 'end' },
      setConnectorStyle: (patch) => {
        session()?.diagramHostToolbarCallbacks().setConnectorStyle(patch);
      },
      deleteSelection: () => session()?.diagramDeleteSelection(),
      getGrid: () => session()?.diagramHostToolbarCallbacks().getGrid() ?? fallbackGrid(),
      setGrid: (patch) => {
        const active = session();
        if (active !== null) {
          active.diagramHostToolbarCallbacks().setGrid(patch);
          return;
        }
        const body = this.options.readBody();
        if (body !== null) {
          this.options.onCommit({ ...body, grid: { ...body.grid, ...patch } });
        }
      },
    };
  }

  private createDiagramHost(): EmbeddedDiagramHost {
    return {
      readPayload: (): DiagramBlockPayload | null => {
        const object = this.selectedDiagram();
        const body = this.options.readBody();
        if (object === null || body === null) {
          return null;
        }
        return {
          source: SHAPE_DIAGRAM_SOURCE,
          canvas: object.canvas,
          frameWidth: object.width,
          frameHeight: object.height,
          grid: body.grid,
        };
      },
      commitPayload: (payload) => {
        const object = this.selectedDiagram();
        const body = this.options.readBody();
        if (object === null || body === null || payload.canvas === null) {
          return;
        }
        const nextObject: CanvasDiagramObject = { ...object, canvas: payload.canvas };
        const objects = body.objects.map((entry) => (entry.id === object.id ? nextObject : entry));
        this.options.onCommit({
          ...body,
          objects,
          grid: payload.grid ?? body.grid,
        });
      },
      commitFrameSize: (width, height) => {
        const object = this.selectedDiagram();
        const body = this.options.readBody();
        if (object === null || body === null) {
          return;
        }
        const canvas = scaleDiagramCanvasBox(object.canvas, width, height);
        this.updateObject(object.id, { ...object, width, height, canvas });
      },
    };
  }

  private patchObjects(body: Body, id: string, next: CanvasObject, bodyPatch?: Body): void {
    const objects = body.objects.map((object) => (object.id === id ? next : object));
    this.options.onCommit({ ...(bodyPatch ?? body), objects });
  }

  private updateObject(id: string, next: CanvasObject): void {
    const body = this.options.readBody();
    if (body === null) {
      return;
    }
    this.patchObjects(body, id, next);
  }

  private selectedInk(): CanvasInkObject | null {
    const body = this.options.readBody();
    if (body === null || this.selectedId === null) {
      return null;
    }
    const object = body.objects.find((entry) => entry.id === this.selectedId);
    return object?.kind === 'ink' ? object : null;
  }

  private selectedDiagram(): CanvasDiagramObject | null {
    const body = this.options.readBody();
    if (body === null || this.selectedId === null) {
      return null;
    }
    const object = body.objects.find((entry) => entry.id === this.selectedId);
    return object?.kind === 'diagram' ? object : null;
  }

  private destroySlot(id: string): void {
    const slot = this.slots.get(id);
    if (slot === undefined) {
      return;
    }
    slot.detachResize?.();
    slot.unbindInk?.();
    slot.diagramSession?.destroy();
    slot.shell.remove();
    this.slots.delete(id);
  }

  private ensureSlot(object: CanvasObject, zIndex: number): void {
    if (this.slots.has(object.id)) {
      const slot = this.slots.get(object.id)!;
      slot.shell.style.zIndex = String(zIndex);
      return;
    }
    const shell = document.createElement('div');
    shell.className = 'canvas-object-shell';
    shell.dataset.objectId = object.id;
    shell.style.zIndex = String(zIndex);
    const content = document.createElement('div');
    content.className = 'canvas-object-content';
    shell.append(content);
    shell.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.stopPropagation();
      const wasSelected = this.selectedId === object.id;
      this.options.onActivate?.();
      this.selectObject(object.id);
      const onResizeHandle = event.target instanceof HTMLElement
        && event.target.closest('.structured-frame-handle') !== null;
      const allowBodyDrag = object.kind !== 'ink' && !onResizeHandle;
      if (this.mode === 'select' && wasSelected && (onResizeHandle || allowBodyDrag)) {
        this.startMove(object.id, event);
      }
    });
    shell.addEventListener('dblclick', (event) => {
      if (object.kind === 'signature') {
        event.preventDefault();
        event.stopPropagation();
        requestShellCommand('signature-change', this.options.view.dom.ownerDocument.defaultView);
      }
    });
    this.stage.append(shell);
    this.slots.set(object.id, {
      shell,
      content,
      detachResize: null,
      unbindInk: null,
      diagramSession: null,
    });
  }

  private startMove(id: string, event: MouseEvent): void {
    const body = this.options.readBody();
    if (body === null) {
      return;
    }
    const object = body.objects.find((entry) => entry.id === id);
    if (object === undefined) {
      return;
    }
    this.moveDrag = {
      id,
      startX: event.clientX,
      startY: event.clientY,
      originX: object.x,
      originY: object.y,
    };
    const onMove = (moveEvent: PointerEvent) => {
      if (this.moveDrag === null || this.moveDrag.id !== id) {
        return;
      }
      const zoom = pageZoom(this.options.frameHost);
      const dx = (moveEvent.clientX - this.moveDrag.startX) / zoom;
      const dy = (moveEvent.clientY - this.moveDrag.startY) / zoom;
      const box: CanvasObjectBox = {
        x: Math.max(0, Math.round(this.moveDrag.originX + dx)),
        y: Math.max(0, Math.round(this.moveDrag.originY + dy)),
        width: object.width,
        height: object.height,
      };
      const slot = this.slots.get(id);
      if (slot !== undefined) {
        applyObjectBoxStyle(slot.shell, box);
      }
    };
    const onUp = () => {
      if (this.moveDrag === null || this.moveDrag.id !== id) {
        return;
      }
      const slot = this.slots.get(id);
      if (slot !== undefined) {
        const x = Number.parseFloat(slot.shell.style.left) || object.x;
        const y = Number.parseFloat(slot.shell.style.top) || object.y;
        this.updateObject(id, { ...object, x, y });
      }
      this.moveDrag = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  private renderObject(object: CanvasObject, node: ProseNode): void {
    const slot = this.slots.get(object.id);
    if (slot === undefined) {
      return;
    }
    applyObjectBoxStyle(slot.shell, {
      x: object.x,
      y: object.y,
      width: object.width,
      height: object.height,
    });
    slot.detachResize?.();
    slot.detachResize = attachCanvasObjectBox({
      shell: slot.shell,
      minWidth: MIN_OBJECT,
      minHeight: MIN_OBJECT,
      maxWidth: this.canvasW,
      maxHeight: this.canvasH,
      readBox: () => ({
        x: object.x,
        y: object.y,
        width: object.width,
        height: object.height,
      }),
      onPreview: (box) => {
        if (object.kind === 'ink') {
          const ink = object as CanvasInkObject;
          const strokes = scaleStrokes(ink.strokes, ink.width, ink.height, box.width, box.height);
          this.paintInk(slot.content, strokes, box.width, box.height);
        }
        applyObjectBoxStyle(slot.shell, box);
      },
      onCommit: (box) => {
        let next: CanvasObject = { ...object, ...box };
        if (object.kind === 'ink') {
          const ink = object as CanvasInkObject;
          next = {
            ...ink,
            ...box,
            strokes: scaleStrokes(ink.strokes, ink.width, ink.height, box.width, box.height),
          };
        }
        if (object.kind === 'diagram') {
          const diagram = object as CanvasDiagramObject;
          next = {
            ...diagram,
            ...box,
            canvas: scaleDiagramCanvasBox(diagram.canvas, box.width, box.height),
          };
        }
        this.updateObject(object.id, next);
      },
      cornerLocksAspect: object.kind === 'image',
    });

    if (object.kind === 'ink') {
      this.renderInkObject(object, slot);
      return;
    }
    if (object.kind === 'diagram') {
      this.renderDiagramObject(object, slot, node);
      return;
    }
    if (object.kind === 'image') {
      this.renderImageObject(object, slot);
      return;
    }
    this.renderSignatureObject(object, slot);
  }

  private renderInkObject(object: CanvasInkObject, slot: ObjectSlot): void {
    slot.diagramSession?.destroy();
    slot.diagramSession = null;
    slot.content.replaceChildren();
    const surface = document.createElement('div');
    surface.className = 'canvas-ink-surface drawing-surface';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const liveLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    liveLayer.setAttribute('class', 'drawing-live-stroke');
    svg.append(liveLayer);
    surface.append(svg);
    slot.content.append(surface);
    this.paintInk(slot.content, object.strokes, object.width, object.height);
    slot.unbindInk?.();
    if (this.selectedId === object.id && this.mode === 'ink') {
      slot.unbindInk = bindStrokeSurface({
        surface,
        svg,
        liveLayer,
        getLayer: () => ({ width: object.width, height: object.height, strokes: object.strokes }),
        onCommit: (strokes) => this.updateObject(object.id, { ...object, strokes }),
        getToolState: () => this.inkState,
      });
    }
  }

  private paintInk(host: HTMLElement, strokes: CanvasInkObject['strokes'], width: number, height: number): void {
    const svg = host.querySelector('svg');
    // instanceof SVGSVGElement throws where that global is missing (linkedom).
    // localName is the same check in a browser and in the unit DOM.
    if (svg === null || svg.localName !== 'svg') {
      return;
    }
    const live = svg.querySelector('.drawing-live-stroke');
    svg.replaceChildren();
    if (live !== null && live.localName === 'g') {
      svg.append(live);
    }
    const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const ordered = [
      ...strokes.map((stroke, index) => ({ stroke, index })).filter((item) => isHighlighterStroke(item.stroke)),
      ...strokes.map((stroke, index) => ({ stroke, index })).filter((item) => !isHighlighterStroke(item.stroke)),
    ];
    for (const item of ordered) {
      layer.append(renderStrokeElement(document, item.stroke, item.index, this.strokeRenderOptions()));
    }
    svg.insertBefore(layer, live ?? null);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  private renderDiagramObject(object: CanvasDiagramObject, slot: ObjectSlot, node: ProseNode): void {
    const editLive = this.selectedId === object.id && this.mode === 'diagram';
    if (!editLive) {
      slot.unbindInk?.();
      slot.unbindInk = null;
      slot.diagramSession?.destroy();
      slot.diagramSession = null;
      slot.content.replaceChildren();
      const preview = document.createElement('div');
      preview.className = 'canvas-diagram-preview';
      preview.innerHTML = diagramCanvasToSvg(object.canvas);
      slot.content.append(preview);
      return;
    }
    const body = this.options.readBody();
    if (body === null || this.diagramHost === null) {
      return;
    }
    const payload = diagramPayloadJson({
      source: SHAPE_DIAGRAM_SOURCE,
      canvas: object.canvas,
      frameWidth: object.width,
      frameHeight: object.height,
      grid: body.grid,
    });
    const proxy = node.type.create({
      blockId: body.id,
      blockType: 'diagram',
      payload: stringifyPayload(payload),
    });
    if (slot.diagramSession === null) {
      slot.content.replaceChildren();
      slot.diagramSession = new ShapeDiagramSession(
        proxy,
        this.options.view,
        this.options.getPos,
        this.diagramHost,
      );
      slot.content.append(slot.diagramSession.dom);
    } else if (!slot.diagramSession.isDiagramTextEditing()) {
      slot.diagramSession.update(proxy);
    }
    slot.diagramSession.selectNode();
  }

  private renderImageObject(object: CanvasImageObject, slot: ObjectSlot): void {
    slot.content.replaceChildren();
    const img = document.createElement('img');
    img.className = 'canvas-object-image';
    img.alt = object.alt ?? '';
    img.draggable = false;
    const asset = isStoredSha256(object.sha256) ? activeImageStore().get(object.sha256) : undefined;
    if (asset !== undefined) {
      const copy = new Uint8Array(asset.bytes.byteLength);
      copy.set(asset.bytes);
      img.src = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
    }
    slot.content.append(img);
  }

  private renderSignatureObject(object: CanvasSignatureObject, slot: ObjectSlot): void {
    slot.content.replaceChildren();
    const figure = document.createElement('figure');
    figure.className = 'canvas-object-signature';
    const img = document.createElement('img');
    img.className = 'canvas-signature-preview';
    img.alt = 'Signature';
    img.draggable = false;
    if (isStoredSha256(object.sha256)) {
      const asset = activeImageStore().get(object.sha256);
      if (asset !== undefined) {
        const copy = new Uint8Array(asset.bytes.byteLength);
        copy.set(asset.bytes);
        img.src = URL.createObjectURL(new Blob([copy], { type: 'image/png' }));
      }
    }
    figure.append(img);
    slot.content.append(figure);
  }

  private mountActiveDiagram(): void {
    // diagram sessions are mounted per-object during renderObject
  }

  private syncSelectionChrome(): void {
    const body = this.options.readBody();
    for (const [id, slot] of this.slots) {
      slot.shell.classList.toggle('canvas-object-selected', id === this.selectedId);
      const object = body?.objects.find((entry) => entry.id === id);
      const passThroughInk = object?.kind === 'ink'
        && this.mode === 'select'
        && id !== this.selectedId;
      slot.shell.style.pointerEvents = passThroughInk ? 'none' : '';
      const handles = slot.shell.querySelectorAll('.structured-frame-handle');
      for (const handle of handles) {
        (handle as HTMLElement).hidden = id !== this.selectedId;
      }
    }
  }

  private reorderSelected(delta: number): void {
    const body = this.options.readBody();
    if (body === null || this.selectedId === null) {
      return;
    }
    const index = body.objects.findIndex((object) => object.id === this.selectedId);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= body.objects.length) {
      return;
    }
    const objects = [...body.objects];
    const [item] = objects.splice(index, 1);
    objects.splice(next, 0, item);
    this.options.onCommit({ ...body, objects });
  }

  private deleteSelected(): void {
    const body = this.options.readBody();
    if (body === null || this.selectedId === null) {
      return;
    }
    const objects = body.objects.filter((object) => object.id !== this.selectedId);
    this.selectedId = null;
    this.options.onCommit({ ...body, objects });
  }

  private bindStagePointer(): void {
    this.stage.addEventListener('mousedown', (event) => {
      if (event.target !== this.stage || event.button !== 0) {
        return;
      }
      this.options.onActivate?.();
      this.selectObject(null);
    });
  }

  private strokeRenderOptions(): { darkTheme: boolean } {
    const doc = this.options.view.dom.ownerDocument;
    return { darkTheme: pageThemeIsDark(doc) };
  }
}

function pageZoom(host: HTMLElement): number {
  const raw = host.ownerDocument.defaultView?.getComputedStyle(host).getPropertyValue('--page-zoom').trim() ?? '';
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function addCanvasObject(body: Body, object: CanvasObject): Body {
  return {
    ...body,
    width: Math.max(body.width, object.x + object.width),
    height: Math.max(body.height, object.y + object.height),
    objects: [...body.objects, object],
  };
}

export function defaultDiagramObject(frameWidth: number, frameHeight: number): CanvasDiagramObject {
  const width = Math.max(MIN_OBJECT, Math.round(frameWidth));
  const height = Math.max(MIN_OBJECT, Math.round(frameHeight));
  return {
    kind: 'diagram',
    id: newBlockId(),
    x: 0,
    y: 0,
    width,
    height,
    canvas: scaleDiagramCanvasBox(emptyDiagramCanvas(), width, height),
  };
}

export function defaultInkObject(width: number, height: number): CanvasInkObject {
  return {
    kind: 'ink',
    id: newBlockId(),
    x: 0,
    y: 0,
    width,
    height,
    strokes: [],
  };
}