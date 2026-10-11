import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import type { Point, Stroke } from '../../../shared/schema/types.js';
import {
  DEFAULT_INK,
  HIGHLIGHTER_COLORS,
  PEN_COLORS,
  PEN_WIDTHS,
  appendPoint,
  effectiveStrokeWidth,
  removeStrokeAtIndex,
  strokeIndexAtPoint,
  type DrawingTool,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import { landCaretAfterExitBlock } from '../../editor/structured-block-caret.js';
import { renderStrokeElement, strokeSvgAttributes } from '../../../shared/drawing/render.js';
import { blockStartPos } from '../table/position.js';
import { parseDrawingPayload } from './document.js';
import { drawingBlockFromAttrs, drawingMenuCommand } from './commands.js';
import { stringifyPayload } from '../structured/payload.js';
import { drawingPayloadFromBlock } from './document.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { cloneToolIcon } from './icons.js';
import './drawing.css';
import '../bubble/bubble.css';
import { dockBubbleRoot, globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { runFormat } from '../bubble/run-format.js';
import { registerSharedTextFormatTools } from '../bubble/shared-text-format-tools.js';
import { syncGlobalBlockToolbar } from '../../editor/global-block-toolbar-plugin.js';
import { syncBlockFocusRing, bubbleInteractionTarget } from '../bubble/block-focus.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import { drawingPassesHoverEvent } from './hover-events.js';

const MIN_DRAWING_HEIGHT = 120;
const MAX_DRAWING_HEIGHT = 8000;

const DRAWING_PAD_STROKE_OPTIONS = { useDocumentColors: true } as const;

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

interface ToolState {
  tool: DrawingTool;
  color: string;
  widthKey: PenWidthKey;
}

type OpenPopover = 'color' | 'width' | null;

function pointerPressure(event: PointerEvent): number | undefined {
  if (event.pointerType === 'mouse') {
    return undefined;
  }
  return event.pressure;
}

function clientToLocal(svg: SVGSVGElement, clientX: number, clientY: number): Point {
  const rect = svg.getBoundingClientRect();
  const viewBox = svg.viewBox.baseVal;
  const width = viewBox.width > 0 ? viewBox.width : rect.width;
  const height = viewBox.height > 0 ? viewBox.height : rect.height;
  const scaleX = width / rect.width;
  const scaleY = height / rect.height;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}

function lineStroke(start: Point, end: Point, color: string, width: number): Stroke {
  return {
    points: [start, end],
    width,
    color,
  };
}

function iconButton(label: string, tooltip: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'bubble-btn';
  button.setAttribute('aria-label', tooltip);
  button.title = tooltip;
  button.dataset.label = label;
  return button;
}

export class DrawingBlockView implements NodeView {
  dom: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  private toolbar: HTMLElement;

  private surface: HTMLElement;

  private svg: SVGSVGElement;

  private liveLayer: SVGGElement;

  private resizeHandle: HTMLElement;

  private colorBtn!: HTMLButtonElement;

  private widthBtn!: HTMLButtonElement;

  private colorPopover!: HTMLElement;

  private widthPopover!: HTMLElement;

  private colorChip!: HTMLElement;

  private widthPreviewSvg!: SVGSVGElement;

  private toolButtons = new Map<DrawingTool, HTMLButtonElement>();

  private openPopover: OpenPopover = null;

  private toolState: ToolState = {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium',
  };

  private activeStroke: Stroke | null = null;

  private lineStart: Point | null = null;

  private pointerId: number | null = null;

  private resizePointerId: number | null = null;

  private resizeStartY = 0;

  private resizeStartHeight = 0;

  private outsidePopoverClose: ((event: PointerEvent) => void) | null = null;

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
    this.resizeHandle = document.createElement('div');
    this.resizeHandle.className = 'drawing-resize-handle';
    this.resizeHandle.setAttribute('role', 'separator');
    this.resizeHandle.setAttribute('aria-orientation', 'horizontal');
    this.resizeHandle.setAttribute('aria-label', 'Resize drawing pad height');
    const cell = document.createElement('th');
    cell.className = 'drawing-pad-cell';
    cell.setAttribute('scope', 'row');
    cell.append(this.surface, this.resizeHandle);
    const row = document.createElement('tr');
    row.append(cell);
    const body = document.createElement('tbody');
    body.append(row);
    const frame = document.createElement('table');
    frame.className = 'drawing-pad-frame';
    frame.setAttribute('role', 'presentation');
    frame.append(body);
    this.dom.append(this.toolbar, frame);
    this.bindSelectNode();
    this.bindSurface();
    this.bindResize();
    this.bindThemeRefresh();
    this.render(node);
  }

  private themeObserver: MutationObserver | null = null;

  private themeMedia: MediaQueryList | null = null;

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
    const resolved = this.getPos() ?? this.view.posAtDOM(this.dom, 0);
    if (resolved < 0) {
      return null;
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private drawingData() {
    return parseDrawingPayload(this.node.attrs);
  }

  private setPopover(next: OpenPopover): void {
    this.openPopover = next;
    this.colorPopover.hidden = next !== 'color';
    this.widthPopover.hidden = next !== 'width';
    this.colorBtn.setAttribute('aria-expanded', next === 'color' ? 'true' : 'false');
    this.widthBtn.setAttribute('aria-expanded', next === 'width' ? 'true' : 'false');
    if (next === null) {
      this.unbindOutsidePopover();
    } else {
      this.bindOutsidePopover();
    }
  }

  private bindOutsidePopover(): void {
    if (this.outsidePopoverClose !== null) {
      return;
    }
    this.outsidePopoverClose = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (this.toolbar.contains(target)) {
        return;
      }
      this.setPopover(null);
    };
    window.setTimeout(() => {
      if (this.outsidePopoverClose !== null) {
        this.view.dom.ownerDocument.addEventListener('pointerdown', this.outsidePopoverClose, true);
      }
    }, 0);
  }

  private unbindOutsidePopover(): void {
    if (this.outsidePopoverClose === null) {
      return;
    }
    this.view.dom.ownerDocument.removeEventListener('pointerdown', this.outsidePopoverClose, true);
    this.outsidePopoverClose = null;
  }

  private buildToolbar(): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'bubble drawing-toolbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Drawing tools');

    registerSharedTextFormatTools(
      {
        register: (tool) => {
          bar.append(tool.node);
        },
        divider: () => {
          bar.append(this.makeDivider());
        },
      },
      document,
      (menuId) => runFormat(this.view, menuId),
      this.view,
    );
    bar.append(this.makeDivider());

    const tools: { id: DrawingTool; tooltip: string }[] = [
      { id: 'pen', tooltip: 'Pen' },
      { id: 'highlighter', tooltip: 'Highlighter' },
      { id: 'line', tooltip: 'Line' },
      { id: 'eraser', tooltip: 'Eraser' },
    ];
    for (const tool of tools) {
      const button = iconButton(tool.id, tool.tooltip);
      button.append(cloneToolIcon(tool.id));
      button.dataset.tool = tool.id;
      button.setAttribute('aria-pressed', tool.id === this.toolState.tool ? 'true' : 'false');
      button.addEventListener('click', () => {
        this.toolState = { ...this.toolState, tool: tool.id };
        this.setPopover(null);
        this.syncToolbar();
      });
      this.toolButtons.set(tool.id, button);
      bar.append(button);
    }

    bar.append(this.makeDivider());

    this.colorBtn = iconButton('color', 'Colour');
    this.colorChip = document.createElement('span');
    this.colorChip.className = 'drawing-color-chip';
    this.colorBtn.append(this.colorChip);
    this.colorBtn.setAttribute('aria-haspopup', 'true');
    this.colorBtn.setAttribute('aria-expanded', 'false');
    this.colorPopover = document.createElement('div');
    this.colorPopover.className = 'drawing-popover';
    this.colorPopover.setAttribute('role', 'listbox');
    this.colorPopover.setAttribute('aria-label', 'Colours');
    this.colorPopover.hidden = true;
    this.colorBtn.append(this.colorPopover);
    this.colorBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setPopover(this.openPopover === 'color' ? null : 'color');
    });
    bar.append(this.colorBtn);

    this.widthBtn = iconButton('width', 'Stroke width');
    this.widthPreviewSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.widthPreviewSvg.setAttribute('viewBox', '0 0 20 12');
    this.widthPreviewSvg.setAttribute('width', '20');
    this.widthPreviewSvg.setAttribute('height', '12');
    this.widthPreviewSvg.classList.add('drawing-width-preview');
    const previewLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    previewLine.setAttribute('x1', '2');
    previewLine.setAttribute('y1', '6');
    previewLine.setAttribute('x2', '18');
    previewLine.setAttribute('y2', '6');
    previewLine.setAttribute('stroke', 'currentColor');
    previewLine.setAttribute('stroke-linecap', 'round');
    this.widthPreviewSvg.append(previewLine);
    this.widthBtn.append(this.widthPreviewSvg);
    this.widthBtn.setAttribute('aria-haspopup', 'true');
    this.widthBtn.setAttribute('aria-expanded', 'false');
    this.widthPopover = document.createElement('div');
    this.widthPopover.className = 'drawing-popover';
    this.widthPopover.setAttribute('role', 'listbox');
    this.widthPopover.setAttribute('aria-label', 'Stroke width');
    this.widthPopover.hidden = true;
    (['thin', 'medium', 'thick'] as const).forEach((key) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'drawing-popover-width';
      option.dataset.width = key;
      const label = key === 'thin' ? 'Thin' : key === 'medium' ? 'Medium' : 'Thick';
      option.setAttribute('aria-label', label);
      const lineSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      lineSvg.setAttribute('viewBox', '0 0 36 12');
      lineSvg.classList.add('drawing-popover-width-line');
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', '4');
      line.setAttribute('y1', '6');
      line.setAttribute('x2', '32');
      line.setAttribute('y2', '6');
      line.setAttribute('stroke', 'currentColor');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-width', String(PEN_WIDTHS[key]));
      lineSvg.append(line);
      option.append(lineSvg, document.createTextNode(label));
      option.addEventListener('click', () => {
        this.toolState = { ...this.toolState, widthKey: key };
        this.setPopover(null);
        this.syncToolbar();
      });
      this.widthPopover.append(option);
    });
    this.widthBtn.append(this.widthPopover);
    this.widthBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setPopover(this.openPopover === 'width' ? null : 'width');
    });
    bar.append(this.widthBtn);

    bar.append(this.makeDivider());

    const undo = iconButton('undo', 'Undo');
    undo.append(cloneToolIcon('undo'));
    undo.addEventListener('click', () => this.runDrawingCommand('drawing-undo'));

    const redo = iconButton('redo', 'Redo');
    redo.append(cloneToolIcon('redo'));
    redo.addEventListener('click', () => this.runDrawingCommand('drawing-redo'));

    const clear = iconButton('clear', 'Clear drawing');
    clear.append(cloneToolIcon('clear'));
    clear.addEventListener('click', () => {
      const drawing = this.drawingData();
      if (drawing !== null && drawing.strokes.length > 0) {
        const ok = this.view.dom.ownerDocument.defaultView?.confirm('Clear all strokes in this drawing pad?') ?? true;
        if (!ok) {
          return;
        }
      }
      this.runDrawingCommand('drawing-clear');
    });

    bar.append(undo, redo, clear);
    this.syncToolbar();
    return bar;
  }

  private makeDivider(): HTMLElement {
    const divider = document.createElement('div');
    divider.className = 'drawing-toolbar-divider';
    divider.setAttribute('aria-hidden', 'true');
    return divider;
  }

  private colorPalette(): readonly string[] {
    return this.toolState.tool === 'highlighter' ? HIGHLIGHTER_COLORS : PEN_COLORS;
  }

  private syncColorPopover(): void {
    this.colorPopover.replaceChildren();
    const palette = this.colorPalette();
    const color = this.toolState.color;
    if (!palette.includes(color) && !COLOR_PATTERN.test(color)) {
      this.toolState = { ...this.toolState, color: palette[0] ?? DEFAULT_INK };
    }
    for (const stored of palette) {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'drawing-popover-swatch';
      swatch.style.backgroundColor = stored;
      swatch.setAttribute('aria-label', stored);
      swatch.setAttribute('role', 'option');
      swatch.setAttribute('aria-pressed', this.toolState.color === stored ? 'true' : 'false');
      swatch.addEventListener('click', () => {
        this.toolState = { ...this.toolState, color: stored };
        this.setPopover(null);
        this.syncToolbar();
      });
      this.colorPopover.append(swatch);
    }
    const customRow = document.createElement('label');
    customRow.className = 'drawing-popover-custom';
    customRow.setAttribute('aria-label', 'Custom colour');
    const customInput = document.createElement('input');
    customInput.type = 'color';
    customInput.className = 'drawing-popover-custom-input';
    customInput.value = COLOR_PATTERN.test(this.toolState.color) ? this.toolState.color : (palette[0] ?? DEFAULT_INK);
    customInput.addEventListener('input', () => {
      this.toolState = { ...this.toolState, color: customInput.value.toLowerCase() };
      this.syncToolbar();
    });
    customRow.append(customInput, document.createTextNode('Custom'));
    this.colorPopover.append(customRow);
    this.colorChip.style.backgroundColor = this.toolState.color;
  }

  private syncToolbar(): void {
    for (const [tool, button] of this.toolButtons) {
      button.setAttribute('aria-pressed', tool === this.toolState.tool ? 'true' : 'false');
    }
    this.surface.dataset.tool = this.toolState.tool;
    this.syncColorPopover();
    const previewLine = this.widthPreviewSvg.querySelector('line');
    if (previewLine !== null) {
      previewLine.setAttribute('stroke-width', String(PEN_WIDTHS[this.toolState.widthKey]));
    }
    this.widthPopover.querySelectorAll<HTMLButtonElement>('.drawing-popover-width').forEach((button) => {
      button.setAttribute('aria-pressed', button.dataset.width === this.toolState.widthKey ? 'true' : 'false');
    });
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

  private applyPreviewHeight(height: number): void {
    const drawing = this.drawingData();
    if (drawing === null) {
      return;
    }
    this.svg.setAttribute('viewBox', `0 0 ${drawing.width} ${height}`);
    this.svg.setAttribute('height', String(height));
    this.surface.style.aspectRatio = `${drawing.width} / ${height}`;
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
    drawing.strokes.forEach((stroke, index) => {
      strokeLayer.append(renderStrokeElement(
        this.view.dom.ownerDocument,
        stroke,
        index,
        DRAWING_PAD_STROKE_OPTIONS,
      ));
    });
    this.svg.insertBefore(strokeLayer, this.liveLayer);
    this.svg.setAttribute('viewBox', `0 0 ${drawing.width} ${drawing.height}`);
    this.svg.setAttribute('width', String(drawing.width));
    this.svg.setAttribute('height', String(drawing.height));
    this.surface.style.aspectRatio = `${drawing.width} / ${drawing.height}`;
  }

  private renderLiveStroke(): void {
    this.liveLayer.replaceChildren();
    if (this.activeStroke !== null && this.activeStroke.points.length > 0) {
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      const attrs = strokeSvgAttributes(this.activeStroke, DRAWING_PAD_STROKE_OPTIONS);
      for (const [key, value] of Object.entries(attrs)) {
        poly.setAttribute(key, value);
      }
      this.liveLayer.append(poly);
    }
  }

  private bindResize(): void {
    this.resizeHandle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      const drawing = this.drawingData();
      if (drawing === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.resizeHandle.setPointerCapture(event.pointerId);
      this.resizePointerId = event.pointerId;
      this.resizeStartY = event.clientY;
      this.resizeStartHeight = drawing.height;
    });
    this.resizeHandle.addEventListener('pointermove', (event) => {
      if (this.resizePointerId !== event.pointerId) {
        return;
      }
      const drawing = this.drawingData();
      if (drawing === null) {
        return;
      }
      const rect = this.svg.getBoundingClientRect();
      if (rect.height <= 0) {
        return;
      }
      const scale = drawing.height / rect.height;
      const delta = (event.clientY - this.resizeStartY) * scale;
      const height = Math.min(
        MAX_DRAWING_HEIGHT,
        Math.max(MIN_DRAWING_HEIGHT, Math.round(this.resizeStartHeight + delta)),
      );
      this.applyPreviewHeight(height);
    });
    const finishResize = (event: PointerEvent) => {
      if (this.resizePointerId !== event.pointerId) {
        return;
      }
      const drawing = this.drawingData();
      if (drawing === null) {
        return;
      }
      this.resizeHandle.releasePointerCapture(event.pointerId);
      this.resizePointerId = null;
      const rect = this.svg.getBoundingClientRect();
      const scale = rect.height > 0 ? drawing.height / rect.height : 1;
      const delta = (event.clientY - this.resizeStartY) * scale;
      const height = Math.min(
        MAX_DRAWING_HEIGHT,
        Math.max(MIN_DRAWING_HEIGHT, Math.round(this.resizeStartHeight + delta)),
      );
      if (height !== drawing.height) {
        this.commitDrawing({ strokes: drawing.strokes, height });
      } else {
        this.renderStrokes();
      }
    };
    this.resizeHandle.addEventListener('pointerup', finishResize);
    this.resizeHandle.addEventListener('pointercancel', finishResize);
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
    const sel = this.view.state.selection;
    if (sel instanceof NodeSelection && sel.from === pos) {
      this.selectNode();
      return;
    }
    const tr = this.view.state.tr
      .setSelection(NodeSelection.create(this.view.state.doc, pos))
      .setMeta('pointer', true);
    this.view.dispatch(tr);
    this.selectNode();
    this.surface.focus({ preventScroll: true });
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
      if (target === this.resizeHandle || this.resizeHandle.contains(target)) {
        return;
      }
      this.selectDrawingBlock();
    });
  }

  private bindSurface(): void {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return;
      }
      this.selectDrawingBlock();
      const drawing = this.drawingData();
      if (drawing === null) {
        return;
      }
      if (this.openPopover !== null) {
        this.setPopover(null);
      }
      event.preventDefault();
      this.surface.setPointerCapture(event.pointerId);
      this.pointerId = event.pointerId;
      const local = clientToLocal(this.svg, event.clientX, event.clientY);

      if (this.toolState.tool === 'eraser') {
        const index = strokeIndexAtPoint(drawing.strokes, local.x, local.y);
        if (index >= 0) {
          this.commitDrawing({ strokes: removeStrokeAtIndex(drawing.strokes, index) });
        }
        return;
      }

      if (this.toolState.tool === 'line') {
        this.lineStart = local;
        this.activeStroke = lineStroke(local, local, this.toolState.color, PEN_WIDTHS[this.toolState.widthKey]);
        this.renderLiveStroke();
        return;
      }

      const width = effectiveStrokeWidth(
        {
          points: [local],
          width: PEN_WIDTHS[this.toolState.widthKey],
          color: this.toolState.color,
        },
        pointerPressure(event),
      );
      this.activeStroke = {
        points: [local],
        width,
        color: this.toolState.color,
      };
      this.renderLiveStroke();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (this.pointerId !== event.pointerId) {
        return;
      }
      const drawing = this.drawingData();
      if (drawing === null || this.activeStroke === null) {
        return;
      }
      const local = clientToLocal(this.svg, event.clientX, event.clientY);
      if (this.toolState.tool === 'line' && this.lineStart !== null) {
        this.activeStroke = lineStroke(
          this.lineStart,
          local,
          this.toolState.color,
          PEN_WIDTHS[this.toolState.widthKey],
        );
        this.renderLiveStroke();
        return;
      }
      const width = effectiveStrokeWidth(this.activeStroke, pointerPressure(event));
      this.activeStroke = {
        ...this.activeStroke,
        width,
        points: appendPoint(this.activeStroke.points, local, drawing.width, drawing.height),
      };
      this.renderLiveStroke();
    };

    const finishStroke = (event: PointerEvent) => {
      if (this.pointerId !== event.pointerId) {
        return;
      }
      const drawing = this.drawingData();
      if (drawing === null) {
        return;
      }
      this.surface.releasePointerCapture(event.pointerId);
      this.pointerId = null;
      if (this.activeStroke === null) {
        return;
      }
      const stroke = this.activeStroke;
      this.activeStroke = null;
      this.lineStart = null;
      this.liveLayer.replaceChildren();
      if (stroke.points.length >= 2) {
        this.commitDrawing({ strokes: [...drawing.strokes, stroke] });
      }
    };

    this.surface.addEventListener('pointerdown', onPointerDown);
    this.surface.addEventListener('pointermove', onPointerMove);
    this.surface.addEventListener('pointerup', finishStroke);
    this.surface.addEventListener('pointercancel', finishStroke);

    this.surface.addEventListener('keydown', (event) => {
      if (event.key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
        event.preventDefault();
        this.runDrawingCommand('drawing-undo');
      }
      if (event.key === 'z' && (event.ctrlKey || event.metaKey) && event.shiftKey) {
        event.preventDefault();
        this.runDrawingCommand('drawing-redo');
      }
    });

    this.surface.addEventListener('blur', () => {
      const active = this.view.dom.ownerDocument.activeElement;
      if (active instanceof Node && this.dom.contains(active)) {
        return;
      }
      const index = this.blockIndex();
      if (index === null) {
        return;
      }
      queueMicrotask(() => landCaretAfterExitBlock(this.view, index));
    });
  }

  private render(node: ProseNode): void {
    this.node = node;
    const drawing = drawingBlockFromAttrs(node.attrs);
    if (drawing === null) {
      return;
    }
    this.dom.dataset.blockId = drawing.id;
    this.renderStrokes();
    this.syncToolbar();
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'drawing') {
      return false;
    }
    this.render(node);
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }

  stopEvent(event: Event): boolean {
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
      && (target === this.surface || this.surface.contains(target) || target === this.resizeHandle)
    ) {
      return false;
    }
    return this.dom.contains(target);
  }

  selectNode(): void {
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
    requestAnimationFrame(() => {
      this.syncToolbar();
      syncGlobalBlockToolbar(this.view);
    });
  }

  deselectNode(): void {
    this.toolbar.classList.remove('bubble--shown', 'bubble--docked', 'bubble--portaled');
    if (this.toolbar.parentElement !== this.dom) {
      this.dom.insertBefore(this.toolbar, this.dom.firstChild);
    }
    this.toolbar.style.removeProperty('maxWidth');
    syncBlockFocusRing(this.dom, { selected: false });
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  destroy(): void {
    this.unbindOutsidePopover();
    this.themeObserver?.disconnect();
    this.themeMedia?.removeEventListener('change', this.onThemeMedia);
  }
}