import type { EditorView } from 'prosemirror-view';
import {
  DIAGRAM_SWATCHES,
  normalizeDiagramColor,
  type DiagramColors,
  type ShapeKind,
} from '../../../shared/diagram/shape-model.js';
import type { DiagramConnectorArrow } from '../../../shared/diagram/shape-model.js';
import { BubbleDropdown } from '../bubble/bubble-dropdown.js';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { trackNativeColorPicker } from '../bubble/color-swatch-menu.js';
import { placeMenuInFront, restoreParkedMenu } from '../bubble/place-floating-menu.js';
import { registerSharedBlockLayoutTools } from '../bubble/shared-block-layout-tools.js';
import { registerSharedTextFormatTools } from '../bubble/shared-text-format-tools.js';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
import { caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { editorMenuCommand } from '../../editor/menu-commands.js';
import { formatMenuCommand } from '../../editor/format-commands.js';

const SAMPLE_FLOWCHART = `flowchart TD
  Start([Start]) --> Decide{Ready?}
  Decide -->|Yes| Done([Done])
  Decide -->|No| Start`;

const DIAGRAM_TEMPLATES: Record<string, string> = {
  flowchart: SAMPLE_FLOWCHART,
  sequence: `sequenceDiagram
  Alice->>Bob: Hello
  Bob-->>Alice: Hi`,
  class: `classDiagram
  Animal <|-- Duck
  Animal : +int age
  Animal : +eat()`,
  state: `stateDiagram-v2
  [*] --> Still
  Still --> Moving
  Moving --> Still`,
  er: `erDiagram
  CUSTOMER ||--o{ ORDER : places`,
  pie: `pie title Pets
  "Cats" : 45
  "Dogs" : 55`,
};

export type DiagramViewMode = 'display' | 'edit';

export interface DiagramBubbleCallbacks {
  getMode: () => DiagramViewMode;
  setMode: (mode: DiagramViewMode) => void;
  getZoom: () => number;
  setZoom: (pct: number) => void;
  applyTemplate: (source: string) => void;
}

export type DiagramTool = 'select' | 'connector' | ShapeKind;

export type DiagramColorChannel = 'fill' | 'stroke' | 'textColor';

export interface ShapeDiagramBubbleCallbacks {
  getTool: () => DiagramTool;
  setTool: (tool: DiagramTool) => void;
  getColors: () => DiagramColors;
  setColor: (channel: DiagramColorChannel, color: string) => void;
  getConnectorStyle: () => { strokeWidth: number; arrow: DiagramConnectorArrow };
  setConnectorStyle: (patch: { strokeWidth?: number; arrow?: DiagramConnectorArrow }) => void;
  deleteSelection: () => void;
}

const SHAPE_TOOLS: readonly { id: DiagramTool; label: string; icon?: string }[] = [
  { id: 'select', label: 'Select', icon: 'MousePointer2' },
  { id: 'rectangle', label: 'Rectangle', icon: 'Square' },
  { id: 'rounded-rect', label: 'Rounded rectangle', icon: 'Squircle' },
  { id: 'ellipse', label: 'Ellipse', icon: 'Circle' },
  { id: 'diamond', label: 'Diamond', icon: 'Diamond' },
  { id: 'parallelogram', label: 'Parallelogram' },
  { id: 'cylinder', label: 'Cylinder', icon: 'Cylinder' },
  { id: 'text', label: 'Text', icon: 'Type' },
  { id: 'connector', label: 'Connector', icon: 'ArrowRight' },
];

const COLOR_CHANNELS: readonly { id: DiagramColorChannel; label: string }[] = [
  { id: 'fill', label: 'Fill' },
  { id: 'stroke', label: 'Line' },
  { id: 'textColor', label: 'Text' },
];

function isShapeCallbacks(
  value: DiagramBubbleCallbacks | ShapeDiagramBubbleCallbacks,
): value is ShapeDiagramBubbleCallbacks {
  return 'getTool' in value;
}

export class DiagramBubble {
  readonly toolbar: BubbleToolbar;

  private readonly view: EditorView;

  private readonly doc: Document;

  private readonly mermaidCallbacks: DiagramBubbleCallbacks | null;

  private readonly shapeCallbacks: ShapeDiagramBubbleCallbacks | null;

  private codeBtn: HTMLButtonElement | null = null;

  private previewBtn: HTMLButtonElement | null = null;

  private zoomLabel: HTMLSpanElement | null = null;

  private readonly toolButtons = new Map<DiagramTool, HTMLButtonElement>();

  private readonly colorChips = new Map<DiagramColorChannel, HTMLElement>();

  private readonly colorButtons = new Map<DiagramColorChannel, HTMLButtonElement>();

  private colorPopover: HTMLElement | null = null;

  private colorHost: HTMLElement | null = null;

  private openChannel: DiagramColorChannel | null = null;

  private outsideColor: ((event: PointerEvent) => void) | null = null;

  constructor(view: EditorView, callbacks: DiagramBubbleCallbacks | ShapeDiagramBubbleCallbacks) {
    this.view = view;
    this.doc = view.dom.ownerDocument;
    this.toolbar = new BubbleToolbar({ ariaLabel: 'Diagram', ownerDocument: this.doc });
    if (isShapeCallbacks(callbacks)) {
      this.mermaidCallbacks = null;
      this.shapeCallbacks = callbacks;
      this.buildShapes();
      return;
    }
    this.mermaidCallbacks = callbacks;
    this.shapeCallbacks = null;
    this.build();
  }

  private runFormat(menuId: string): void {
    if (menuId.startsWith('block-turn-into-')) {
      const index = caretBlockIndex(this.view.state);
      const node = index >= 0 && index < this.view.state.doc.childCount
        ? this.view.state.doc.child(index)
        : null;
      const name = node?.type.name ?? '';
      const textish = node !== null && (
        node.isTextblock
        || name === 'bullet_list'
        || name === 'ordered_list'
        || name === 'checklist'
        || name === 'blockquote'
      );
      if (!textish) {
        return;
      }
      editorMenuCommand(menuId)?.(this.view.state, this.view.dispatch.bind(this.view), this.view);
      this.view.focus();
      return;
    }
    const applied = formatMenuCommand(menuId)?.(this.view.state, this.view.dispatch.bind(this.view)) ?? false;
    if (!applied) {
      editorMenuCommand(menuId)?.(this.view.state, this.view.dispatch.bind(this.view), this.view);
    }
  }

  private build(): void {
    const callbacks = this.mermaidCallbacks;
    if (callbacks === null) {
      return;
    }
    registerSharedTextFormatTools(this.toolbar, this.doc, (menuId) => this.runFormat(menuId), this.view);
    registerSharedBlockLayoutTools(this.toolbar, this.doc, this.view, { dividerId: 'div-diagram-layout' });
    this.toolbar.divider('div-diagram', true);

    const seg = this.doc.createElement('div');
    seg.className = 'bubble-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'View');
    this.codeBtn = bubbleButton(this.doc, { label: 'Code', icon: 'Code', title: 'Code' });
    this.codeBtn.append(this.doc.createTextNode('Code'));
    this.codeBtn.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      callbacks.setMode('edit');
    });
    this.previewBtn = bubbleButton(this.doc, { label: 'Preview', icon: 'Eye', title: 'Preview' });
    this.previewBtn.classList.add('is-on');
    this.previewBtn.append(this.doc.createTextNode('Preview'));
    this.previewBtn.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      callbacks.setMode('display');
    });
    seg.append(this.codeBtn, this.previewBtn);
    this.toolbar.register({ id: 'view', node: seg, pinned: true });

    const typeWrap = this.doc.createElement('div');
    typeWrap.className = 'select-wrap';
    const typeSelect = this.doc.createElement('select');
    typeSelect.className = 'bubble-select';
    typeSelect.setAttribute('aria-label', 'Diagram type');
    const types: [string, string][] = [
      ['flowchart', 'Flowchart'],
      ['sequence', 'Sequence'],
      ['class', 'Class'],
      ['state', 'State'],
      ['er', 'Entity relationship'],
      ['pie', 'Pie'],
    ];
    for (const [key, label] of types) {
      const option = this.doc.createElement('option');
      option.value = key;
      option.textContent = label;
      typeSelect.append(option);
    }
    typeSelect.addEventListener('change', () => {
      const template = DIAGRAM_TEMPLATES[typeSelect.value];
      if (template !== undefined) {
        callbacks.applyTemplate(template);
      }
    });
    typeWrap.append(typeSelect);
    this.toolbar.register({ id: 'diagram-type', node: typeWrap });

    const cluster = this.doc.createElement('span');
    cluster.className = 'bubble-cluster';
    cluster.setAttribute('role', 'group');
    cluster.setAttribute('aria-label', 'Zoom');
    const zoomOut = bubbleButton(this.doc, { label: 'Zoom out', icon: 'ZoomOut' });
    zoomOut.addEventListener('click', () => {
      const next = Math.max(50, callbacks.getZoom() - 10);
      callbacks.setZoom(next);
    });
    this.zoomLabel = this.doc.createElement('span');
    this.zoomLabel.className = 'bubble-label';
    this.zoomLabel.textContent = '100%';
    const zoomIn = bubbleButton(this.doc, { label: 'Zoom in', icon: 'ZoomIn' });
    zoomIn.addEventListener('click', () => {
      const next = Math.min(200, callbacks.getZoom() + 10);
      callbacks.setZoom(next);
    });
    cluster.append(zoomOut, this.zoomLabel, zoomIn);
    this.toolbar.register({ id: 'zoom', node: cluster });

    const del = bubbleButton(this.doc, { label: 'Delete diagram', icon: 'Trash2' });
    del.addEventListener('click', () => {
      deleteSelectedBlocksCommand()(this.view.state, this.view.dispatch.bind(this.view));
    });
    this.toolbar.register({ id: 'delete', node: del, overflowFirst: true });
  }

  syncMode(mode: DiagramViewMode): void {
    this.codeBtn?.classList.toggle('is-on', mode === 'edit');
    this.previewBtn?.classList.toggle('is-on', mode === 'display');
  }

  syncZoom(pct: number): void {
    if (this.zoomLabel !== null) {
      this.zoomLabel.textContent = `${pct}%`;
    }
  }

  syncTool(tool: DiagramTool): void {
    for (const [id, button] of this.toolButtons) {
      const on = id === tool;
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  syncColors(colors: DiagramColors): void {
    for (const [channel, chip] of this.colorChips) {
      chip.style.backgroundColor = colors[channel];
    }
    if (this.openChannel !== null) {
      this.paintSwatches(this.openChannel);
    }
  }

  colorPopoverContains(target: Node): boolean {
    return this.colorPopover?.contains(target) === true;
  }

  closeColor(): void {
    this.openChannel = null;
    for (const button of this.colorButtons.values()) {
      button.setAttribute('aria-expanded', 'false');
    }
    if (this.colorPopover !== null && this.colorHost !== null) {
      restoreParkedMenu(this.colorPopover, this.colorHost);
    }
    this.unbindOutsideColor();
  }

  syncPlacement(host: HTMLElement): void {
    const scrollHost = this.view.dom.closest('[data-region="page"]') ?? this.view.dom;
    const hostRect = scrollHost.getBoundingClientRect();
    const blockRect = host.getBoundingClientRect();
    const roomAbove = blockRect.top - hostRect.top;
    const toolbarHeight = this.toolbar.root.offsetHeight || 36;
    this.toolbar.placeAboveOrBelow(roomAbove, toolbarHeight);
    const column = this.view.dom.closest('.page-sheet') ?? this.view.dom;
    this.toolbar.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
    this.toolbar.layout();
  }

  bindHost(host: HTMLElement): void {
    this.toolbar.bindHost(host);
  }

  destroy(): void {
    this.closeColor();
    this.toolbar.destroy();
  }

  private buildShapes(): void {
    const callbacks = this.shapeCallbacks;
    if (callbacks === null) {
      return;
    }
    registerSharedTextFormatTools(this.toolbar, this.doc, (menuId) => this.runFormat(menuId), this.view);
    registerSharedBlockLayoutTools(this.toolbar, this.doc, this.view, { dividerId: 'div-diagram-layout' });
    this.toolbar.divider('div-diagram', true);

    for (const tool of SHAPE_TOOLS) {
      const button = bubbleButton(this.doc, {
        label: tool.label,
        title: tool.label,
        icon: tool.icon,
        pressed: tool.id === 'select',
      });
      if (tool.id === 'parallelogram') {
        button.replaceChildren(parallelogramIcon(this.doc));
      }
      button.dataset.diagramTool = tool.id;
      button.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      button.addEventListener('click', () => {
        callbacks.setTool(tool.id);
        this.syncTool(tool.id);
        this.closeColor();
      });
      this.toolButtons.set(tool.id, button);
      this.toolbar.register({ id: `tool-${tool.id}`, node: button });
    }

    this.colorHost = this.doc.createElement('span');
    this.colorHost.className = 'diagram-color-host';
    this.colorPopover = this.doc.createElement('div');
    this.colorPopover.className = 'diagram-color-popover';
    this.colorPopover.setAttribute('role', 'listbox');
    this.colorPopover.setAttribute('aria-label', 'Diagram colours');
    this.colorPopover.hidden = true;
    this.colorHost.append(this.colorPopover);

  const connectorDropdown = new BubbleDropdown({
      label: 'Connector',
      ownerDocument: this.doc,
      pinned: true,
      items: [
        {
          id: 'connector-width-1',
          label: 'Thin line',
          onChoose: () => callbacks.setConnectorStyle({ strokeWidth: 1 }),
        },
        {
          id: 'connector-width-2',
          label: 'Medium line',
          onChoose: () => callbacks.setConnectorStyle({ strokeWidth: 2 }),
        },
        {
          id: 'connector-width-4',
          label: 'Thick line',
          onChoose: () => callbacks.setConnectorStyle({ strokeWidth: 4 }),
        },
        {
          id: 'connector-arrow-end',
          label: 'Arrow end',
          onChoose: () => callbacks.setConnectorStyle({ arrow: 'end' }),
        },
        {
          id: 'connector-arrow-none',
          label: 'No arrow',
          onChoose: () => callbacks.setConnectorStyle({ arrow: 'none' }),
        },
      ],
    });
    this.toolbar.register({ id: 'connector-style', node: connectorDropdown.root, pinned: true });

    for (const channel of COLOR_CHANNELS) {
      const button = bubbleButton(this.doc, { label: channel.label, title: channel.label });
      button.classList.add('diagram-color-btn');
      button.setAttribute('aria-haspopup', 'listbox');
      button.setAttribute('aria-expanded', 'false');
      const chip = this.doc.createElement('span');
      chip.className = 'diagram-color-chip';
      chip.setAttribute('aria-hidden', 'true');
      button.replaceChildren(chip);
      button.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      button.addEventListener('click', () => {
        this.toggleColor(channel.id, button);
      });
      this.colorButtons.set(channel.id, button);
      this.colorChips.set(channel.id, chip);
      this.toolbar.register({ id: `color-${channel.id}`, node: button });
    }
    this.toolbar.register({ id: 'color-host', node: this.colorHost });
    this.syncColors(callbacks.getColors());

    const del = bubbleButton(this.doc, { label: 'Delete shape', icon: 'Trash2', title: 'Delete shape' });
    del.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    del.addEventListener('click', () => {
      callbacks.deleteSelection();
    });
    this.toolbar.register({ id: 'delete-shape', node: del, overflowFirst: true });
  }

  private toggleColor(channel: DiagramColorChannel, anchor: HTMLButtonElement): void {
    if (this.openChannel === channel) {
      this.closeColor();
      return;
    }
    this.openChannel = channel;
    for (const [id, button] of this.colorButtons) {
      button.setAttribute('aria-expanded', id === channel ? 'true' : 'false');
    }
    this.paintSwatches(channel);
    if (this.colorPopover !== null) {
      placeMenuInFront(this.colorPopover, anchor);
    }
    this.bindOutsideColor(anchor);
  }

  private paintSwatches(channel: DiagramColorChannel): void {
    const popover = this.colorPopover;
    const callbacks = this.shapeCallbacks;
    if (popover === null || callbacks === null) {
      return;
    }
    popover.replaceChildren();
    const current = normalizeDiagramColor(callbacks.getColors()[channel], '#000000');
    for (const stored of DIAGRAM_SWATCHES) {
      const swatch = this.doc.createElement('button');
      swatch.type = 'button';
      swatch.className = 'diagram-color-swatch';
      swatch.style.backgroundColor = stored;
      swatch.setAttribute('aria-label', stored);
      swatch.setAttribute('role', 'option');
      swatch.setAttribute('aria-selected', current === stored ? 'true' : 'false');
      swatch.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        callbacks.setColor(channel, stored);
        this.closeColor();
      });
      popover.append(swatch);
    }
    const customRow = this.doc.createElement('label');
    customRow.className = 'diagram-color-custom';
    customRow.setAttribute('aria-label', 'Custom colour');
    const customInput = this.doc.createElement('input');
    customInput.type = 'color';
    customInput.className = 'diagram-color-custom-input';
    customInput.value = current;
    customInput.addEventListener('mousedown', (event) => event.stopPropagation());
    trackNativeColorPicker(customInput);
    customInput.addEventListener('input', () => {
      callbacks.setColor(channel, customInput.value);
    });
    customRow.append(customInput, this.doc.createTextNode('Custom'));
    popover.append(customRow);
  }

  private bindOutsideColor(anchor: HTMLElement): void {
    this.unbindOutsideColor();
    this.outsideColor = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        this.closeColor();
        return;
      }
      if (this.colorPopover?.contains(target) === true || anchor.contains(target)) {
        return;
      }
      this.closeColor();
    };
    const listener = this.outsideColor;
    this.doc.defaultView?.setTimeout(() => {
      if (this.outsideColor === listener) {
        this.doc.addEventListener('pointerdown', listener, true);
      }
    }, 0);
  }

  private unbindOutsideColor(): void {
    if (this.outsideColor === null) {
      return;
    }
    this.doc.removeEventListener('pointerdown', this.outsideColor, true);
    this.outsideColor = null;
  }
}

function parallelogramIcon(doc: Document): SVGElement {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'bubble-lucide');
  svg.setAttribute('aria-hidden', 'true');
  const polygon = doc.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  polygon.setAttribute('points', '5,3 14,3 11,13 2,13');
  svg.append(polygon);
  return svg;
}