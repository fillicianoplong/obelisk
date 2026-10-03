import type { EditorView } from 'prosemirror-view';
import { BUNDLED_FONT_FAMILIES } from '../../../shared/fonts/manifest.js';
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  FONT_SIZE_PT,
} from '../../editor/format/reference.js';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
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

export class DiagramBubble {
  readonly toolbar: BubbleToolbar;

  private readonly view: EditorView;

  private readonly doc: Document;

  private readonly callbacks: DiagramBubbleCallbacks;

  private codeBtn!: HTMLButtonElement;

  private previewBtn!: HTMLButtonElement;

  private zoomLabel!: HTMLSpanElement;

  constructor(view: EditorView, callbacks: DiagramBubbleCallbacks) {
    this.view = view;
    this.doc = view.dom.ownerDocument;
    this.callbacks = callbacks;
    this.toolbar = new BubbleToolbar({ ariaLabel: 'Diagram', ownerDocument: this.doc });
    this.build();
  }

  private runFormat(menuId: string): void {
    formatMenuCommand(menuId)?.(this.view.state, this.view.dispatch.bind(this.view));
  }

  private build(): void {
    const seg = this.doc.createElement('div');
    seg.className = 'bubble-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'View');
    this.codeBtn = this.doc.createElement('button');
    this.codeBtn.type = 'button';
    this.codeBtn.className = 'bubble-btn';
    this.codeBtn.textContent = 'Code';
    this.codeBtn.addEventListener('click', (event) => {
      event.preventDefault();
      this.callbacks.setMode('edit');
    });
    this.previewBtn = this.doc.createElement('button');
    this.previewBtn.type = 'button';
    this.previewBtn.className = 'bubble-btn is-on';
    this.previewBtn.textContent = 'Preview';
    this.previewBtn.addEventListener('click', () => this.callbacks.setMode('display'));
    seg.append(this.codeBtn, this.previewBtn);
    this.toolbar.register({ id: 'view', node: seg, pinned: true });

    this.toolbar.divider('div-view');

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
        this.callbacks.applyTemplate(template);
      }
    });
    typeWrap.append(typeSelect);
    this.toolbar.register({ id: 'diagram-type', node: typeWrap });

    this.toolbar.divider('div-type');

    const fontWrap = this.doc.createElement('div');
    fontWrap.className = 'select-wrap';
    const fontSelect = this.doc.createElement('select');
    fontSelect.className = 'bubble-select bubble-select--font';
    fontSelect.setAttribute('aria-label', 'Font');
    for (const row of BUNDLED_FONT_FAMILIES) {
      const option = this.doc.createElement('option');
      option.value = row.menuId;
      option.textContent = row.family;
      if (row.family === DEFAULT_FONT_FAMILY) {
        option.selected = true;
      }
      fontSelect.append(option);
    }
    fontSelect.addEventListener('change', () => this.runFormat(fontSelect.value));
    fontWrap.append(fontSelect);
    this.toolbar.register({ id: 'font', node: fontWrap });

    const sizeWrap = this.doc.createElement('div');
    sizeWrap.className = 'select-wrap';
    const sizeSelect = this.doc.createElement('select');
    sizeSelect.className = 'bubble-select bubble-select--size';
    sizeSelect.setAttribute('aria-label', 'Size');
    for (const pt of FONT_SIZE_PT) {
      const option = this.doc.createElement('option');
      option.value = `format-size-${pt}`;
      option.textContent = String(pt);
      if (pt === DEFAULT_FONT_SIZE) {
        option.selected = true;
      }
      sizeSelect.append(option);
    }
    sizeSelect.addEventListener('change', () => this.runFormat(sizeSelect.value));
    sizeWrap.append(sizeSelect);
    this.toolbar.register({ id: 'size', node: sizeWrap });

    const bold = bubbleButton(this.doc, { label: 'Bold', icon: 'Bold' });
    bold.addEventListener('click', () => this.runFormat('format-bold'));
    this.toolbar.register({ id: 'bold', node: bold });

    const cluster = this.doc.createElement('span');
    cluster.className = 'bubble-cluster';
    cluster.setAttribute('role', 'group');
    cluster.setAttribute('aria-label', 'Zoom');
    const zoomOut = bubbleButton(this.doc, { label: 'Zoom out', icon: 'ZoomOut' });
    zoomOut.addEventListener('click', () => {
      const next = Math.max(50, this.callbacks.getZoom() - 10);
      this.callbacks.setZoom(next);
    });
    this.zoomLabel = this.doc.createElement('span');
    this.zoomLabel.className = 'bubble-label';
    this.zoomLabel.textContent = '100%';
    const zoomIn = bubbleButton(this.doc, { label: 'Zoom in', icon: 'ZoomIn' });
    zoomIn.addEventListener('click', () => {
      const next = Math.min(200, this.callbacks.getZoom() + 10);
      this.callbacks.setZoom(next);
    });
    cluster.append(zoomOut, this.zoomLabel, zoomIn);
    this.toolbar.register({ id: 'zoom', node: cluster });

    const del = bubbleButton(this.doc, { label: 'Delete diagram', icon: 'Trash2' });
    del.addEventListener('click', () => {
      deleteSelectedBlocksCommand()(this.view.state, this.view.dispatch.bind(this.view));
    });
    this.toolbar.register({ id: 'delete', node: del });
  }

  syncMode(mode: DiagramViewMode): void {
    this.codeBtn.classList.toggle('is-on', mode === 'edit');
    this.previewBtn.classList.toggle('is-on', mode === 'display');
  }

  syncZoom(pct: number): void {
    this.zoomLabel.textContent = `${pct}%`;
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
    this.toolbar.destroy();
  }
}