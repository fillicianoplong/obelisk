import {
  DEFAULT_HIGHLIGHTER_COLOR,
  DEFAULT_HIGHLIGHTER_SIZE,
  DEFAULT_INK,
  DEFAULT_PEN_SIZE,
  HIGHLIGHTER_SIZE_PRESETS,
  HIGHLIGHTER_SIZE_RANGE,
  PEN_SIZE_PRESETS,
  PEN_SIZE_RANGE,
  type DrawingTool,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import { FONT_HIGHLIGHT_COLORS, FONT_TEXT_COLORS } from '../../editor/font-dialog.js';
import { BubbleToolbar } from '../bubble/bubble-toolbar.js';
import { placeMenuInFront, restoreParkedMenu } from '../bubble/place-floating-menu.js';
import { cloneToolIcon } from './icons.js';

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export interface DrawingToolbarToolState {
  tool: DrawingTool;
  color: string;
  widthKey: PenWidthKey;
  /** Stroke width in document units; wins over widthKey. */
  width?: number;
}

export interface DrawingToolbarCallbacks {
  getState: () => DrawingToolbarToolState;
  setState: (patch: Partial<DrawingToolbarToolState>) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  ownerDocument: Document;
  /** Called after the bubble is created and before the ink tools are registered. */
  prepare?: (bubble: BubbleToolbar) => void;
}

type InkTool = 'pen' | 'highlighter';

interface InkSettings {
  color: string;
  width: number;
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

export type DrawingToolbarPopover = InkTool | null;

const INK_LABEL: Record<InkTool, string> = { pen: 'Pen', highlighter: 'Highlighter' };

/**
 * Pen, highlighter, line and eraser. Pen and highlighter are split buttons:
 * the left half picks the tool and the arrow opens its color and size menu.
 */
export class DrawingToolbar {
  readonly bubble: BubbleToolbar;

  private readonly callbacks: DrawingToolbarCallbacks;

  private readonly toolButtons = new Map<DrawingTool, HTMLButtonElement>();

  private readonly arrows = new Map<InkTool, HTMLButtonElement>();

  private readonly chips = new Map<InkTool, HTMLElement>();

  private readonly hosts = new Map<InkTool, HTMLElement>();

  private readonly menus = new Map<InkTool, HTMLElement>();

  private readonly settings: Record<InkTool, InkSettings> = {
    pen: { color: DEFAULT_INK, width: DEFAULT_PEN_SIZE },
    highlighter: { color: DEFAULT_HIGHLIGHTER_COLOR, width: DEFAULT_HIGHLIGHTER_SIZE },
  };

  private openPopover: DrawingToolbarPopover = null;

  private outsidePopoverClose: ((event: PointerEvent) => void) | null = null;

  constructor(callbacks: DrawingToolbarCallbacks) {
    this.callbacks = callbacks;
    this.bubble = new BubbleToolbar({
      ariaLabel: 'Drawing tools',
      ownerDocument: callbacks.ownerDocument,
    });
    callbacks.prepare?.(this.bubble);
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

  destroy(): void {
    this.unbindOutsidePopover();
    for (const menu of this.menus.values()) {
      menu.remove();
    }
    this.bubble.destroy();
  }

  sync(): void {
    const state = this.callbacks.getState();
    for (const [tool, button] of this.toolButtons) {
      button.setAttribute('aria-pressed', tool === state.tool ? 'true' : 'false');
    }
    for (const tool of ['pen', 'highlighter'] as const) {
      this.chips.get(tool)?.style.setProperty('background-color', this.settings[tool].color);
    }
  }

  private applyTool(tool: DrawingTool): void {
    if (tool === 'pen' || tool === 'highlighter') {
      const { color, width } = this.settings[tool];
      this.callbacks.setState({ tool, color, width });
      return;
    }
    this.callbacks.setState({ tool });
  }

  private pushInk(tool: InkTool): void {
    if (this.callbacks.getState().tool === tool) {
      const { color, width } = this.settings[tool];
      this.callbacks.setState({ color, width });
    }
    this.sync();
    this.renderMenu(tool);
  }

  private renderMenu(tool: InkTool): void {
    const doc = this.callbacks.ownerDocument;
    const menu = this.menus.get(tool);
    if (menu === undefined) {
      return;
    }
    menu.replaceChildren();
    const current = this.settings[tool];
    const palette = tool === 'highlighter' ? FONT_HIGHLIGHT_COLORS : FONT_TEXT_COLORS;

    const colorTitle = doc.createElement('div');
    colorTitle.className = 'drawing-popover-title';
    colorTitle.textContent = 'Color';
    menu.append(colorTitle);
    const swatches = doc.createElement('div');
    swatches.className = 'drawing-popover-swatches';
    for (const color of palette) {
      const swatch = doc.createElement('button');
      swatch.type = 'button';
      swatch.className = 'drawing-popover-swatch';
      swatch.style.backgroundColor = color;
      swatch.title = color;
      swatch.setAttribute('aria-label', color);
      swatch.dataset.color = color;
      swatch.setAttribute('aria-pressed', current.color.toLowerCase() === color.toLowerCase() ? 'true' : 'false');
      swatch.addEventListener('mousedown', (event) => event.preventDefault());
      swatch.addEventListener('click', (event) => {
        event.stopPropagation();
        this.settings[tool].color = color;
        this.pushInk(tool);
      });
      swatches.append(swatch);
    }
    menu.append(swatches);

    const customRow = doc.createElement('label');
    customRow.className = 'drawing-popover-custom';
    const customInput = doc.createElement('input');
    customInput.type = 'color';
    customInput.className = 'drawing-popover-custom-input';
    customInput.value = COLOR_PATTERN.test(current.color) ? current.color.toLowerCase() : DEFAULT_INK;
    customInput.addEventListener('input', () => {
      this.settings[tool].color = customInput.value.toLowerCase();
      this.callbacks.getState().tool === tool && this.callbacks.setState({ color: this.settings[tool].color });
      this.sync();
    });
    customRow.append(customInput, doc.createTextNode('Custom'));
    menu.append(customRow);

    const sizeTitle = doc.createElement('div');
    sizeTitle.className = 'drawing-popover-title';
    sizeTitle.textContent = 'Size';
    menu.append(sizeTitle);
    const presets = tool === 'highlighter' ? HIGHLIGHTER_SIZE_PRESETS : PEN_SIZE_PRESETS;
    const sizes = doc.createElement('div');
    sizes.className = 'drawing-popover-sizes';
    for (const size of presets) {
      const option = doc.createElement('button');
      option.type = 'button';
      option.className = 'drawing-popover-size';
      option.dataset.size = String(size);
      option.title = `${size}`;
      option.setAttribute('aria-label', `Size ${size}`);
      option.setAttribute('aria-pressed', current.width === size ? 'true' : 'false');
      const dot = doc.createElement('span');
      dot.className = tool === 'highlighter' ? 'drawing-popover-size-bar' : 'drawing-popover-size-dot';
      const visual = Math.min(size, 22);
      if (tool === 'highlighter') {
        dot.style.height = `${Math.max(3, Math.round(visual / 2))}px`;
        dot.style.width = '24px';
      } else {
        dot.style.height = `${Math.max(2, visual)}px`;
        dot.style.width = `${Math.max(2, visual)}px`;
      }
      option.append(dot);
      option.addEventListener('mousedown', (event) => event.preventDefault());
      option.addEventListener('click', (event) => {
        event.stopPropagation();
        this.settings[tool].width = size;
        this.pushInk(tool);
      });
      sizes.append(option);
    }
    menu.append(sizes);

    const range = tool === 'highlighter' ? HIGHLIGHTER_SIZE_RANGE : PEN_SIZE_RANGE;
    const slider = doc.createElement('input');
    slider.type = 'range';
    slider.className = 'drawing-popover-slider';
    slider.min = String(range.min);
    slider.max = String(range.max);
    slider.step = '0.5';
    slider.value = String(current.width);
    slider.setAttribute('aria-label', `${INK_LABEL[tool]} size`);
    slider.addEventListener('input', () => {
      this.settings[tool].width = Number(slider.value);
      if (this.callbacks.getState().tool === tool) {
        this.callbacks.setState({ width: this.settings[tool].width });
      }
      sizes.querySelectorAll<HTMLButtonElement>('.drawing-popover-size').forEach((button) => {
        button.setAttribute('aria-pressed', Number(button.dataset.size) === this.settings[tool].width ? 'true' : 'false');
      });
    });
    menu.append(slider);
  }

  private setPopover(next: DrawingToolbarPopover): void {
    const previous = this.openPopover;
    this.openPopover = next;
    for (const tool of ['pen', 'highlighter'] as const) {
      const menu = this.menus.get(tool);
      const host = this.hosts.get(tool);
      const arrow = this.arrows.get(tool);
      if (menu === undefined || host === undefined || arrow === undefined) {
        continue;
      }
      const open = next === tool;
      arrow.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        this.renderMenu(tool);
        placeMenuInFront(menu, arrow);
      } else if (previous === tool || !menu.hidden) {
        restoreParkedMenu(menu, host);
      }
    }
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
      for (const menu of this.menus.values()) {
        if (menu.contains(target)) {
          return;
        }
      }
      this.setPopover(null);
    };
    const view = this.callbacks.ownerDocument.defaultView ?? globalThis;
    view.setTimeout(() => {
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

    const buildInk = (tool: InkTool): void => {
      const host = doc.createElement('span');
      host.className = 'drawing-split-host';
      const main = iconButton(doc, tool, INK_LABEL[tool]);
      main.classList.add('drawing-split-main');
      main.append(cloneToolIcon(tool, doc));
      const chip = doc.createElement('span');
      chip.className = 'drawing-split-chip';
      main.append(chip);
      main.dataset.tool = tool;
      main.addEventListener('click', () => {
        this.applyTool(tool);
        this.setPopover(null);
        this.sync();
      });
      const arrow = iconButton(doc, `${tool}-options`, `${INK_LABEL[tool]} color and size`);
      arrow.classList.add('drawing-split-arrow');
      arrow.append(cloneToolIcon('more', doc));
      arrow.setAttribute('aria-haspopup', 'true');
      arrow.setAttribute('aria-expanded', 'false');
      arrow.addEventListener('click', (event) => {
        event.stopPropagation();
        this.setPopover(this.openPopover === tool ? null : tool);
      });
      const menu = doc.createElement('div');
      menu.className = 'drawing-popover';
      menu.setAttribute('aria-label', `${INK_LABEL[tool]} color and size`);
      menu.hidden = true;
      host.append(main, arrow, menu);
      this.toolButtons.set(tool, main);
      this.arrows.set(tool, arrow);
      this.chips.set(tool, chip);
      this.hosts.set(tool, host);
      this.menus.set(tool, menu);
      this.bubble.register({ id: `tool-${tool}`, node: host, pinned: true });
    };

    buildInk('pen');
    buildInk('highlighter');

    for (const tool of [
      { id: 'line' as const, tooltip: 'Line' },
      { id: 'eraser' as const, tooltip: 'Eraser' },
    ]) {
      const button = iconButton(doc, tool.id, tool.tooltip);
      button.append(cloneToolIcon(tool.id, doc));
      button.dataset.tool = tool.id;
      button.addEventListener('click', () => {
        this.applyTool(tool.id);
        this.setPopover(null);
        this.sync();
      });
      this.toolButtons.set(tool.id, button);
      this.bubble.register({ id: `tool-${tool.id}`, node: button });
    }

    this.bubble.divider('drawing-undo-divider');

    const undo = iconButton(doc, 'undo', 'Undo');
    undo.append(cloneToolIcon('undo', doc));
    undo.addEventListener('click', () => this.callbacks.onUndo());
    this.bubble.register({ id: 'undo', node: undo });
    const redo = iconButton(doc, 'redo', 'Redo');
    redo.append(cloneToolIcon('redo', doc));
    redo.addEventListener('click', () => this.callbacks.onRedo());
    this.bubble.register({ id: 'redo', node: redo });
    const clear = iconButton(doc, 'clear', 'Clear drawing');
    clear.append(cloneToolIcon('clear', doc));
    clear.addEventListener('click', () => this.callbacks.onClear());
    this.bubble.register({ id: 'clear', node: clear });
  }
}
