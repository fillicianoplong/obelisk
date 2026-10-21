import type { Node as ProseNode } from 'prosemirror-model';
import { zoomedInches } from '../image/layout.js';
import type { EditorView, NodeView } from 'prosemirror-view';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { activeImageStore, assetFromRawBytes } from '../image/assets.js';
import { replaceSignatureImage } from './commands.js';
import { SignatureComposer } from './composer.js';
import { parseSignaturePayload } from './document.js';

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

  private objectUrl: string | null = null;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'signature-block';
    this.dom.dataset.blockType = 'signature';
    this.composer = new SignatureComposer(view.dom.ownerDocument, (bytes) => {
      void this.commitBytes(bytes);
    });
    this.wrap = document.createElement('div');
    this.wrap.className = 'signature-block-wrap';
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
    this.dom.append(this.wrap);
    void this.render(node);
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
    this.wrap.style.textAlign = signature.align;
    this.wrap.style.width = zoomedInches(signature.width);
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
    const asset = activeImageStore().get(signature.sha256);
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
    return true;
  }

  destroy(): void {
    this.revokeUrl();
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
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }
}