import {
  DEFAULT_INK,
  HIGHLIGHTER_COLORS,
  PEN_COLORS,
  PEN_WIDTHS,
  type DrawingTool,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import { BubbleToolbar } from '../bubble/bubble-toolbar.js';
import { cloneToolIcon } from './icons.js';

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export interface DrawingToolbarToolState {
  tool: DrawingTool;
  color: string;
  widthKey: PenWidthKey;
}

export interface DrawingToolbarCallbacks {
  getState: () => DrawingToolbarToolState;
  setState: (patch: Partial<DrawingToolbarToolState>) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  ownerDocument: Document;
}

function iconButton(doc: Document, label: string, tooltip: string): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'bubble-btn';
  button.setAttribute('aria-label', tooltip);
  button.title = tooltip;
  button.dataset.label = label;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  return button;
}

export type DrawingToolbarPopover = 'color' | 'width' | null;

export class DrawingToolbar {
  readonly bubble: BubbleToolbar;

  private readonly callbacks: DrawingToolbarCallbacks;

  private readonly toolButtons = new Map<DrawingTool, HTMLButtonElement>();

  private colorBtn: HTMLButtonElement;

  private widthBtn: HTMLButtonElement;

  private colorPopover: HTMLElement;

  private widthPopover: HTMLElement;

  private colorChip: HTMLElement;

  private widthPreviewSvg: SVGSVGElement;

  private openPopover: DrawingToolbarPopover = null;

  private outsidePopoverClose: ((event: PointerEvent) => void) | null = null;

  constructor(callbacks: DrawingToolbarCallbacks) {
    this.callbacks = callbacks;
    this.bubble = new BubbleToolbar({
      ariaLabel: 'Drawing tools',
      ownerDocument: callbacks.ownerDocument,
    });
    this.colorBtn = iconButton(callbacks.ownerDocument, 'color', 'Colour');
    this.widthBtn = iconButton(callbacks.ownerDocument, 'width', 'Stroke width');
    this.colorPopover = callbacks.ownerDocument.createElement('div');
    this.widthPopover = callbacks.ownerDocument.createElement('div');
    this.colorChip = callbacks.ownerDocument.createElement('span');
    this.widthPreviewSvg = callbacks.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.build();
    this.sync();
  }

  get root(): HTMLElement {
    return this.bubble.root;
  }

  bindHost(host: HTMLElement): void {
    this.bubble.bindHost(host);
  }

  layout(): void {
    this.bubble.layout();
  }

  popoverOpen(): DrawingToolbarPopover {
    return this.openPopover;
  }

  closePopover(): void {
    this.setPopover(null);
  }

  sync(): void {
    const state = this.callbacks.getState();
    for (const [tool, button] of this.toolButtons) {
      button.setAttribute('aria-pressed', tool === state.tool ? 'true' : 'false');
    }
    this.syncColorPopover();
    const previewLine = this.widthPreviewSvg.querySelector('line');
    if (previewLine !== null) {
      previewLine.setAttribute('stroke-width', String(PEN_WIDTHS[state.widthKey]));
    }
    this.widthPopover.querySelectorAll<HTMLButtonElement>('.drawing-popover-width').forEach((button) => {
      button.setAttribute('aria-pressed', button.dataset.width === state.widthKey ? 'true' : 'false');
    });
  }

  private colorPalette(): readonly string[] {
    const tool = this.callbacks.getState().tool;
    return tool === 'highlighter' ? HIGHLIGHTER_COLORS : PEN_COLORS;
  }

  private syncColorPopover(): void {
    this.colorPopover.replaceChildren();
    const state = this.callbacks.getState();
    const palette = this.colorPalette();
    let color = state.color;
    if (!palette.includes(color) && !COLOR_PATTERN.test(color)) {
      color = palette[0] ?? DEFAULT_INK;
      this.callbacks.setState({ color });
    }
    for (const stored of palette) {
      const swatch = this.callbacks.ownerDocument.createElement('button');
      swatch.type = 'button';
      swatch.className = 'drawing-popover-swatch';
      swatch.style.backgroundColor = stored;
      swatch.setAttribute('aria-label', stored);
      swatch.setAttribute('role', 'option');
      swatch.setAttribute('aria-pressed', color === stored ? 'true' : 'false');
      swatch.addEventListener('click', () => {
        this.callbacks.setState({ color: stored });
        this.setPopover(null);
        this.sync();
      });
      this.colorPopover.append(swatch);
    }
    const customRow = this.callbacks.ownerDocument.createElement('label');
    customRow.className = 'drawing-popover-custom';
    customRow.setAttribute('aria-label', 'Custom colour');
    const customInput = this.callbacks.ownerDocument.createElement('input');
    customInput.type = 'color';
    customInput.className = 'drawing-popover-custom-input';
    customInput.value = COLOR_PATTERN.test(color) ? color : (palette[0] ?? DEFAULT_INK);
    customInput.addEventListener('input', () => {
      this.callbacks.setState({ color: customInput.value.toLowerCase() });
      this.sync();
    });
    customRow.append(customInput, this.callbacks.ownerDocument.createTextNode('Custom'));
    this.colorPopover.append(customRow);
    this.colorChip.style.backgroundColor = color;
  }

  private setPopover(next: DrawingToolbarPopover): void {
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
      if (this.root.contains(target)) {
        return;
      }
      this.setPopover(null);
    };
    window.setTimeout(() => {
      if (this.outsidePopoverClose !== null) {
        this.callbacks.ownerDocument.addEventListener('pointerdown', this.outsidePopoverClose, true);
      }
    }, 0);
  }

  private unbindOutsidePopover(): void {
    if (this.outsidePopoverClose === null) {
      return;
    }
    this.callbacks.ownerDocument.removeEventListener('pointerdown', this.outsidePopoverClose, true);
    this.outsidePopoverClose = null;
  }

  private build(): void {
    const doc = this.callbacks.ownerDocument;
    const tools: { id: DrawingTool; tooltip: string }[] = [
      { id: 'pen', tooltip: 'Pen' },
      { id: 'highlighter', tooltip: 'Highlighter' },
      { id: 'line', tooltip: 'Line' },
      { id: 'eraser', tooltip: 'Eraser' },
    ];
    for (const tool of tools) {
      const button = iconButton(doc, tool.id, tool.tooltip);
      button.append(cloneToolIcon(tool.id));
      button.dataset.tool = tool.id;
      button.addEventListener('click', () => {
        this.callbacks.setState({ tool: tool.id });
        this.setPopover(null);
        this.sync();
      });
      this.toolButtons.set(tool.id, button);
      this.bubble.register({ id: `tool-${tool.id}`, node: button, pinned: tool.id === 'pen' });
    }

    this.bubble.divider('div-tools');

    this.colorChip.className = 'drawing-color-chip';
    this.colorBtn.append(this.colorChip);
    this.colorPopover.className = 'drawing-popover';
    this.colorPopover.setAttribute('role', 'listbox');
    this.colorPopover.setAttribute('aria-label', 'Colours');
    this.colorPopover.hidden = true;
    this.colorBtn.setAttribute('aria-haspopup', 'true');
    this.colorBtn.append(this.colorPopover);
    this.colorBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setPopover(this.openPopover === 'color' ? null : 'color');
    });
    this.bubble.register({ id: 'color', node: this.colorBtn });

    this.widthPreviewSvg.setAttribute('viewBox', '0 0 20 12');
    this.widthPreviewSvg.setAttribute('width', '20');
    this.widthPreviewSvg.setAttribute('height', '12');
    this.widthPreviewSvg.classList.add('drawing-width-preview');
    const previewLine = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
    previewLine.setAttribute('x1', '2');
    previewLine.setAttribute('y1', '6');
    previewLine.setAttribute('x2', '18');
    previewLine.setAttribute('y2', '6');
    previewLine.setAttribute('stroke', 'currentColor');
    previewLine.setAttribute('stroke-linecap', 'round');
    this.widthPreviewSvg.append(previewLine);
    this.widthBtn.append(this.widthPreviewSvg);
    this.widthPopover.className = 'drawing-popover';
    this.widthPopover.setAttribute('role', 'listbox');
    this.widthPopover.setAttribute('aria-label', 'Stroke width');
    this.widthPopover.hidden = true;
    this.widthBtn.setAttribute('aria-haspopup', 'true');
    (['thin', 'medium', 'thick'] as const).forEach((key) => {
      const option = doc.createElement('button');
      option.type = 'button';
      option.className = 'drawing-popover-width';
      option.dataset.width = key;
      const label = key === 'thin' ? 'Thin' : key === 'medium' ? 'Medium' : 'Thick';
      option.setAttribute('aria-label', label);
      const lineSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      lineSvg.setAttribute('viewBox', '0 0 36 12');
      lineSvg.classList.add('drawing-popover-width-line');
      const line = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', '4');
      line.setAttribute('y1', '6');
      line.setAttribute('x2', '32');
      line.setAttribute('y2', '6');
      line.setAttribute('stroke', 'currentColor');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-width', String(PEN_WIDTHS[key]));
      lineSvg.append(line);
      option.append(lineSvg, doc.createTextNode(label));
      option.addEventListener('click', () => {
        this.callbacks.setState({ widthKey: key });
        this.setPopover(null);
        this.sync();
      });
      this.widthPopover.append(option);
    });
    this.widthBtn.append(this.widthPopover);
    this.widthBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setPopover(this.openPopover === 'width' ? null : 'width');
    });
    this.bubble.register({ id: 'width', node: this.widthBtn });

    this.bubble.divider('div-edit');

    const undo = iconButton(doc, 'undo', 'Undo');
    undo.append(cloneToolIcon('undo'));
    undo.addEventListener('click', () => this.callbacks.onUndo());

    const redo = iconButton(doc, 'redo', 'Redo');
    redo.append(cloneToolIcon('redo'));
    redo.addEventListener('click', () => this.callbacks.onRedo());

    const clear = iconButton(doc, 'clear', 'Clear drawing');
    clear.append(cloneToolIcon('clear'));
    clear.addEventListener('click', () => this.callbacks.onClear());

    this.bubble.register({ id: 'undo', node: undo });
    this.bubble.register({ id: 'redo', node: redo });
    this.bubble.register({ id: 'clear', node: clear });
  }

  destroy(): void {
    this.unbindOutsidePopover();
    this.bubble.destroy();
  }
}