import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { formatDiagramRenderError } from '../../../shared/diagram/error-message.js';
import {
  DIAGRAM_CANVAS_MAX,
  DIAGRAM_CANVAS_MIN,
  DIAGRAM_CANVAS_WIDTH,
} from '../../../shared/diagram/shape-model.js';
import { screenDiagramRenderTarget } from '../../../shared/diagram/render-target.js';
import { renderDiagramSource } from './render.js';
import { registerDiagramRepaint } from './theme-sync.js';
import { blockStartPos } from '../table/position.js';
import { stringifyPayload } from '../structured/payload.js';
import { diagramFrameHeightPx, diagramFrameWidthPx, parseDiagramPayload } from './document.js';
import { updateDiagramFrameSizeCommand } from './commands.js';
import { ShapeDiagramSession } from './canvas-editor.js';
import { DiagramBubble } from './diagram-bubble.js';
import { applyStructuredBlockLayoutStyles } from '../structured/block-layout-payload.js';
import { attachStructuredFrameResize } from '../structured/frame-resize-handles.js';
import { structuredColumnWidthPx } from '../structured/content-width.js';
import { dockBubbleRoot, globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { syncBlockFocusRing, bubbleInteractionTarget } from '../bubble/block-focus.js';
import { colorPickerOpen } from '../bubble/color-swatch-menu.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import '../bubble/bubble.css';
import '../structured/structured-frame.css';

const SAMPLE_FLOWCHART = `flowchart TD
  Start([Start]) --> Decide{Ready?}
  Decide -->|Yes| Done([Done])
  Decide -->|No| Start`;

function diagramStyleNonce(): string {
  const nonce = (globalThis as { window?: { obeliskStyleNonce?: string } }).window?.obeliskStyleNonce;
  return typeof nonce === 'string' && nonce.length > 0 ? nonce : '';
}

type DiagramMode = 'display' | 'edit';

class MermaidDiagramView implements NodeView {
  dom: HTMLElement;

  private readonly source: HTMLTextAreaElement;

  private readonly preview: HTMLElement;

  private readonly errorBox: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  paintToken = 0;

  private mode: DiagramMode = 'display';

  private hasRenderedPreview = false;

  private hasDiagramError = false;

  private latestPaint: Promise<void> = Promise.resolve();

  private readonly unsubscribeTheme: () => void;

  private readonly bubble: DiagramBubble;

  private readonly contentFrame: HTMLElement;

  private detachFrameResize: (() => void) | null = null;

  private zoomPct = 100;

  private holdSourceEdit = false;

  private readonly onDocPointerDown: (event: Event) => void;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'diagram-block block-bubble-host';
    this.dom.dataset.blockType = 'diagram';
    this.dom.dataset.diagramBlock = 'true';

    this.source = document.createElement('textarea');
    this.source.className = 'diagram-source';
    this.source.setAttribute('aria-label', 'Mermaid source');
    this.source.spellcheck = false;
    this.source.rows = 4;

    this.preview = document.createElement('div');
    this.preview.className = 'diagram-preview';
    this.preview.setAttribute('aria-live', 'polite');
    this.preview.tabIndex = -1;

    this.errorBox = document.createElement('div');
    this.errorBox.className = 'diagram-error';
    this.errorBox.hidden = true;

    this.bubble = new DiagramBubble(view, {
      getMode: () => this.mode,
      setMode: (mode) => {
        if (mode === 'edit') {
          this.holdSourceEdit = true;
          this.setMode('edit');
          this.dockToolbar();
          this.source.focus();
          return;
        }
        this.holdSourceEdit = false;
        this.setMode('display');
        if (this.view.dom.ownerDocument.activeElement === this.source) {
          this.source.blur();
        }
      },
      getZoom: () => this.zoomPct,
      setZoom: (pct) => {
        this.zoomPct = pct;
        this.preview.style.transform = pct === 100 ? '' : `scale(${pct / 100})`;
        this.preview.style.transformOrigin = 'top center';
        this.bubble.syncZoom(pct);
      },
      applyTemplate: (text) => {
        this.source.value = text;
        void this.commitSource();
      },
    });
    this.contentFrame = document.createElement('div');
    this.contentFrame.className = 'structured-content-frame diagram-content-frame';
    this.contentFrame.append(this.preview, this.errorBox);
    this.dom.append(this.bubble.toolbar.root, this.source, this.contentFrame);
    this.bubble.bindHost(this.dom);
    this.detachFrameResize = attachStructuredFrameResize({
      host: this.contentFrame,
      minWidth: DIAGRAM_CANVAS_MIN,
      maxWidth: DIAGRAM_CANVAS_MAX,
      minHeight: DIAGRAM_CANVAS_MIN,
      maxHeight: DIAGRAM_CANVAS_MAX,
      readSize: () => {
        const diagram = parseDiagramPayload(this.node.attrs) ?? { source: '', canvas: null };
        return {
          width: diagramFrameWidthPx(diagram),
          height: diagramFrameHeightPx(diagram),
        };
      },
      onPreview: (size) => {
        this.contentFrame.style.width = `min(${size.width}px, 100%)`;
        this.contentFrame.style.height = `${size.height}px`;
      },
      onCommit: (size) => {
        updateDiagramFrameSizeCommand(size.width, size.height)(
          this.view.state,
          this.view.dispatch.bind(this.view),
        );
      },
      cornerLocksAspect: false,
      columnMaxWidthPx: () => structuredColumnWidthPx(this.dom, DIAGRAM_CANVAS_MAX),
    });
    this.setMode('display');
    this.render(node);
    this.source.addEventListener('input', () => {
      void this.commitSource();
    });
    this.source.addEventListener('focus', () => {
      this.holdSourceEdit = true;
      this.setMode('edit');
      this.dockToolbar();
    });
    this.source.addEventListener('blur', () => {
      const win = this.view.dom.ownerDocument.defaultView;
      if (win !== null && typeof win.requestAnimationFrame === 'function') {
        win.requestAnimationFrame(() => {
          void this.onSourceBlur();
        });
        return;
      }
      setTimeout(() => {
        void this.onSourceBlur();
      }, 0);
    });
    this.onDocPointerDown = (event: Event) => {
      if (!this.holdSourceEdit) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (this.dom.contains(target) || bubbleInteractionTarget(target)) {
        return;
      }
      this.holdSourceEdit = false;
      if (this.view.dom.ownerDocument.activeElement === this.source) {
        this.source.blur();
      }
      this.maybeEnterDisplayMode();
    };
    this.view.dom.ownerDocument.addEventListener('pointerdown', this.onDocPointerDown, true);
    const selectDiagramBlock = (): void => {
      const index = this.blockIndex();
      if (index === null) {
        return;
      }
      let pos = 0;
      for (let i = 0; i < index; i += 1) {
        pos += this.view.state.doc.child(i).nodeSize;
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
    };
    this.preview.addEventListener('click', () => {
      selectDiagramBlock();
    });
    this.dom.addEventListener(
      'mousedown',
      (event) => {
        if (event.button !== 0) {
          return;
        }
        if (!(event.target instanceof Node)) {
          return;
        }
        if (bubbleInteractionTarget(event.target)) {
          return;
        }
        if (event.target === this.source || this.source.contains(event.target)) {
          return;
        }
        selectDiagramBlock();
      },
      true,
    );
    this.preview.addEventListener('dblclick', (event) => {
      if (this.mode === 'display') {
        event.preventDefault();
        this.setMode('edit');
        this.source.focus();
      }
    });
    this.unsubscribeTheme = registerDiagramRepaint(() => {
      this.queuePaint(this.source.value);
    });
  }

  destroy(): void {
    this.view.dom.ownerDocument.removeEventListener('pointerdown', this.onDocPointerDown, true);
    this.detachFrameResize?.();
    this.detachFrameResize = null;
    this.unsubscribeTheme();
    this.bubble.destroy();
  }

  private setMode(mode: DiagramMode): void {
    this.mode = mode;
    this.dom.dataset.mode = mode;
    this.bubble.syncMode(mode);
  }

  private maybeEnterDisplayMode(): void {
    if (this.holdSourceEdit || this.hasDiagramError || document.activeElement === this.source) {
      return;
    }
    const hasPreview = this.preview.querySelector('svg') !== null;
    if (this.hasRenderedPreview || hasPreview) {
      this.setMode('display');
    }
  }

  private async onSourceBlur(): Promise<void> {
    await this.commitSource();
    await this.latestPaint;
    if (this.holdSourceEdit || document.activeElement === this.source) {
      return;
    }
    this.maybeEnterDisplayMode();
  }

  private dockToolbar(): void {
    const doc = this.view.dom.ownerDocument;
    this.bubble.toolbar.setPortaledVisible(true);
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
  }

  private blockIndex(): number | null {
    const resolved = this.getPos() ?? this.view.posAtDOM(this.dom, 0);
    if (resolved < 0) {
      return null;
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private blockId(): string {
    const id = this.node.attrs.blockId;
    return typeof id === 'string' && id.length > 0 ? id : 'diagram';
  }

  private async commitSource(): Promise<void> {
    const blockIndex = this.blockIndex();
    if (blockIndex === null) {
      return;
    }
    const text = this.source.value;
    const pos = blockStartPos(this.view.state.doc, blockIndex);
    const payload = stringifyPayload({ source: text });
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      payload,
    });
    this.view.dispatch(tr);
  }

  private queuePaint(source: string): void {
    const token = this.paintToken + 1;
    this.paintToken = token;
    this.latestPaint = this.paintSource(source, token);
  }

  private paintedSource = '';

  private async paintSource(source: string, token: number): Promise<void> {
    this.errorBox.replaceChildren();
    this.errorBox.hidden = true;
    this.hasDiagramError = false;

    const trimmed = source.trim();
    if (trimmed.length === 0) {
      if (this.paintToken !== token) {
        return;
      }
      this.preview.replaceChildren();
      this.paintedSource = '';
      this.hasRenderedPreview = false;
      return;
    }

    const result = await renderDiagramSource(
      source,
      this.blockId(),
      this.preview,
      diagramStyleNonce(),
      screenDiagramRenderTarget(),
    );
    if (this.paintToken !== token) {
      return;
    }

    if (result.ok) {
      this.paintedSource = source;
      this.hasRenderedPreview = true;
      this.hasDiagramError = false;
      this.maybeEnterDisplayMode();
      return;
    }

    this.preview.replaceChildren();
    this.paintedSource = '';
    this.hasRenderedPreview = false;
    if (result.error !== null) {
      const { headline, detail } = formatDiagramRenderError(result.error);
      const title = document.createElement('p');
      title.className = 'diagram-error-text';
      title.textContent = headline;
      this.errorBox.append(title);
      if (detail !== null) {
        const sub = document.createElement('p');
        sub.className = 'diagram-error-detail';
        sub.textContent = detail;
        this.errorBox.append(sub);
      }
      this.errorBox.hidden = false;
      this.hasDiagramError = true;
      this.setMode('edit');
    }
  }

  private render(node: ProseNode): void {
    this.node = node;
    this.dom.dataset.blockId = this.blockId();
    const diagram = parseDiagramPayload(node.attrs);
    applyStructuredBlockLayoutStyles(this.dom, {
      align: diagram?.align,
      indents: diagram?.indents,
    });
    const frameWidth = diagram !== null ? diagramFrameWidthPx(diagram) : DIAGRAM_CANVAS_WIDTH;
    const frameHeight = diagram !== null ? diagramFrameHeightPx(diagram) : Math.round(DIAGRAM_CANVAS_WIDTH * 0.55);
    this.contentFrame.style.width = `min(${frameWidth}px, 100%)`;
    this.contentFrame.style.height = `${frameHeight}px`;
    const source = diagram?.source ?? '';
    if (this.source.value !== source) {
      this.source.value = source;
    }
    if (source.trim().length === 0 && document.activeElement === this.source) {
      this.source.placeholder = SAMPLE_FLOWCHART;
    } else {
      this.source.placeholder = '';
    }
    if (source !== this.paintedSource) {
      this.queuePaint(source);
    }
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'diagram') {
      return false;
    }
    this.render(node);
    return true;
  }

  stopEvent(event: Event): boolean {
    if (bubbleInteractionTarget(event.target)) {
      return true;
    }
    const target = event.target;
    if (target === this.source || (target instanceof Node && this.source.contains(target))) {
      return true;
    }
    return false;
  }

  selectNode(): void {
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    if (!this.dom.classList.contains('ProseMirror-selectednode')) {
      this.dom.classList.add('ProseMirror-selectednode');
    }
    this.maybeEnterDisplayMode();
    const doc = this.view.dom.ownerDocument;
    if (globalToolbarEnabled(doc)) {
      this.dockToolbar();
      return;
    }
    this.bubble.toolbar.setPortaledVisible(true);
    requestAnimationFrame(() => {
      this.bubble.syncPlacement(this.dom);
      this.bubble.toolbar.layout();
    });
  }

  deselectNode(): void {
    if (colorPickerOpen(this.view.dom.ownerDocument)) {
      return;
    }
    if (this.holdSourceEdit || document.activeElement === this.source) {
      this.dockToolbar();
      return;
    }
    this.bubble.toolbar.setPortaledVisible(false);
    syncBlockFocusRing(this.dom, { selected: false });
    this.dom.classList.remove('ProseMirror-selectednode');
    this.maybeEnterDisplayMode();
  }

  ignoreMutation(): boolean {
    return true;
  }
}

export class DiagramBlockView implements NodeView {
  readonly dom: HTMLElement;

  private readonly inner: MermaidDiagramView | ShapeDiagramSession;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    const payload = parseDiagramPayload(node.attrs);
    if (payload?.canvas != null) {
      const session = new ShapeDiagramSession(node, view, getPos);
      this.inner = session;
      this.dom = session.dom;
      return;
    }
    const mermaid = new MermaidDiagramView(node, view, getPos);
    this.inner = mermaid;
    this.dom = mermaid.dom;
  }

  update(node: ProseNode): boolean {
    const payload = parseDiagramPayload(node.attrs);
    const shape = payload?.canvas != null;
    if (shape !== this.inner instanceof ShapeDiagramSession) {
      return false;
    }
    return this.inner.update(node);
  }

  destroy(): void {
    this.inner.destroy();
  }

  stopEvent(event: Event): boolean {
    return this.inner.stopEvent(event);
  }

  selectNode(): void {
    this.inner.selectNode();
  }

  deselectNode(): void {
    this.inner.deselectNode();
  }

  ignoreMutation(): boolean {
    return true;
  }
}

export { SAMPLE_FLOWCHART };