import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import { pageZoomFactor, pixelsPerInch, zoomedInches } from '../image/layout.js';
import { applyStructuredBlockLayoutStyles } from '../structured/block-layout-payload.js';
import { attachStructuredFrameResize } from '../structured/frame-resize-handles.js';
import { updateSignatureSizeCommand } from './commands.js';
import { SIGNATURE_WIDTH_MAX_IN, SIGNATURE_WIDTH_MIN_IN } from '../../../shared/schema/limits.js';
import '../structured/structured-frame.css';
import type { EditorView, NodeView } from 'prosemirror-view';
import { bubbleInteractionTarget } from '../bubble/block-focus.js';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { activeImageStore, assetFromRawBytes } from '../image/assets.js';
import { replaceSignatureImage } from './commands.js';
import { SignatureComposer } from './composer.js';
import { DEFAULT_SIGNATURE_WIDTH, parseSignaturePayload } from './document.js';
import { SignatureBubble } from './signature-bubble.js';
import { dockBubbleRoot, globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { syncGlobalBlockToolbar } from '../../editor/global-block-toolbar-plugin.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import { blockGapCaretAfterBlock } from '../../editor/block-gap-caret.js';
import { blockStartPos } from '../table/position.js';
import { syncBlockFocusRing } from '../bubble/block-focus.js';
import { colorPickerOpen } from '../bubble/color-swatch-menu.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import '../bubble/bubble.css';

const MIME = 'image/png';

export class SignatureBlockView implements NodeView {
  dom: HTMLElement;

  private wrap: HTMLElement;

  private figure: HTMLElement;

  private img: HTMLImageElement;

  private line: HTMLElement;

  private labels: HTMLElement;

  private node: ProseNode;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private readonly composer: SignatureComposer;

  private readonly bubble: SignatureBubble;

  private objectUrl: string | null = null;

  private detachFrameResize: (() => void) | null = null;

  private liveWidthIn = DEFAULT_SIGNATURE_WIDTH;

  private liveHeightIn: number | null = null;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'signature-block block-bubble-host';
    this.dom.dataset.blockType = 'signature';
    this.bubble = new SignatureBubble(view);
    this.composer = new SignatureComposer(view.dom.ownerDocument, (bytes) => {
      void this.commitBytes(bytes);
    });
    this.wrap = document.createElement('div');
    this.wrap.className = 'signature-block-wrap structured-content-frame';
    this.figure = document.createElement('figure');
    this.figure.className = 'signature-block-figure';
    this.img = document.createElement('img');
    this.img.className = 'signature-block-img';
    this.img.draggable = false;
    this.figure.append(this.img);
    this.line = document.createElement('div');
    this.line.className = 'signature-block-line';
    this.line.setAttribute('aria-hidden', 'true');
    this.labels = document.createElement('div');
    this.labels.className = 'signature-block-labels';
    this.wrap.append(this.composer.root, this.figure, this.line, this.labels);
    this.dom.append(this.bubble.toolbar.root, this.wrap);
    const pxPerIn = () => pixelsPerInch() * pageZoomFactor(this.dom);
    const signatureHeightIn = (block: ReturnType<typeof parseSignaturePayload>): number => {
      if (block === null) {
        return DEFAULT_SIGNATURE_WIDTH * 0.35;
      }
      if (block.height !== undefined && block.height > 0) {
        return block.height;
      }
      const asset = activeImageStore().get(block.sha256);
      if (asset !== undefined && asset.pixelWidth > 0) {
        return block.width * (asset.pixelHeight / asset.pixelWidth);
      }
      return block.width * 0.35;
    };
    this.detachFrameResize = attachStructuredFrameResize({
      host: this.wrap,
      minWidth: SIGNATURE_WIDTH_MIN_IN * pxPerIn(),
      maxWidth: SIGNATURE_WIDTH_MAX_IN * pxPerIn(),
      minHeight: 0.25 * pxPerIn(),
      maxHeight: SIGNATURE_WIDTH_MAX_IN * pxPerIn(),
      readSize: () => {
        const block = parseSignaturePayload(this.node.attrs as Record<string, unknown>);
        const heightIn = this.liveHeightIn ?? signatureHeightIn(block);
        return {
          width: (block?.width ?? DEFAULT_SIGNATURE_WIDTH) * pxPerIn(),
          height: heightIn * pxPerIn(),
        };
      },
      onPreview: (size) => {
        const px = pxPerIn();
        this.liveWidthIn = size.width / px;
        this.liveHeightIn = size.height / px;
        this.wrap.style.width = zoomedInches(this.liveWidthIn);
        this.figure.style.height = zoomedInches(this.liveHeightIn);
      },
      onCommit: (size) => {
        const px = pxPerIn();
        this.liveHeightIn = null;
        updateSignatureSizeCommand(size.width / px, size.height / px)(
          this.view.state,
          this.view.dispatch.bind(this.view),
        );
      },
      cornerLocksAspect: false,
    });
    this.dom.addEventListener(
      'mousedown',
      (event: MouseEvent) => {
        if (event.button !== 0 || !(event.target instanceof HTMLElement)) {
          return;
        }
        if (bubbleInteractionTarget(event.target)) {
          return;
        }
        if (this.composer.root.contains(event.target) && !this.composer.root.hidden) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.selectSignatureBlock();
      },
      true,
    );
    this.dom.addEventListener('dblclick', (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof HTMLElement)) {
        return;
      }
      if (bubbleInteractionTarget(event.target)) {
        return;
      }
      if (this.composer.root.contains(event.target) && !this.composer.root.hidden) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      requestShellCommand('signature-change', this.view.dom.ownerDocument.defaultView);
    });
    void this.render(node);
  }

  private selectSignatureBlock(): void {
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
  }

  private revokeUrl(): void {
    if (this.objectUrl !== null) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  private async render(node: ProseNode): Promise<void> {
    this.node = node;
    const signature = parseSignaturePayload(node.attrs as Record<string, unknown>);
    if (signature === null) {
      return;
    }
    applyStructuredBlockLayoutStyles(this.dom, { align: signature.align });
    this.liveWidthIn = signature.width;
    this.wrap.style.width = zoomedInches(signature.width);
    const asset = activeImageStore().get(signature.sha256);
    const heightIn = signature.height ?? (asset !== undefined && asset.pixelWidth > 0
      ? signature.width * (asset.pixelHeight / asset.pixelWidth)
      : signature.width * 0.35);
    this.figure.style.height = zoomedInches(heightIn);
    this.img.style.objectFit = 'fill';
    const pending = !isStoredSha256(signature.sha256);
    this.dom.classList.toggle('signature-block--pending', pending);
    this.composer.root.hidden = !pending;
    this.line.hidden = !signature.line;
    this.labels.replaceChildren();
    for (const text of signature.labels) {
      const line = document.createElement('div');
      line.className = 'signature-block-label';
      line.textContent = text;
      this.labels.append(line);
    }
    this.labels.hidden = signature.labels.length === 0;
    this.figure.hidden = signature.blank || pending;
    if (signature.blank || pending) {
      this.img.removeAttribute('src');
      this.revokeUrl();
      return;
    }
    if (!asset) {
      this.img.removeAttribute('src');
      this.revokeUrl();
      return;
    }
    this.revokeUrl();
    const copy = new Uint8Array(asset.bytes.byteLength);
    copy.set(asset.bytes);
    this.objectUrl = URL.createObjectURL(new Blob([copy], { type: MIME }));
    this.img.src = this.objectUrl;
    this.img.alt = 'Signature';
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    void this.render(node);
    this.syncSelectionChrome();
    return true;
  }

  private syncSelectionChrome(): void {
    const index = this.blockIndex();
    const gapAfter = index !== null && blockGapCaretAfterBlock(this.view.state, index);
    const pos = index === null ? null : blockStartPos(this.view.state.doc, index);
    const selection = this.view.state.selection;
    const nodeSelected = selection instanceof NodeSelection
      && pos !== null
      && selection.from === pos
      && !gapAfter;
    if (nodeSelected || gapAfter) {
      this.selectNode();
    } else if (this.dom.classList.contains('ProseMirror-selectednode')) {
      this.deselectNode();
    }
  }

  destroy(): void {
    this.detachFrameResize?.();
    this.detachFrameResize = null;
    this.revokeUrl();
    this.bubble.destroy();
  }

  private blockIndex(): number | null {
    const pos = this.getPos();
    if (pos === undefined) {
      return null;
    }
    return this.view.state.doc.resolve(pos).index(0);
  }

  private async commitBytes(bytes: Uint8Array): Promise<void> {
    const asset = await assetFromRawBytes(bytes);
    if (asset === null) {
      this.composer.setError('That file is not a supported image (PNG, JPEG, GIF, or WebP).');
      return;
    }
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    activeImageStore().put(asset);
    const tr = replaceSignatureImage(this.view.state, index, asset);
    if (tr === null) {
      this.composer.setError('The signature could not be added.');
      return;
    }
    this.view.dispatch(tr);
  }

  stopEvent(event: Event): boolean {
    const target = event.target;
    return target instanceof Node && this.composer.root.contains(target);
  }

  ignoreMutation(): boolean {
    return true;
  }

  selectNode(): void {
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    this.dom.classList.add('ProseMirror-selectednode');
    const doc = this.view.dom.ownerDocument;
    this.bubble.toolbar.root.classList.add('bubble--portaled');
    this.bubble.toolbar.setPortaledVisible(true);
    if (globalToolbarEnabled(doc)) {
      dockBubbleRoot(this.bubble.toolbar.root);
      const row = doc.querySelector('[data-global-toolbar-row]');
      if (row instanceof HTMLElement) {
        this.bubble.toolbar.root.style.maxWidth = `${row.clientWidth}px`;
      }
      this.bubble.toolbar.layout();
      syncGlobalBlockToolbar(this.view);
    }
  }

  deselectNode(): void {
    if (colorPickerOpen(this.view.dom.ownerDocument)) {
      return;
    }
    this.bubble.toolbar.setPortaledVisible(false);
    this.dom.classList.remove('ProseMirror-selectednode');
    syncBlockFocusRing(this.dom, { selected: false });
  }
}