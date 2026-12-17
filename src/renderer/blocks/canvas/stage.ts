import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import {
  canvasItemBounds,
  type CanvasBlockBody,
  type CanvasConnectorObject,
  type CanvasObject,
  type CanvasPoint,
  type CanvasShapeObject,
  type CanvasTextObject,
} from '../../../shared/canvas/model.js';
import { shapeOutline, type DiagramShape, type ShapeKind } from '../../../shared/diagram/shape-model.js';
import { DEFAULT_INK, DEFAULT_PEN_SIZE, isHighlighterStroke } from '../../../shared/drawing/strokes.js';
import { pageThemeIsDark, strokeDisplayColor } from '../../../shared/drawing/colors.js';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { activeImageStore, assetFromRawBytes } from '../image/assets.js';
import { newBlockId } from '../../editor/block-id.js';
import type { CanvasInteractionMode } from './toolbar.js';
import type { DrawingToolbarToolState } from '../drawing/toolbar.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import type { DiagramTool, ShapeDiagramBubbleCallbacks } from '../diagram/diagram-bubble.js';
import { DIAGRAM_FILL, DIAGRAM_STROKE, DIAGRAM_TEXT } from '../../../shared/diagram/shape-model.js';
import { imageBytesFromTransfer, transferHasImage } from '../image/placeholder-ui.js';
import {
  autobindCanvasConnector,
  connectCanvasShapes,
  reconcileCanvasConnectors,
  resolveCanvasConnector,
  setCanvasConnectorLabel,
  shapeAtCanvasPoint,
} from '../../../shared/canvas/connector-geometry.js';
import { addCanvasObject, canvasImageObject, moveCanvasObject } from './placement.js';
import { rememberCanvasSelection } from './selection.js';
import {
  applyObjectBoxStyle,
  attachCanvasObjectBox,
  type CanvasObjectBox,
} from './object-box.js';
import { appendConnectorLabelPill } from '../diagram/connector-label-svg.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MIN_SHAPE = 8;

type CanvasTextTarget = { kind: 'shape' | 'text' | 'connector'; id: string };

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

export class CanvasStage {
  readonly stage: HTMLElement;

  private readonly options: CanvasStageOptions;

  private readonly svg: SVGSVGElement;

  private readonly selectionLayer: HTMLElement;

  private readonly marquee: HTMLElement;

  private readonly textEditor: HTMLTextAreaElement;

  private selectedIds: string[] = [];

  private mode: CanvasInteractionMode = 'select';

  private shapeTool: DiagramTool = 'select';

  private colors = { fill: DIAGRAM_FILL, stroke: DIAGRAM_STROKE, textColor: DIAGRAM_TEXT };

  private connectorStyle: { strokeWidth: number; arrow: CanvasConnectorObject['arrow'] } = {
    strokeWidth: 2,
    arrow: 'end',
  };

  private inkState: DrawingToolbarToolState = {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium',
    width: DEFAULT_PEN_SIZE,
  };

  private textTarget: CanvasTextTarget | null = null;

  private readonly objectDragPreview = new Map<string, CanvasObject>();

  private canvasW = 0;

  private canvasH = 0;

  private readonly blobUrls: string[] = [];

  private readonly themeObserver: MutationObserver;

  private detachSelectionResize: (() => void) | null = null;

  private objectBoxPreview: { id: string; box: CanvasObjectBox } | null = null;

  constructor(options: CanvasStageOptions) {
    this.options = options;
    this.stage = document.createElement('div');
    this.stage.className = 'canvas-objects-stage';
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('class', 'canvas-surface');
    this.svg.setAttribute('preserveAspectRatio', 'none');
    this.selectionLayer = document.createElement('div');
    this.selectionLayer.className = 'canvas-selection-layer';
    this.marquee = document.createElement('div');
    this.marquee.className = 'canvas-marquee';
    this.marquee.hidden = true;
    this.textEditor = document.createElement('textarea');
    this.textEditor.className = 'canvas-inline-text';
    this.textEditor.hidden = true;
    this.textEditor.setAttribute('aria-label', 'Shape text');
    this.textEditor.addEventListener('pointerdown', (event) => event.stopPropagation());
    this.textEditor.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeTextEditor(false);
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        this.closeTextEditor(true);
      }
    });
    this.textEditor.addEventListener('beforeinput', (event) => event.stopPropagation());
    this.textEditor.addEventListener('input', () => {
      if (this.textTarget === null) {
        return;
      }
      if (this.textTarget.kind === 'connector') {
        const body = this.options.readBody();
        if (body !== null) {
          this.paintScene(body);
        }
        return;
      }
      this.repaintShapeLabel(this.textTarget.id);
    });
    this.textEditor.addEventListener('blur', () => this.scheduleTextBlurCommit());
    this.stage.append(this.svg, this.selectionLayer, this.marquee, this.textEditor);
    this.options.frameHost.append(this.stage);
    this.stage.addEventListener('mousedown', (event) => {
      if (event.button === 0) {
        event.stopPropagation();
      }
    }, true);
    this.stage.addEventListener('pointerdown', (event) => this.onPointerDown(event));
    this.stage.addEventListener('dblclick', (event) => this.onDoubleClick(event));
    this.bindImageDrop();
    this.themeObserver = new MutationObserver(() => {
      const body = this.options.readBody();
      if (body !== null) {
        this.paintScene(body);
      }
    });
    this.themeObserver.observe(this.stage.ownerDocument.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
  }

  getSelectedObjectId(): string | null {
    return this.selectedIds[this.selectedIds.length - 1] ?? null;
  }

  getInteractionMode(): CanvasInteractionMode {
    return this.mode;
  }

  isDiagramTextEditing(): boolean {
    return this.textTarget !== null;
  }

  selectObject(id: string | null): void {
    this.selectedIds = id === null ? [] : [id];
    this.paintSelection();
  }

  sync(body: Body, _node: ProseNode): void {
    this.canvasW = body.width;
    this.canvasH = body.height;
    this.stage.style.width = `${body.width}px`;
    this.stage.style.height = `${body.height}px`;
    this.svg.setAttribute('viewBox', `0 0 ${body.width} ${body.height}`);
    this.paintScene(body);
    this.paintSelection();
  }

  deleteSelectedObject(): void {
    this.deleteSelected();
  }

  destroy(): void {
    this.detachSelectionResize?.();
    this.detachSelectionResize = null;
    this.themeObserver.disconnect();
    for (const url of this.blobUrls) {
      URL.revokeObjectURL(url);
    }
    this.stage.remove();
  }

  createToolbarCallbacks(view: EditorView) {
    return {
      getMode: () => this.mode,
      setMode: (mode: CanvasInteractionMode) => {
        this.mode = mode;
      },
      getInkState: () => this.inkState,
      setInkState: (patch: Partial<DrawingToolbarToolState>) => {
        this.inkState = { ...this.inkState, ...patch };
      },
      onClearInk: () => {
        const body = this.options.readBody();
        if (body === null) {
          return;
        }
        this.options.onCommit({
          ...body,
          objects: body.objects.filter((object) => object.kind !== 'stroke'),
        });
      },
      diagram: this.diagramCallbacks(),
      onInsertImage: () => requestShellCommand('insert-image-dialog', view.dom.ownerDocument.defaultView),
      onInsertSignature: () => requestShellCommand('insert-signature', view.dom.ownerDocument.defaultView),
      onBringForward: () => this.reorderSelected(1),
      onSendBackward: () => this.reorderSelected(-1),
      onDeleteObject: () => this.deleteSelected(),
    };
  }

  private diagramCallbacks(): ShapeDiagramBubbleCallbacks {
    return {
      getTool: () => this.shapeTool,
      setTool: (tool) => {
        this.shapeTool = tool;
        this.mode = 'diagram';
      },
      getColors: () => this.colors,
      setColor: (channel, color) => {
        this.colors = { ...this.colors, [channel]: color };
        this.recolorSelection(channel, color);
      },
      getConnectorStyle: () => this.connectorStyle,
      setConnectorStyle: (patch) => {
        this.connectorStyle = { ...this.connectorStyle, ...patch };
      },
      deleteSelection: () => this.deleteSelected(),
      getGrid: () => this.options.readBody()?.grid ?? { size: 8, visible: false, snap: true },
      setGrid: (patch) => {
        const body = this.options.readBody();
        if (body === null) {
          return;
        }
        this.options.onCommit({ ...body, grid: { ...body.grid, ...patch } });
      },
    };
  }

  private recolorSelection(channel: 'fill' | 'stroke' | 'textColor', color: string): void {
    const body = this.options.readBody();
    if (body === null || this.selectedIds.length === 0) {
      return;
    }
    const selected = new Set(this.selectedIds);
    const objects = body.objects.map((object) => {
      if (!selected.has(object.id) || (object.kind !== 'shape' && object.kind !== 'text')) {
        return object;
      }
      if (object.kind === 'text' && channel === 'stroke') {
        return object;
      }
      return { ...object, [channel]: color };
    });
    this.options.onCommit({ ...body, objects });
  }

  private paintScene(body: Body): void {
    for (const url of this.blobUrls) {
      URL.revokeObjectURL(url);
    }
    this.blobUrls.length = 0;
    const doc = this.svg.ownerDocument;
    this.svg.replaceChildren();
    const dark = pageThemeIsDark(doc);
    const paintedObjects = this.objectsForPaint(body);
    for (const object of body.objects) {
      const painted = paintedObjects.find((entry) => entry.id === object.id) ?? object;
      const node = this.paintObject(doc, painted, dark, body, paintedObjects);
      if (node !== null) {
        node.setAttribute('data-object-id', object.id);
        this.svg.append(node);
      }
    }
  }

  private objectsForPaint(body: Body): CanvasObject[] {
    return body.objects.map((object) => {
      const dragged = this.objectDragPreview.get(object.id);
      if (dragged !== undefined) {
        return dragged;
      }
      return this.objectForPaint(object);
    });
  }

  private canvasSurfaceColor(): string {
    const value = this.stage.ownerDocument.defaultView
      ?.getComputedStyle(this.stage)
      .getPropertyValue('--color-surface-page');
    const trimmed = value?.trim();
    return trimmed !== undefined && trimmed.length > 0 ? trimmed : '#ffffff';
  }

  private paintObject(
    doc: Document,
    object: CanvasObject,
    dark: boolean,
    body: Body,
    paintedObjects: CanvasObject[],
  ): SVGElement | null {
    if (object.kind === 'stroke') {
      const path = doc.createElementNS(SVG_NS, 'polyline');
      path.setAttribute('points', object.points.map((point) => `${point.x},${point.y}`).join(' '));
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', strokeDisplayColor(object.color, dark));
      path.setAttribute('stroke-width', String(object.width));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      if (object.highlighter === true || isHighlighterStroke({ color: object.color, highlighter: object.highlighter })) {
        path.setAttribute('opacity', '0.45');
      }
      return path;
    }
    if (object.kind === 'connector') {
      const geometry = resolveCanvasConnector(body, object, paintedObjects);
      const group = doc.createElementNS(SVG_NS, 'g');
      const line = doc.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', String(geometry.x1));
      line.setAttribute('y1', String(geometry.y1));
      line.setAttribute('x2', String(geometry.x2));
      line.setAttribute('y2', String(geometry.y2));
      const shown = strokeDisplayColor(object.stroke, dark);
      line.setAttribute('stroke', shown);
      line.setAttribute('stroke-width', String(object.strokeWidth));
      group.append(line);
      const labelText = this.textTarget?.kind === 'connector' && this.textTarget.id === object.id
        ? this.textEditor.value
        : object.label;
      if (labelText.length > 0) {
        appendConnectorLabelPill(group, geometry.labelX, geometry.labelY, labelText, shown, this.canvasSurfaceColor());
      }
      return group;
    }
    if (object.kind === 'image' || object.kind === 'signature') {
      const image = doc.createElementNS(SVG_NS, 'image');
      image.setAttribute('x', String(object.x));
      image.setAttribute('y', String(object.y));
      image.setAttribute('width', String(object.width));
      image.setAttribute('height', String(object.height));
      const asset = isStoredSha256(object.sha256) ? activeImageStore().get(object.sha256) : undefined;
      if (asset !== undefined) {
        const copy = new Uint8Array(asset.bytes.byteLength);
        copy.set(asset.bytes);
        const mime = asset.type === 'jpeg'
          ? 'image/jpeg'
          : asset.type === 'gif'
            ? 'image/gif'
            : asset.type === 'webp'
              ? 'image/webp'
              : 'image/png';
        const url = URL.createObjectURL(new Blob([copy], { type: mime }));
        this.blobUrls.push(url);
        image.setAttribute('href', url);
      }
      return image;
    }
    return this.paintShape(doc, object, dark);
  }

  private paintShape(doc: Document, object: CanvasShapeObject | CanvasTextObject, dark: boolean): SVGElement {
    const storedStroke = object.kind === 'text' ? object.textColor : object.stroke;
    const asShape: DiagramShape = {
      id: object.id,
      kind: object.kind === 'text' ? 'text' : object.shape,
      x: object.x,
      y: object.y,
      width: object.width,
      height: object.height,
      text: object.text,
      fill: object.fill,
      stroke: strokeDisplayColor(storedStroke, dark),
      textColor: object.textColor,
    };
    const group = doc.createElementNS(SVG_NS, 'g');
    for (const node of shapeNodes(doc, asShape)) {
      group.append(node);
    }
    if (asShape.text.length > 0) {
      const label = doc.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', String(asShape.x + asShape.width / 2));
      label.setAttribute('y', String(asShape.y + asShape.height / 2));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('dominant-baseline', 'middle');
      label.setAttribute('fill', asShape.textColor);
      label.textContent = asShape.text;
      group.append(label);
    }
    return group;
  }

  private paintSelection(): void {
    this.detachSelectionResize?.();
    this.detachSelectionResize = null;
    const body = this.options.readBody();
    this.selectionLayer.replaceChildren();
    if (body === null) {
      return;
    }
    rememberCanvasSelection(body.id, this.selectedIds);
    const selected = new Set(this.selectedIds);
    let resizeTarget: CanvasObject | null = null;
    let resizeFrame: HTMLElement | null = null;
    for (const object of body.objects) {
      if (!selected.has(object.id)) {
        continue;
      }
      const bounds = canvasItemBounds(object);
      const frame = document.createElement('div');
      frame.className = 'canvas-select-frame';
      frame.style.left = `${bounds.x}px`;
      frame.style.top = `${bounds.y}px`;
      frame.style.width = `${Math.max(bounds.width, 1)}px`;
      frame.style.height = `${Math.max(bounds.height, 1)}px`;
      this.selectionLayer.append(frame);
      if (this.selectedIds.length === 1 && this.selectedIds[0] === object.id && this.canResizeObject(object)) {
        frame.classList.add('canvas-select-frame--resizable');
        resizeTarget = object;
        resizeFrame = frame;
      }
    }
    if (resizeTarget !== null && resizeFrame !== null) {
      const id = resizeTarget.id;
      const object = resizeTarget;
      this.detachSelectionResize = attachCanvasObjectBox({
        shell: resizeFrame,
        minWidth: MIN_SHAPE,
        minHeight: MIN_SHAPE,
        maxWidth: this.canvasW,
        maxHeight: this.canvasH,
        readBox: () => {
          const live = this.options.readBody()?.objects.find((entry) => entry.id === id);
          if (live === undefined || !this.canResizeObject(live)) {
            const bounds = canvasItemBounds(object);
            return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
          }
          const bounds = canvasItemBounds(live);
          return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
        },
        onPreview: (box) => {
          applyObjectBoxStyle(resizeFrame!, box);
          this.objectBoxPreview = { id, box };
          const body = this.options.readBody();
          if (body !== null) {
            this.paintScene(body);
          }
        },
        onCommit: (box) => {
          this.objectBoxPreview = null;
          this.commitObjectBox(id, box);
        },
        cornerLocksAspect: object.kind === 'image',
      });
    }
  }

  private canResizeObject(object: CanvasObject): boolean {
    return object.kind === 'shape'
      || object.kind === 'text'
      || object.kind === 'image'
      || object.kind === 'signature';
  }

  private commitObjectBox(id: string, box: CanvasObjectBox): void {
    const body = this.options.readBody();
    if (body === null) {
      return;
    }
    const object = body.objects.find((entry) => entry.id === id);
    if (object === undefined || !this.canResizeObject(object)) {
      return;
    }
    const objects = body.objects.map((entry) => {
      if (entry.id !== id) {
        return entry;
      }
      return {
        ...entry,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
      };
    });
    const next = reconcileCanvasConnectors({ ...body, width: body.width, height: body.height, objects }, objects);
    this.options.onCommit(next);
    const refreshed = this.options.readBody();
    if (refreshed !== null) {
      this.paintScene(refreshed);
      this.paintSelection();
    }
  }

  private bindImageDrop(): void {
    this.stage.addEventListener('dragover', (event) => {
      if (!transferHasImage(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    });
    this.stage.addEventListener('drop', (event) => {
      if (!transferHasImage(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const point = this.pointer(event);
      void this.insertDroppedImage(event.dataTransfer, point);
    });
  }

  private async insertDroppedImage(data: DataTransfer | null, point: CanvasPoint): Promise<void> {
    const bytes = await imageBytesFromTransfer(data);
    if (bytes === null) {
      return;
    }
    const asset = await assetFromRawBytes(bytes);
    const body = this.options.readBody();
    if (asset === null || body === null) {
      return;
    }
    activeImageStore().put(asset);
    this.options.onCommit({
      ...body,
      width: body.width,
      height: body.height,
      objects: [...body.objects, canvasImageObject(body, asset, point)],
    });
  }

  private pointer(event: { clientX: number; clientY: number }): CanvasPoint {
    const rect = this.stage.getBoundingClientRect();
    const x = rect.width > 0 ? ((event.clientX - rect.left) / rect.width) * this.canvasW : 0;
    const y = rect.height > 0 ? ((event.clientY - rect.top) / rect.height) * this.canvasH : 0;
    return { x, y };
  }

  private hitTest(point: CanvasPoint): CanvasObject | null {
    const body = this.options.readBody();
    if (body === null) {
      return null;
    }
    const paintedObjects = this.objectsForPaint(body);
    for (let index = body.objects.length - 1; index >= 0; index -= 1) {
      const object = body.objects[index];
      const painted = object === undefined
        ? undefined
        : paintedObjects.find((entry) => entry.id === object.id) ?? object;
      if (painted !== undefined && this.contains(painted, point, body, paintedObjects)) {
        return painted;
      }
    }
    return null;
  }

  private contains(
    object: CanvasObject,
    point: CanvasPoint,
    body: Body,
    paintedObjects: CanvasObject[],
  ): boolean {
    if (object.kind === 'stroke') {
      const slop = Math.max(6, object.width);
      for (let index = 1; index < object.points.length; index += 1) {
        const start = object.points[index - 1];
        const end = object.points[index];
        if (start !== undefined && end !== undefined && distanceToSegment(point, start, end) <= slop) {
          return true;
        }
      }
      const only = object.points[0];
      return only !== undefined && Math.hypot(point.x - only.x, point.y - only.y) <= slop;
    }
    if (object.kind === 'connector') {
      const geometry = resolveCanvasConnector(body, object, paintedObjects);
      return distanceToSegment(
        point,
        { x: geometry.x1, y: geometry.y1 },
        { x: geometry.x2, y: geometry.y2 },
      ) <= 8;
    }
    return point.x >= object.x && point.x <= object.x + object.width
      && point.y >= object.y && point.y <= object.y + object.height;
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.textEditor.contains(event.target as Node)) {
      return;
    }
    if (event.detail > 1) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const point = this.pointer(event);
    this.options.onActivate?.();
    if (this.mode === 'ink') {
      this.dragStroke(point, event);
      return;
    }
    if (this.mode === 'diagram' && this.shapeTool !== 'select' && this.shapeTool !== 'connector') {
      this.dragShape(point, event, this.shapeTool);
      return;
    }
    if (this.mode === 'diagram' && this.shapeTool === 'connector') {
      this.dragConnector(point, event);
      return;
    }
    const hit = this.hitTest(point);
    if (hit === null) {
      if (!event.shiftKey) {
        this.selectedIds = [];
        this.paintSelection();
      }
      this.dragMarquee(point, event);
      return;
    }
    if (event.shiftKey) {
      this.selectedIds = this.selectedIds.includes(hit.id)
        ? this.selectedIds.filter((id) => id !== hit.id)
        : [...this.selectedIds, hit.id];
      this.paintSelection();
      return;
    }
    this.selectedIds = [hit.id];
    this.paintSelection();
    this.dragMove(hit, point, event);
  }

  private onDoubleClick(event: MouseEvent): void {
    const point = this.pointer(event as PointerEvent);
    const hit = this.hitTest(point);
    if (hit === null) {
      return;
    }
    if (hit.kind === 'shape' || hit.kind === 'text') {
      this.openTextEditor(hit);
      return;
    }
    if (hit.kind === 'connector') {
      this.openConnectorLabelEditor(hit);
      return;
    }
    if (hit.kind === 'signature') {
      event.preventDefault();
      requestShellCommand('signature-change', this.options.view.dom.ownerDocument.defaultView);
    }
  }

  private openTextEditor(object: CanvasShapeObject | CanvasTextObject): void {
    this.textTarget = { kind: object.kind, id: object.id };
    this.textEditor.hidden = false;
    this.textEditor.style.left = `${object.x}px`;
    this.textEditor.style.top = `${object.y}px`;
    this.textEditor.style.width = `${object.width}px`;
    this.textEditor.style.height = `${object.height}px`;
    this.textEditor.value = object.text;
    this.textEditor.focus();
    const end = this.textEditor.value.length;
    this.textEditor.setSelectionRange(end, end);
  }

  private openConnectorLabelEditor(connector: CanvasConnectorObject): void {
    const body = this.options.readBody();
    if (body === null) {
      return;
    }
    const paintedObjects = this.objectsForPaint(body);
    const geometry = resolveCanvasConnector(body, connector, paintedObjects);
    this.textTarget = { kind: 'connector', id: connector.id };
    this.textEditor.hidden = false;
    this.textEditor.style.left = `${Math.max(0, geometry.labelX - 48)}px`;
    this.textEditor.style.top = `${Math.max(0, geometry.labelY - 14)}px`;
    this.textEditor.style.width = '96px';
    this.textEditor.style.height = '28px';
    this.textEditor.value = connector.label;
    this.textEditor.focus();
    const end = this.textEditor.value.length;
    this.textEditor.setSelectionRange(end, end);
    const refreshed = this.options.readBody();
    if (refreshed !== null) {
      this.paintScene(refreshed);
    }
  }

  private scheduleTextBlurCommit(): void {
    const win = this.stage.ownerDocument.defaultView;
    const run = (): void => {
      if (this.textTarget === null) {
        return;
      }
      const active = this.stage.ownerDocument.activeElement;
      if (active === this.textEditor) {
        return;
      }
      this.closeTextEditor(true);
    };
    if (win !== null && typeof win.requestAnimationFrame === 'function') {
      win.requestAnimationFrame(run);
      return;
    }
    setTimeout(run, 0);
  }

  private objectForPaint(object: CanvasObject): CanvasObject {
    const preview = this.objectBoxPreview;
    if (preview !== null && preview.id === object.id) {
      if (object.kind === 'shape' || object.kind === 'text' || object.kind === 'image' || object.kind === 'signature') {
        return { ...object, ...preview.box };
      }
    }
    if (
      (object.kind === 'shape' || object.kind === 'text')
      && this.textTarget?.kind === object.kind
      && this.textTarget.id === object.id
    ) {
      return { ...object, text: this.textEditor.value };
    }
    return object;
  }

  private repaintShapeLabel(id: string): void {
    const body = this.options.readBody();
    if (body === null) {
      return;
    }
    const object = body.objects.find((entry) => entry.id === id);
    if (object === undefined || (object.kind !== 'shape' && object.kind !== 'text')) {
      return;
    }
    const group = this.svg.querySelector(`[data-object-id="${id}"]`);
    if (!(group instanceof SVGElement)) {
      return;
    }
    const label = group.querySelector('text');
    if (label !== null) {
      label.textContent = this.textEditor.value;
    }
  }

  private closeTextEditor(commit: boolean): void {
    const target = this.textTarget;
    if (target === null) {
      return;
    }
    const value = this.textEditor.value;
    this.textTarget = null;
    this.textEditor.hidden = true;
    if (!commit) {
      const body = this.options.readBody();
      if (body !== null) {
        this.paintScene(body);
      }
      return;
    }
    const body = this.options.readBody();
    if (body === null) {
      return;
    }
    if (target.kind === 'connector') {
      this.options.onCommit(setCanvasConnectorLabel(body, target.id, value));
      return;
    }
    const objects = body.objects.map((object) => {
      if (object.id !== target.id || object.kind !== target.kind) {
        return object;
      }
      return { ...object, text: value.slice(0, 500) };
    });
    this.options.onCommit({ ...body, objects });
  }

  private bindPointerDrag(
    event: PointerEvent,
    onMove: (move: PointerEvent) => void,
    onEnd: (end: PointerEvent) => void,
  ): void {
    event.preventDefault();
    event.stopPropagation();
    const target = this.stage;
    const move = (moveEvent: PointerEvent) => onMove(moveEvent);
    const end = (endEvent: PointerEvent) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
      try {
        target.releasePointerCapture(endEvent.pointerId);
      } catch {
        // ignore
      }
      onEnd(endEvent);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }

  private dragStroke(start: CanvasPoint, event: PointerEvent): void {
    const points = [start];
    this.bindPointerDrag(event, (move) => {
      points.push(this.pointer(move));
    }, () => {
      if (points.length < 2) {
        return;
      }
      const body = this.options.readBody();
      if (body === null) {
        return;
      }
      const stroke = {
        kind: 'stroke' as const,
        id: newBlockId(),
        points: points.map((point) => ({ x: round(point.x), y: round(point.y) })),
        width: this.inkState.width ?? DEFAULT_PEN_SIZE,
        color: this.inkState.color,
        ...(this.inkState.tool === 'highlighter' ? { highlighter: true } : {}),
      };
      this.selectedIds = [stroke.id];
      this.options.onCommit(addCanvasObject(body, stroke));
    });
  }

  private dragShape(start: CanvasPoint, event: PointerEvent, tool: ShapeKind): void {
    let end = start;
    const preview = this.svg.ownerDocument.createElementNS(SVG_NS, 'rect');
    preview.setAttribute('class', 'canvas-shape-draft');
    preview.setAttribute('fill', this.colors.fill);
    preview.setAttribute('stroke', this.colors.stroke);
    this.svg.append(preview);
    const place = () => {
      const box = normalizedBox(start, end);
      preview.setAttribute('x', String(box.x));
      preview.setAttribute('y', String(box.y));
      preview.setAttribute('width', String(box.width));
      preview.setAttribute('height', String(box.height));
    };
    this.bindPointerDrag(event, (move) => {
      end = this.pointer(move);
      place();
    }, () => {
      preview.remove();
      const box = normalizedBox(start, end);
      if (box.width < MIN_SHAPE || box.height < MIN_SHAPE) {
        return;
      }
      const body = this.options.readBody();
      if (body === null) {
        return;
      }
      const shape = tool === 'text'
        ? {
          kind: 'text' as const,
          id: newBlockId(),
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          text: '',
          fill: this.colors.fill,
          textColor: this.colors.textColor,
        }
        : {
          kind: 'shape' as const,
          id: newBlockId(),
          shape: tool,
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          text: '',
          fill: this.colors.fill,
          stroke: this.colors.stroke,
          textColor: this.colors.textColor,
        };
      this.selectedIds = [shape.id];
      this.options.onCommit(addCanvasObject(body, shape));
    });
    place();
  }

  private dragConnector(start: CanvasPoint, event: PointerEvent): void {
    const bodyAtStart = this.options.readBody();
    const fromShape = bodyAtStart === null ? null : shapeAtCanvasPoint(bodyAtStart, start);
    let end = start;
    const line = this.svg.ownerDocument.createElementNS(SVG_NS, 'line');
    line.setAttribute('stroke', this.colors.stroke);
    line.setAttribute('stroke-width', String(this.connectorStyle.strokeWidth));
    this.svg.append(line);
    const place = () => {
      line.setAttribute('x1', String(start.x));
      line.setAttribute('y1', String(start.y));
      line.setAttribute('x2', String(end.x));
      line.setAttribute('y2', String(end.y));
    };
    this.bindPointerDrag(event, (move) => {
      end = this.pointer(move);
      place();
    }, () => {
      line.remove();
      if (Math.hypot(end.x - start.x, end.y - start.y) < MIN_SHAPE) {
        return;
      }
      const body = this.options.readBody();
      if (body === null) {
        return;
      }
      const toShape = shapeAtCanvasPoint(body, end);
      if (fromShape !== null && toShape !== null && fromShape.id !== toShape.id) {
        const id = newBlockId();
        const linked = connectCanvasShapes(body, fromShape.id, toShape.id, {
          id,
          stroke: this.colors.stroke,
          strokeWidth: this.connectorStyle.strokeWidth,
          arrow: this.connectorStyle.arrow,
        });
        this.selectedIds = [id];
        this.options.onCommit(linked);
        return;
      }
      const connector: CanvasConnectorObject = {
        kind: 'connector',
        id: newBlockId(),
        x1: round(start.x),
        y1: round(start.y),
        x2: round(end.x),
        y2: round(end.y),
        label: '',
        stroke: this.colors.stroke,
        strokeWidth: this.connectorStyle.strokeWidth,
        arrow: this.connectorStyle.arrow,
      };
      const bound = autobindCanvasConnector(body, connector);
      this.selectedIds = [bound.id];
      this.options.onCommit(addCanvasObject(body, bound));
    });
    place();
  }

  private dragMarquee(start: CanvasPoint, event: PointerEvent): void {
    let end = start;
    const place = () => {
      const box = normalizedBox(start, end);
      this.marquee.hidden = false;
      this.marquee.style.left = `${box.x}px`;
      this.marquee.style.top = `${box.y}px`;
      this.marquee.style.width = `${box.width}px`;
      this.marquee.style.height = `${box.height}px`;
    };
    this.bindPointerDrag(event, (move) => {
      end = this.pointer(move);
      place();
    }, () => {
      this.marquee.hidden = true;
      const box = normalizedBox(start, end);
      if (box.width < 4 && box.height < 4) {
        return;
      }
      const body = this.options.readBody();
      if (body === null) {
        return;
      }
      const hits = body.objects.filter((object) => intersects(canvasItemBounds(object), box)).map((object) => object.id);
      this.selectedIds = event.shiftKey ? [...new Set([...this.selectedIds, ...hits])] : hits;
      this.paintSelection();
    });
  }

  private dragMove(object: CanvasObject, start: CanvasPoint, event: PointerEvent): void {
    const origin = snapshot(object);
    this.bindPointerDrag(event, (move) => {
      const point = this.pointer(move);
      this.previewMove(object.id, origin, point.x - start.x, point.y - start.y);
    }, (up) => {
      const point = this.pointer(up);
      this.commitMove(object.id, origin, point.x - start.x, point.y - start.y);
    });
  }

  private previewMove(id: string, origin: CanvasObject, dx: number, dy: number): void {
    const moved = moveCanvasObject(origin, dx, dy, { width: this.canvasW, height: this.canvasH });
    this.objectDragPreview.set(id, moved);
    const body = this.options.readBody();
    if (body !== null) {
      this.paintScene(body);
    }
    const bounds = canvasItemBounds(moved);
    const frame = this.selectionLayer.querySelector('.canvas-select-frame');
    if (frame instanceof HTMLElement && this.selectedIds.length === 1) {
      frame.style.left = `${bounds.x}px`;
      frame.style.top = `${bounds.y}px`;
      frame.style.width = `${Math.max(bounds.width, 1)}px`;
      frame.style.height = `${Math.max(bounds.height, 1)}px`;
    }
  }

  private commitMove(id: string, origin: CanvasObject, dx: number, dy: number): void {
    const body = this.options.readBody();
    if (body === null) {
      this.objectDragPreview.clear();
      return;
    }
    const moved = moveCanvasObject(origin, dx, dy, body);
    const objects = body.objects.map((object) => (object.id === id ? moved : object));
    this.objectDragPreview.clear();
    const next = reconcileCanvasConnectors({ ...body, width: body.width, height: body.height, objects }, objects);
    this.options.onCommit(next);
    const refreshed = this.options.readBody();
    if (refreshed !== null) {
      this.paintScene(refreshed);
      this.paintSelection();
    }
  }

  private reorderSelected(delta: number): void {
    const body = this.options.readBody();
    const id = this.getSelectedObjectId();
    if (body === null || id === null) {
      return;
    }
    const index = body.objects.findIndex((object) => object.id === id);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= body.objects.length) {
      return;
    }
    const objects = [...body.objects];
    const [item] = objects.splice(index, 1);
    if (item === undefined) {
      return;
    }
    objects.splice(next, 0, item);
    this.options.onCommit({ ...body, objects });
  }

  private deleteSelected(): void {
    const body = this.options.readBody();
    if (body === null || this.selectedIds.length === 0) {
      return;
    }
    const drop = new Set(this.selectedIds);
    this.selectedIds = [];
    this.options.onCommit({
      ...body,
      objects: body.objects.filter((object) => !drop.has(object.id)),
    });
  }
}

function paintSvgShape(node: SVGElement, shape: DiagramShape): void {
  node.setAttribute('fill', shape.fill);
  node.setAttribute('stroke', shape.stroke);
  node.setAttribute('stroke-width', '2');
}

function shapeNodes(doc: Document, shape: DiagramShape): SVGElement[] {
  const outline = shapeOutline(shape);
  switch (outline.kind) {
    case 'ellipse': {
      const node = doc.createElementNS(SVG_NS, 'ellipse');
      node.setAttribute('cx', String(outline.cx));
      node.setAttribute('cy', String(outline.cy));
      node.setAttribute('rx', String(outline.rx));
      node.setAttribute('ry', String(outline.ry));
      paintSvgShape(node, shape);
      return [node];
    }
    case 'polygon': {
      const node = doc.createElementNS(SVG_NS, 'polygon');
      node.setAttribute('points', outline.points.map((point) => `${point.x},${point.y}`).join(' '));
      paintSvgShape(node, shape);
      return [node];
    }
    case 'rect': {
      const node = doc.createElementNS(SVG_NS, 'rect');
      node.setAttribute('x', String(outline.x));
      node.setAttribute('y', String(outline.y));
      node.setAttribute('width', String(outline.width));
      node.setAttribute('height', String(outline.height));
      if (outline.radius > 0) {
        node.setAttribute('rx', String(outline.radius));
      }
      paintSvgShape(node, shape);
      return [node];
    }
    case 'cylinder': {
      const { x, y, width, height, cap } = outline;
      const bodyTop = y + cap;
      const body = doc.createElementNS(SVG_NS, 'rect');
      body.setAttribute('x', String(x));
      body.setAttribute('y', String(bodyTop));
      body.setAttribute('width', String(width));
      body.setAttribute('height', String(Math.max(0, height - cap * 2)));
      const bottom = doc.createElementNS(SVG_NS, 'ellipse');
      bottom.setAttribute('cx', String(x + width / 2));
      bottom.setAttribute('cy', String(y + height - cap));
      bottom.setAttribute('rx', String(width / 2));
      bottom.setAttribute('ry', String(cap));
      const top = doc.createElementNS(SVG_NS, 'ellipse');
      top.setAttribute('cx', String(x + width / 2));
      top.setAttribute('cy', String(bodyTop));
      top.setAttribute('rx', String(width / 2));
      top.setAttribute('ry', String(cap));
      for (const node of [body, bottom, top]) {
        paintSvgShape(node, shape);
      }
      return [body, bottom, top];
    }
    default: {
      const unexpected: never = outline;
      return unexpected;
    }
  }
}

function round(value: number): number {
  return Math.round(value);
}

function normalizedBox(start: CanvasPoint, end: CanvasPoint): { x: number; y: number; width: number; height: number } {
  const x = Math.max(0, Math.round(Math.min(start.x, end.x)));
  const y = Math.max(0, Math.round(Math.min(start.y, end.y)));
  return {
    x,
    y,
    width: Math.max(MIN_SHAPE, Math.round(Math.abs(end.x - start.x))),
    height: Math.max(MIN_SHAPE, Math.round(Math.abs(end.y - start.y))),
  };
}

function intersects(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number },
): boolean {
  return left.x < right.x + right.width
    && left.x + left.width > right.x
    && left.y < right.y + right.height
    && left.y + left.height > right.y;
}

function distanceToSegment(point: CanvasPoint, start: CanvasPoint, end: CanvasPoint): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  if (length === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function snapshot(object: CanvasObject): CanvasObject {
  if (object.kind === 'stroke') {
    return { ...object, points: object.points.map((point) => ({ ...point })) };
  }
  return { ...object };
}

