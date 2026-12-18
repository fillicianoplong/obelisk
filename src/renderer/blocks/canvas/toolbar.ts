import type { EditorView } from 'prosemirror-view';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { registerSharedBlockLayoutTools } from '../bubble/shared-block-layout-tools.js';
import { DrawingToolbar, type DrawingToolbarToolState } from '../drawing/toolbar.js';
import {
  DiagramBubble,
  type DiagramColorChannel,
  type DiagramTool,
  type ShapeDiagramBubbleCallbacks,
} from '../diagram/diagram-bubble.js';
import type { DiagramColors, DiagramConnectorArrow } from '../../../shared/diagram/shape-model.js';
import type { DiagramGridSettings } from '../diagram/document.js';
export type CanvasInteractionMode = 'select' | 'ink' | 'diagram';

export interface CanvasGraphicsToolbarCallbacks {
  getMode: () => CanvasInteractionMode;
  setMode: (mode: CanvasInteractionMode) => void;
  getInkState: () => DrawingToolbarToolState;
  setInkState: (patch: Partial<DrawingToolbarToolState>) => void;
  onClearInk: () => void;
  diagram: ShapeDiagramBubbleCallbacks;
  onInsertImage: () => void;
  onInsertSignature: () => void;
  onBringForward: () => void;
  onSendBackward: () => void;
  onDeleteObject: () => void;
}

export class CanvasGraphicsToolbar {
  readonly root: HTMLElement;

  readonly bubble: BubbleToolbar;

  readonly drawingToolbar: DrawingToolbar;

  readonly diagramBubble: DiagramBubble;

  private readonly callbacks: CanvasGraphicsToolbarCallbacks;

  private selectBtn: HTMLButtonElement | null = null;

  constructor(view: EditorView, callbacks: CanvasGraphicsToolbarCallbacks) {
    this.callbacks = callbacks;
    const doc = view.dom.ownerDocument;
    this.bubble = new BubbleToolbar({ ariaLabel: 'Graphics', ownerDocument: doc });
    this.root = this.bubble.root;
    this.root.classList.add('canvas-graphics-toolbar');

    registerSharedBlockLayoutTools(this.bubble, doc, view, { dividerId: 'div-canvas-layout' });
    this.bubble.divider('div-canvas-tools', true);

    this.selectBtn = bubbleButton(doc, {
      label: 'Select',
      title: 'Select and move objects',
      icon: 'MousePointer2',
      pressed: true,
    });
    this.selectBtn.addEventListener('click', () => {
      this.callbacks.setMode('select');
      this.callbacks.diagram.setTool('select');
      this.syncMode();
    });
    this.bubble.register({ id: 'canvas-select', node: this.selectBtn });

    this.drawingToolbar = new DrawingToolbar({
      hostToolbar: this.bubble,
      ownerDocument: doc,
      getState: () => this.callbacks.getInkState(),
      setState: (patch) => {
        this.callbacks.setInkState(patch);
        this.callbacks.setMode('ink');
        this.syncMode();
        this.drawingToolbar.sync();
      },
      onUndo: () => {},
      onRedo: () => {},
      onClear: () => this.callbacks.onClearInk(),
      onToolActivate: () => {
        this.callbacks.setMode('ink');
        this.syncMode();
      },
    });
    this.bubble.divider('div-canvas-diagram', true);
    this.diagramBubble = new DiagramBubble(view, {
      ...callbacks.diagram,
      hostToolbar: this.bubble,
      setTool: (tool) => {
        this.callbacks.setMode('diagram');
        callbacks.diagram.setTool(tool);
        this.syncMode();
      },
    });
    this.bubble.divider('div-canvas-media', true);

    const imageBtn = bubbleButton(doc, { label: 'Image', title: 'Insert image', icon: 'Image' });
    imageBtn.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    imageBtn.addEventListener('click', () => this.callbacks.onInsertImage());
    this.bubble.register({ id: 'canvas-image', node: imageBtn });

    const sigBtn = bubbleButton(doc, { label: 'Signature', title: 'Signature', icon: 'PenLine' });
    sigBtn.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    sigBtn.addEventListener('click', () => this.callbacks.onInsertSignature());
    this.bubble.register({ id: 'canvas-signature', node: sigBtn });

    const forward = bubbleButton(doc, { label: 'Bring forward', icon: 'ArrowUp', title: 'Bring forward' });
    forward.addEventListener('click', () => this.callbacks.onBringForward());
    const backward = bubbleButton(doc, { label: 'Send backward', icon: 'ArrowDown', title: 'Send backward' });
    backward.addEventListener('click', () => this.callbacks.onSendBackward());
    const del = bubbleButton(doc, { label: 'Delete object', icon: 'Trash2', title: 'Delete object' });
    del.addEventListener('click', () => this.callbacks.onDeleteObject());
    this.bubble.register({ id: 'canvas-forward', node: forward });
    this.bubble.register({ id: 'canvas-backward', node: backward });
    this.bubble.register({ id: 'canvas-delete-object', node: del, overflowFirst: true });

    this.syncMode();
  }

  syncMode(): void {
    const mode = this.callbacks.getMode();
    this.selectBtn?.classList.toggle('is-on', mode === 'select');
    this.selectBtn?.setAttribute('aria-pressed', mode === 'select' ? 'true' : 'false');
    this.drawingToolbar.sync();
    this.diagramBubble.syncTool(this.callbacks.diagram.getTool());
  }

  syncDiagramColors(colors: DiagramColors): void {
    this.diagramBubble.syncColors(colors);
  }

  syncDiagramGrid(grid: DiagramGridSettings): void {
    this.diagramBubble.syncGrid(grid);
  }

  syncConnectorStyle(style: { strokeWidth: number; arrow: DiagramConnectorArrow }): void {
    this.diagramBubble.syncConnectorStyle(style);
  }

  bindLayoutHost(host: HTMLElement): void {
    this.bubble.bindHost(host);
  }

  layout(): void {
    const docked = this.root.classList.contains('bubble--docked');
    const row = docked ? this.root.parentElement : null;
    if (docked && row instanceof HTMLElement) {
      this.root.style.maxWidth = `${row.clientWidth}px`;
    }
    this.bubble.layout();
  }

  destroy(): void {
    this.drawingToolbar.destroy();
    this.diagramBubble.destroy();
    this.bubble.destroy();
  }
}

export type { DiagramTool, DiagramColorChannel };