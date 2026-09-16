import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import type { ImageBlock } from '../../../shared/schema/types.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import { activeImageStore, type StoredImageAsset } from './assets.js';
import { imageMenuCommand, updateImageAt } from './commands.js';
import { parseImagePayload } from './document.js';
import { clampImageWidthInches, pixelsPerInch } from './layout.js';
import { tableNodeViews } from '../table/view.js';
import './image.css';
import { SignatureBlockView } from '../signature/view.js';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

const CORNERS = ['nw', 'ne', 'se', 'sw'] as const;
type Corner = (typeof CORNERS)[number];

async function stillFrameUrl(bytes: Uint8Array, mime: string): Promise<string | null> {
  if (typeof ImageDecoder === 'undefined') {
    return null;
  }
  try {
    const copy = new Uint8Array(bytes);
    const decoder = new ImageDecoder({ data: copy, type: mime });
    const { image } = await decoder.decode({ frameIndex: 0 });
    const canvas = document.createElement('canvas');
    canvas.width = image.displayWidth;
    canvas.height = image.displayHeight;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return null;
    }
    ctx.drawImage(image, 0, 0);
    return await new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (blob === null) {
          resolve(null);
          return;
        }
        resolve(URL.createObjectURL(blob));
      }, 'image/png');
    });
  } catch {
    return null;
  }
}

function toolbarIconButton(glyph: string, tooltip: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'image-toolbar-icon';
  button.setAttribute('aria-label', tooltip);
  button.title = tooltip;
  button.textContent = glyph;
  return button;
}

function aspectRatio(asset: StoredImageAsset | undefined): number {
  if (asset === undefined || asset.pixelWidth <= 0) {
    return 0.625;
  }
  return asset.pixelHeight / asset.pixelWidth;
}

function orientationTransform(image: ImageBlock): string {
  const parts: string[] = [];
  if (image.rotation) {
    parts.push(`rotate(${image.rotation}deg)`);
  }
  if (image.flipHorizontal) {
    parts.push('scaleX(-1)');
  }
  if (image.flipVertical) {
    parts.push('scaleY(-1)');
  }
  return parts.length > 0 ? parts.join(' ') : '';
}

export class ImageBlockView implements NodeView {
  dom: HTMLElement;

  private frame: HTMLElement;

  private orient: HTMLElement;

  private figure: HTMLElement;

  private img: HTMLImageElement;

  private toolbar: HTMLElement;

  private readonly handles = new Map<Corner, HTMLButtonElement>();

  private node: ProseNode;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private objectUrl: string | null = null;

  private stillUrl: string | null = null;

  private resizeCorner: Corner | null = null;

  private resizeStartX = 0;

  private resizeStartWidthIn = 1;

  private resizeLiveWidthIn = 1;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'image-block';
    this.dom.dataset.blockType = 'image';
    this.frame = document.createElement('div');
    this.frame.className = 'image-block-frame';
    this.orient = document.createElement('div');
    this.orient.className = 'image-block-orient';
    this.figure = document.createElement('figure');
    this.figure.className = 'image-block-figure';
    this.img = document.createElement('img');
    this.img.className = 'image-block-img';
    this.img.draggable = false;
    this.toolbar = this.buildToolbar();
    for (const corner of CORNERS) {
      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = `image-resize-handle image-resize-${corner}`;
      handle.dataset.corner = corner;
      handle.setAttribute('aria-label', 'Resize image');
      handle.title = 'Resize image';
      this.bindResizeHandle(handle, corner);
      this.handles.set(corner, handle);
      this.frame.append(handle);
    }
    this.figure.append(this.img);
    this.orient.append(this.figure);
    this.frame.append(this.orient, this.toolbar);
    this.dom.append(this.frame);
    this.dom.addEventListener('mousedown', this.onSelectMouseDown);
    void this.render(node);
  }

  private onSelectMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    if (
      target.closest('.image-toolbar-icon') !== null
      || target.closest('.image-resize-handle') !== null
    ) {
      return;
    }
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    let pos = 0;
    for (let i = 0; i < index; i += 1) {
      pos += this.view.state.doc.child(i).nodeSize;
    }
    const tr = this.view.state.tr
      .setSelection(NodeSelection.create(this.view.state.doc, pos))
      .setMeta('pointer', true);
    this.view.dispatch(tr);
  };

  private blockIndex(): number | null {
    const pos = this.getPos();
    if (pos === undefined) {
      return null;
    }
    return this.view.state.doc.resolve(pos).index(0);
  }

  private runImageCommand(commandId: string): void {
    const command = imageMenuCommand(commandId);
    if (command !== null) {
      command(this.view.state, this.view.dispatch.bind(this.view), this.view);
    }
  }

  private buildToolbar(): HTMLElement {
    const bar = document.createElement('div');
    bar.className = 'image-toolbar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Image');

    const rotateLeft = toolbarIconButton('↺', 'Rotate left');
    rotateLeft.addEventListener('click', () => this.runImageCommand('image-rotate-left'));

    const rotateRight = toolbarIconButton('↻', 'Rotate right');
    rotateRight.addEventListener('click', () => this.runImageCommand('image-rotate-right'));

    const flipH = toolbarIconButton('⇋', 'Flip horizontal');
    flipH.addEventListener('click', () => this.runImageCommand('image-flip-horizontal'));

    const flipV = toolbarIconButton('⇅', 'Flip vertical');
    flipV.addEventListener('click', () => this.runImageCommand('image-flip-vertical'));

    const divider = document.createElement('span');
    divider.className = 'image-toolbar-divider';
    divider.setAttribute('aria-hidden', 'true');

    const alt = toolbarIconButton('Alt', 'Alt text…');
    alt.addEventListener('click', () => {
      requestShellCommand('image-alt-text', this.view.dom.ownerDocument.defaultView);
    });

    const reset = toolbarIconButton('⟲', 'Reset size');
    reset.addEventListener('click', () => this.runImageCommand('image-reset-size'));

    bar.append(rotateLeft, rotateRight, flipH, flipV, divider, alt, reset);
    return bar;
  }

  private applyLayout(image: ImageBlock, asset: StoredImageAsset | undefined, widthIn?: number): void {
    const contentWidthIn = widthIn ?? image.width;
    const ratio = aspectRatio(asset);
    const contentHeightIn = contentWidthIn * ratio;
    const rotated = image.rotation === 90 || image.rotation === 270;
    const frameWidthIn = rotated ? contentHeightIn : contentWidthIn;
    const frameHeightIn = rotated ? contentWidthIn : contentHeightIn;
    this.frame.style.width = `${frameWidthIn}in`;
    this.frame.style.height = `${frameHeightIn}in`;
    this.orient.style.width = `${contentWidthIn}in`;
    this.orient.style.transform = orientationTransform(image);
    this.figure.style.width = '100%';
    this.img.style.width = '100%';
    this.img.style.height = 'auto';
    this.img.style.transform = '';
  }

  private bindResizeHandle(handle: HTMLButtonElement, corner: Corner): void {
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const image = parseImagePayload(this.node.attrs);
      if (image === null) {
        return;
      }
      this.resizeCorner = corner;
      this.resizeStartX = event.clientX;
      this.resizeStartWidthIn = image.width;
      this.resizeLiveWidthIn = image.width;
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', (event) => {
      if (this.resizeCorner !== corner) {
        return;
      }
      const deltaPx = event.clientX - this.resizeStartX;
      const horizontalFactor = corner === 'nw' || corner === 'sw' ? -1 : 1;
      const deltaIn = (deltaPx * horizontalFactor) / pixelsPerInch();
      const next = clampImageWidthInches(this.resizeStartWidthIn + deltaIn);
      this.resizeLiveWidthIn = next;
      const image = parseImagePayload(this.node.attrs);
      if (image !== null) {
        const asset = activeImageStore().get(image.sha256);
        this.applyLayout(image, asset, next);
        this.syncToolbarPlacement();
      }
    });
    handle.addEventListener('pointerup', (event) => {
      if (this.resizeCorner !== corner) {
        return;
      }
      this.resizeCorner = null;
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // A handle that lost capture before pointerup is ignored.
      }
      this.commitWidth(this.resizeLiveWidthIn);
    });
    handle.addEventListener('pointercancel', () => {
      if (this.resizeCorner !== corner) {
        return;
      }
      this.resizeCorner = null;
      void this.render(this.node);
    });
    handle.addEventListener('keydown', (event) => {
      const image = parseImagePayload(this.node.attrs);
      if (image === null) {
        return;
      }
      let delta: number;
      if (event.key === 'ArrowRight') {
        delta = 0.05;
      } else if (event.key === 'ArrowLeft') {
        delta = -0.05;
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const horizontalFactor = corner === 'nw' || corner === 'sw' ? -1 : 1;
      const next = clampImageWidthInches(image.width + delta * horizontalFactor);
      this.commitWidth(next);
    });
  }

  private toolbarGapPx(): number {
    const value = getComputedStyle(this.dom).getPropertyValue('--space-s').trim();
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 8;
  }

  private syncToolbarPlacement(): void {
    this.toolbar.style.left = '50%';
    this.toolbar.style.transform = 'translateX(-50%)';
    if (!this.dom.classList.contains('ProseMirror-selectednode')) {
      return;
    }
    const frameRect = this.frame.getBoundingClientRect();
    const scrollHost = this.view.dom.closest('[data-region="page"]') ?? this.view.dom;
    const hostRect = scrollHost.getBoundingClientRect();
    const roomAbove = frameRect.top - hostRect.top;
    const toolbarHeight = this.toolbar.offsetHeight || this.toolbar.getBoundingClientRect().height;
    const needed = toolbarHeight + this.toolbarGapPx();
    this.frame.classList.toggle('image-block-frame--toolbar-below', roomAbove < needed);

    const column = this.view.dom.closest('.page-sheet') ?? this.view.dom;
    const columnRect = column.getBoundingClientRect();
    const toolbarRect = this.toolbar.getBoundingClientRect();
    let shift = 0;
    if (toolbarRect.left < columnRect.left) {
      shift = columnRect.left - toolbarRect.left;
    } else if (toolbarRect.right > columnRect.right) {
      shift = columnRect.right - toolbarRect.right;
    }
    if (shift !== 0) {
      this.toolbar.style.transform = `translateX(calc(-50% + ${shift}px))`;
    }
  }

  private commitWidth(widthIn: number): void {
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    const clamped = clampImageWidthInches(widthIn);
    let tr = updateImageAt(this.view.state, index, { width: clamped });
    if (tr === null) {
      return;
    }
    let pos = 0;
    for (let i = 0; i < index; i += 1) {
      pos += tr.doc.child(i).nodeSize;
    }
    tr = markCloseHistoryGroup(tr.setSelection(NodeSelection.create(tr.doc, pos)).setMeta('pointer', true));
    this.view.dispatch(tr);
    requestAnimationFrame(() => {
      this.syncToolbarPlacement();
    });
  }

  private revokeUrls(): void {
    if (this.objectUrl !== null) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
    if (this.stillUrl !== null) {
      URL.revokeObjectURL(this.stillUrl);
      this.stillUrl = null;
    }
  }

  private async render(node: ProseNode): Promise<void> {
    this.node = node;
    const image = parseImagePayload(node.attrs);
    if (image === null) {
      return;
    }
    const asset = activeImageStore().get(image.sha256);
    this.applyLayout(image, asset);
    this.syncToolbarPlacement();
    this.img.alt = image.alt;
    if (asset === undefined) {
      this.img.removeAttribute('src');
      return;
    }
    const mime = MIME[asset.type] ?? 'application/octet-stream';
    this.revokeUrls();
    const copy = new Uint8Array(asset.bytes.byteLength);
    copy.set(asset.bytes);
    this.objectUrl = URL.createObjectURL(new Blob([copy], { type: mime }));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animated = asset.frames > 1 && (asset.type === 'gif' || asset.type === 'webp');
    this.dom.classList.toggle('image-block-animated', animated);
    if (animated && reduced) {
      const still = await stillFrameUrl(asset.bytes, mime);
      this.stillUrl = still;
      this.img.src = still ?? this.objectUrl;
    } else {
      this.img.src = this.objectUrl;
    }
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'image') {
      return false;
    }
    void this.render(node);
    return true;
  }

  destroy(): void {
    this.dom.removeEventListener('mousedown', this.onSelectMouseDown);
    this.revokeUrls();
  }

  ignoreMutation(): boolean {
    return true;
  }

  stopEvent(event: Event): boolean {
    if (!(event.target instanceof HTMLElement)) {
      return false;
    }
    return event.target.closest('.image-toolbar, .image-resize-handle') !== null;
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
    requestAnimationFrame(() => {
      this.syncToolbarPlacement();
    });
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
    this.frame.classList.remove('image-block-frame--toolbar-below');
  }
}

export function structuredNodeViews(): Record<string, (node: ProseNode, view: EditorView, getPos: () => number | undefined) => NodeView> {
  const tableViews = tableNodeViews();
  return {
    structured_block(node, view, getPos) {
      if (node.attrs.blockType === 'table'
        || node.attrs.blockType === 'formula'
        || node.attrs.blockType === 'diagram'
        || node.attrs.blockType === 'columns'
        || node.attrs.blockType === 'drawing') {
        return tableViews.structured_block(node, view, getPos);
      }
      if (node.attrs.blockType === 'image') {
        return new ImageBlockView(node, view, getPos);
      }
      if (node.attrs.blockType === 'signature') {
        return new SignatureBlockView(node, view);
      }
      return new (class implements NodeView {
        dom = document.createElement('div');
        constructor() {
          this.dom.className = 'structured-block';
          this.dom.textContent = String(node.attrs.blockType);
        }
        update() {
          return false;
        }
      })();
    },
  };
}