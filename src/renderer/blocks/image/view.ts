import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import type { DrawingLayer, ImageBlock, Stroke } from '../../../shared/schema/types.js';
import { DEFAULT_INK, DEFAULT_PEN_SIZE } from '../../../shared/drawing/strokes.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import { redo, undo } from 'prosemirror-history';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { activeImageStore, type StoredImageAsset } from './assets.js';
import { fillImagePlaceholder, imageMenuCommand, replaceImageBytesAt, updateImageAt } from './commands.js';
import { runImageReplace } from './pick.js';
import { createImagePlaceholderUi, imageBytesFromTransfer, transferHasImage, type ImagePlaceholderUi } from './placeholder-ui.js';
import { defaultImageDrawingLayer, parseImagePayload } from './document.js';
import {
  clampImageHeightInches,
  clampImageWidthInches,
  IMAGE_MIN_WIDTH_IN,
  IMAGE_TEXT_WIDTH_IN,
  pageZoomFactor,
  pixelsPerInch,
  zoomedInches,
} from './layout.js';
import { tableNodeViews } from '../table/view.js';
import { blockStartPos } from '../table/position.js';
import { cloneToolIcon } from '../drawing/icons.js';
import { DrawingToolbar, type DrawingToolbarToolState } from '../drawing/toolbar.js';
import { bindStrokeSurface, paintStrokeLayer } from '../drawing/stroke-surface.js';
import { imageDrawModeBlockId, setImageDrawMode, subscribeImageDrawMode } from './draw-mode.js';
import '../drawing/drawing.css';
import './image.css';
import '../bubble/bubble.css';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { registerSharedBlockLayoutTools } from '../bubble/shared-block-layout-tools.js';
import { colorPickerOpen } from '../bubble/color-swatch-menu.js';
import { syncGlobalBlockToolbar } from '../../editor/global-block-toolbar-plugin.js';
import { globalToolbarEnabled, parkBubble } from '../bubble/global-toolbar-dock.js';
import { presentFloatingBlockBubble } from '../bubble/floating-block-bubble.js';
import { scheduleFrame } from '../bubble/schedule-frame.js';
import { syncBlockFocusRing, bubbleInteractionTarget } from '../bubble/block-focus.js';
import { blockGripSelectionActive, selectBlockByIndex } from '../../editor/block-handle-plugin.js';
import { blockGapCaretAfterBlock } from '../../editor/block-gap-caret.js';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
import { SignatureBlockView } from '../signature/view.js';
import { imageDisplayKey } from './display-key.js';
import { applyResizeOutline, computeStructuredFrameResize } from '../structured/block-resize.js';
import { structuredColumnWidthPx } from '../structured/content-width.js';

const IMAGE_OVERLAY_STROKE_OPTIONS = { useDocumentColors: true } as const;

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

const CORNERS = ['nw', 'ne', 'se', 'sw'] as const;
const EDGES = ['n', 's', 'e', 'w'] as const;
const RESIZE_HANDLES = [...CORNERS, ...EDGES] as const;
type ResizeHandle = (typeof RESIZE_HANDLES)[number];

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

  private readonly imageBubble: BubbleToolbar;

  private readonly handles = new Map<ResizeHandle, HTMLButtonElement>();

  private node: ProseNode;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private objectUrl: string | null = null;

  private stillUrl: string | null = null;

  private renderedDisplayKey = '';

  private resizeHandle: ResizeHandle | null = null;

  private resizeLiveWidthIn = 1;

  private resizeLiveHeightIn = 1;

  private resizeStartRect: DOMRect | null = null;

  private resizeStartWidthPx = 1;

  private resizeStartHeightPx = 1;

  private readonly resizeOutline: HTMLElement;

  private readonly drawSurface: HTMLElement;

  private readonly drawSvg: SVGSVGElement;

  private readonly liveLayer: SVGGElement;

  private readonly drawingToolbar: DrawingToolbar;

  private readonly drawToggleVis: HTMLButtonElement;

  private toolState: DrawingToolbarToolState = {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium',
    width: DEFAULT_PEN_SIZE,
  };

  private strokeUnbind: (() => void) | null = null;

  private drawModeUnsub: (() => void) | null = null;

  private destroyed = false;

  private readonly placeholder: ImagePlaceholderUi;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.dom = document.createElement('div');
    this.dom.className = 'image-block block-bubble-host';
    this.dom.dataset.blockType = 'image';
    this.frame = document.createElement('div');
    this.frame.className = 'image-block-frame';
    this.frame.dataset.bubbleLayoutMinWidth = '168';
    this.resizeOutline = document.createElement('div');
    this.resizeOutline.className = 'image-resize-outline';
    this.resizeOutline.setAttribute('aria-hidden', 'true');
    this.resizeOutline.hidden = true;
    this.orient = document.createElement('div');
    this.orient.className = 'image-block-orient';
    this.figure = document.createElement('figure');
    this.figure.className = 'image-block-figure';
    this.img = document.createElement('img');
    this.img.className = 'image-block-img';
    this.img.draggable = false;
    this.imageBubble = this.buildImageBubble();
    for (const handleId of RESIZE_HANDLES) {
      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = `image-resize-handle image-resize-${handleId}`;
      handle.dataset.handle = handleId;
      handle.setAttribute('aria-label', 'Resize image');
      handle.title = 'Resize image';
      this.bindResizeHandle(handle, handleId);
      this.handles.set(handleId, handle);
      this.frame.append(handle);
    }
    this.frame.append(this.resizeOutline);
    this.drawSurface = document.createElement('div');
    this.drawSurface.className = 'drawing-surface image-draw-surface';
    this.drawSurface.tabIndex = 0;
    this.drawSurface.setAttribute('role', 'img');
    this.drawSurface.setAttribute('aria-label', 'Drawing on image');
    this.drawSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.liveLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    this.liveLayer.setAttribute('class', 'drawing-live-stroke');
    this.drawSvg.append(this.liveLayer);
    this.drawSurface.append(this.drawSvg);
    this.figure.style.position = 'relative';
    this.figure.append(this.img, this.drawSurface);

    const doc = view.dom.ownerDocument;
    this.drawingToolbar = new DrawingToolbar({
      ownerDocument: doc,
      getState: () => this.toolState,
      setState: (patch) => {
        this.toolState = { ...this.toolState, ...patch };
        this.drawSurface.dataset.tool = this.toolState.tool;
        this.drawingToolbar.sync();
      },
      onToolActivate: () => this.enterDrawMode(),
      onUndo: () => {
        undo(this.view.state, this.view.dispatch.bind(this.view));
      },
      onRedo: () => {
        redo(this.view.state, this.view.dispatch.bind(this.view));
      },
      onClear: () => {
        const image = parseImagePayload(this.node.attrs);
        if (image?.drawing !== undefined && image.drawing.strokes.length > 0) {
          const ok = doc.defaultView?.confirm('Clear all strokes on this image?') ?? true;
          if (!ok) {
            return;
          }
        }
        this.runImageCommand('image-drawing-clear');
      },
      prepare: (bubble) => {
        bubble.divider('image-draw-tools-div', true);
      },
    });
    this.drawingToolbar.root.classList.add('image-drawing-toolbar');

    this.drawToggleVis = document.createElement('button');
    this.drawToggleVis.type = 'button';
    this.drawToggleVis.className = 'bubble-btn';
    this.drawToggleVis.setAttribute('aria-label', 'Show or hide drawing');
    this.drawToggleVis.title = 'Show or hide drawing';
    this.drawToggleVis.append(cloneToolIcon('visibility'));
    this.drawToggleVis.addEventListener('mousedown', (event) => event.preventDefault());
    this.drawToggleVis.addEventListener('click', () => this.runImageCommand('image-drawing-toggle'));

    this.drawingToolbar.bubble.divider('motion-div');
    this.drawingToolbar.bubble.register({ id: 'toggle-vis', node: this.drawToggleVis });

    this.strokeUnbind = bindStrokeSurface({
      surface: this.drawSurface,
      svg: this.drawSvg,
      liveLayer: this.liveLayer,
      getLayer: () => this.activeDrawingLayer(),
      onCommit: (strokes) => this.commitDrawingStrokes(strokes),
      getToolState: () => this.toolState,
      onPopoverClose: () => this.drawingToolbar.closePopover(),
      onUndo: () => undo(this.view.state, this.view.dispatch.bind(this.view)),
      onRedo: () => redo(this.view.state, this.view.dispatch.bind(this.view)),
      enabled: () => this.dom.classList.contains('image-block--draw-mode'),
      getRenderOptions: () => IMAGE_OVERLAY_STROKE_OPTIONS,
    });

    this.placeholder = createImagePlaceholderUi(
      view,
      () => this.isPlaceholder(),
      (bytes) => {
        const blockId = typeof this.node.attrs.blockId === 'string' ? this.node.attrs.blockId : '';
        if (blockId.length === 0) {
          return;
        }
        void fillImagePlaceholder(this.view, blockId, bytes).then((message) => {
          this.placeholder.setError(message);
        });
      },
    );
    this.orient.append(this.figure);
    this.frame.append(this.orient, this.placeholder.root);
    this.dom.append(this.imageBubble.root, this.frame, this.drawingToolbar.root);
    this.dom.addEventListener(
      'mousedown',
      (event: MouseEvent) => {
        if (event.button !== 0 || !(event.target instanceof HTMLElement)) {
          return;
        }
        if (bubbleInteractionTarget(event.target)) {
          return;
        }
        if (event.target.closest('.image-resize-handle') !== null) {
          return;
        }
        if (this.isPlaceholder() && this.placeholder.root.contains(event.target)) {
          return;
        }
        if (this.dom.classList.contains('image-block--draw-mode')) {
          return;
        }
        const frameRect = this.frame.getBoundingClientRect();
        const nearFrame = event.clientX >= frameRect.left
          && event.clientX <= frameRect.right + 48
          && event.clientY >= frameRect.top
          && event.clientY <= frameRect.bottom;
        if (!this.dom.contains(event.target) && !nearFrame) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.selectImageBlock();
      },
      true,
    );
    this.imageBubble.bindHost(this.frame);
    this.drawingToolbar.bindHost(this.frame);
    this.frame.addEventListener('mousedown', (event: MouseEvent) => {
      if (event.button !== 0) {
        return;
      }
      if (!(event.target instanceof HTMLElement)) {
        return;
      }
      if (bubbleInteractionTarget(event.target)) {
        return;
      }
      if (event.target.closest('.image-resize-handle') !== null) {
        return;
      }
      this.selectImageBlock();
    });
    this.bindReplaceDrop();
    this.drawModeUnsub = subscribeImageDrawMode(() => this.syncDrawMode());
    void this.render(node);
    this.syncDrawMode();
  }

  private blockIndex(): number | null {
    const fromGetPos = this.getPos();
    const resolved = typeof fromGetPos === 'number'
      ? fromGetPos
      : this.view.posAtDOM(this.dom, 0);
    if (typeof resolved !== 'number' || resolved < 0) {
      return this.blockIndexFromDom();
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private blockIndexFromDom(): number | null {
    const doc = this.view.state.doc;
    for (let index = 0; index < doc.childCount; index += 1) {
      const pos = blockStartPos(doc, index);
      const nodeDom = this.view.nodeDOM(pos);
      if (nodeDom === this.dom) {
        return index;
      }
      if (nodeDom instanceof Node && nodeDom.contains(this.dom)) {
        return index;
      }
    }
    return null;
  }

  private runImageCommand(commandId: string): void {
    const command = imageMenuCommand(commandId);
    if (command !== null) {
      command(this.view.state, this.view.dispatch.bind(this.view), this.view);
    }
  }

  private enterDrawMode(): void {
    const command = imageMenuCommand('image-draw');
    if (command !== null) {
      command(this.view.state, this.view.dispatch.bind(this.view), this.view);
    }
  }

  private imageData(): ImageBlock | null {
    return parseImagePayload(this.node.attrs);
  }

  private activeDrawingLayer(): DrawingLayer | null {
    const image = this.imageData();
    if (image === null) {
      return null;
    }
    if (image.drawing !== undefined) {
      return image.drawing;
    }
    const asset = activeImageStore().get(image.sha256);
    if (asset === undefined) {
      return null;
    }
    return defaultImageDrawingLayer(asset.pixelWidth, asset.pixelHeight);
  }

  private commitDrawingStrokes(strokes: Stroke[]): void {
    const index = this.blockIndex();
    const image = this.imageData();
    if (index === null || image === null) {
      return;
    }
    const asset = activeImageStore().get(image.sha256);
    const base = image.drawing ?? (asset !== undefined
      ? defaultImageDrawingLayer(asset.pixelWidth, asset.pixelHeight)
      : null);
    if (base === null) {
      return;
    }
    const tr = updateImageAt(this.view.state, index, {
      drawing: { ...base, strokes },
      drawingHidden: false,
    });
    if (tr !== null) {
      this.view.dispatch(markCloseHistoryGroup(tr));
    }
  }

  private renderDrawingLayer(): void {
    const image = this.imageData();
    if (image === null) {
      return;
    }
    const layer = image.drawing;
    const hidden = image.drawingHidden === true;
    this.drawSurface.hidden = hidden || layer === undefined;
    this.drawToggleVis.setAttribute('aria-pressed', hidden ? 'false' : 'true');
    this.drawToggleVis.classList.toggle('is-on', !hidden);
    if (layer === undefined || hidden) {
      this.liveLayer.replaceChildren();
      while (this.drawSvg.childNodes.length > 1) {
        this.drawSvg.removeChild(this.drawSvg.firstChild!);
      }
      return;
    }
    paintStrokeLayer(this.view.dom.ownerDocument, this.drawSvg, layer, this.liveLayer, IMAGE_OVERLAY_STROKE_OPTIONS);
    this.drawSurface.dataset.tool = this.toolState.tool;
  }

  private syncDrawMode(): void {
    const blockId = typeof this.node.attrs.blockId === 'string' ? this.node.attrs.blockId : '';
    const modeId = imageDrawModeBlockId()
      ?? this.view.dom.ownerDocument.documentElement.dataset.obeliskImageDrawBlock
      ?? null;
    const active = blockId.length > 0 && modeId === blockId;
    this.dom.classList.toggle('image-block--draw-mode', active);
    for (const handle of this.handles.values()) {
      handle.style.display = active ? 'none' : '';
    }
    if (active) {
      this.dom.classList.add('ProseMirror-selectednode');
      this.drawSurface.focus({ preventScroll: true });
    } else {
      this.drawingToolbar.closePopover();
    }
    scheduleFrame(this.view.dom.ownerDocument, () => {
      if (!this.destroyed) {
        this.syncToolbarPlacement();
        syncGlobalBlockToolbar(this.view);
      }
    });
  }

  private buildImageBubble(): BubbleToolbar {
    const doc = this.view.dom.ownerDocument;
    const bubble = new BubbleToolbar({ ariaLabel: 'Image', ownerDocument: doc });
    const run = (id: string) => this.runImageCommand(id);
    const onTool = (node: HTMLElement) => {
      node.addEventListener('mousedown', (event) => event.preventDefault());
    };
    registerSharedBlockLayoutTools(bubble, doc, this.view, { dividerId: 'div-common' });
    const rotateLeft = bubbleButton(doc, { label: 'Rotate left', icon: 'RotateCcw', title: 'Rotate left' });
    onTool(rotateLeft);
    rotateLeft.addEventListener('click', () => run('image-rotate-left'));
    bubble.register({ id: 'rotate-left', node: rotateLeft });
    const rotateRight = bubbleButton(doc, { label: 'Rotate right', icon: 'RotateCw', title: 'Rotate right' });
    onTool(rotateRight);
    rotateRight.addEventListener('click', () => run('image-rotate-right'));
    bubble.register({ id: 'rotate-right', node: rotateRight });
    const flipH = bubbleButton(doc, { label: 'Flip horizontal', icon: 'FlipHorizontal2', title: 'Flip horizontal' });
    onTool(flipH);
    flipH.addEventListener('click', () => run('image-flip-horizontal'));
    bubble.register({ id: 'flip-h', node: flipH });
    const flipV = bubbleButton(doc, { label: 'Flip vertical', icon: 'FlipVertical2', title: 'Flip vertical' });
    onTool(flipV);
    flipV.addEventListener('click', () => run('image-flip-vertical'));
    bubble.register({ id: 'flip-v', node: flipV });
    bubble.divider('div-1');
    const alt = bubbleButton(doc, { label: 'Alt text…', icon: 'LetterText', title: 'Alt text' });
    onTool(alt);
    alt.addEventListener('click', () => {
      requestShellCommand('image-alt-text', doc.defaultView);
    });
    bubble.register({ id: 'alt', node: alt });
    const reset = bubbleButton(doc, { label: 'Reset size', icon: 'Scaling', title: 'Reset size' });
    onTool(reset);
    reset.addEventListener('click', () => run('image-reset-size'));
    bubble.register({ id: 'reset', node: reset });
    bubble.divider('div-2');
    const replace = bubbleButton(doc, { label: 'Replace image', icon: 'Replace', title: 'Replace image' });
    onTool(replace);
    replace.addEventListener('click', () => {
      runImageReplace(this.view, this.currentBlockId());
    });
    bubble.register({ id: 'replace', node: replace });
    const del = bubbleButton(doc, { label: 'Delete image', icon: 'Trash2', title: 'Delete image' });
    onTool(del);
    del.addEventListener('click', () => {
      deleteSelectedBlocksCommand()(this.view.state, this.view.dispatch.bind(this.view));
    });
    bubble.register({ id: 'delete', node: del });
    return bubble;
  }

  private applyLayout(
    image: ImageBlock,
    asset: StoredImageAsset | undefined,
    widthIn?: number,
    heightIn?: number,
  ): void {
    const contentWidthIn = widthIn ?? image.width;
    const ratio = aspectRatio(asset);
    const contentHeightIn = heightIn ?? image.height ?? contentWidthIn * ratio;
    const rotated = image.rotation === 90 || image.rotation === 270;
    const frameWidthIn = rotated ? contentHeightIn : contentWidthIn;
    const frameHeightIn = rotated ? contentWidthIn : contentHeightIn;
    const fitted = `min(${zoomedInches(frameWidthIn)}, 100%)`;
    const placeholder = !isStoredSha256(image.sha256);
    const transform = orientationTransform(image);
    this.dom.style.width = '100%';
    this.dom.style.maxWidth = '100%';
    if (placeholder) {
      this.frame.style.width = '100%';
      this.frame.style.maxWidth = '100%';
      this.frame.style.height = 'auto';
      this.frame.style.aspectRatio = 'auto';
      this.frame.style.minHeight = zoomedInches(1.75);
      this.frame.style.marginInlineStart = '';
      this.frame.style.position = '';
      return;
    }
    this.frame.style.width = fitted;
    this.frame.style.maxWidth = '100%';
    this.frame.style.minHeight = '';
    this.frame.style.overflow = 'hidden';
    this.frame.style.position = 'relative';
    this.frame.style.marginInlineStart = '';
    this.dom.style.display = 'flex';
    this.dom.style.justifyContent = image.align === 'center' ? 'center' : image.align === 'right' ? 'flex-end' : 'flex-start';
    const indentLeft = Number(image.indents?.left ?? 0);
    this.dom.style.boxSizing = 'border-box';
    this.dom.style.paddingInlineStart = '';
    this.frame.style.marginInlineStart = indentLeft > 0 ? `min(${zoomedInches(indentLeft)}, 70%)` : '';
    this.figure.style.width = '100%';
    this.figure.style.maxWidth = '100%';
    this.figure.style.height = '100%';
    this.orient.style.maxWidth = 'none';
    this.img.style.transform = '';
    if (rotated) {
      this.frame.style.height = zoomedInches(frameHeightIn);
      this.frame.style.aspectRatio = '';
      this.frame.style.display = 'block';
      this.orient.style.position = 'absolute';
      this.orient.style.left = '50%';
      this.orient.style.top = '50%';
      this.orient.style.width = zoomedInches(contentWidthIn);
      this.orient.style.height = zoomedInches(contentHeightIn);
      this.orient.style.transform = transform.length > 0
        ? `translate(-50%, -50%) ${transform}`
        : 'translate(-50%, -50%)';
      this.orient.style.transformOrigin = 'center center';
      this.img.style.width = '100%';
      this.img.style.maxWidth = '100%';
      this.img.style.height = '100%';
      this.img.style.objectFit = 'fill';
    } else {
      this.frame.style.height = zoomedInches(frameHeightIn);
      this.frame.style.aspectRatio = '';
      this.frame.style.display = 'block';
      this.orient.style.position = '';
      this.orient.style.left = '';
      this.orient.style.top = '';
      this.orient.style.width = '100%';
      this.orient.style.height = '100%';
      this.orient.style.transform = transform;
      this.orient.style.transformOrigin = 'center center';
      this.img.style.width = '100%';
      this.img.style.maxWidth = '100%';
      this.img.style.height = '100%';
      this.img.style.objectFit = 'fill';
    }
  }

  private bindResizeHandle(handle: HTMLButtonElement, handleId: ResizeHandle): void {
    const horizontalFactor = handleId === 'nw' || handleId === 'sw' || handleId === 'w' ? -1 : 1;
    const ppi = () => pixelsPerInch() * pageZoomFactor(this.dom);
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
      const asset = activeImageStore().get(image.sha256);
      const ratio = aspectRatio(asset);
      const startHeight = image.height ?? image.width * ratio;
      this.resizeHandle = handleId;
      this.resizeLiveWidthIn = image.width;
      this.resizeLiveHeightIn = startHeight;
      this.resizeStartRect = this.frame.getBoundingClientRect();
      this.resizeStartWidthPx = this.resizeStartRect.width;
      this.resizeStartHeightPx = this.resizeStartRect.height;
      this.frame.classList.add('image-block-frame--resizing');
      this.resizeOutline.hidden = false;
      applyResizeOutline(this.resizeOutline, {
        width: this.resizeStartWidthPx,
        height: this.resizeStartHeightPx,
      });
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic drags and a pointer that is already released still resize from the handle.
      }
    });
    handle.addEventListener('pointermove', (event) => {
      if (this.resizeHandle !== handleId || this.resizeStartRect === null) {
        return;
      }
      const scale = ppi();
      const minWidthPx = IMAGE_MIN_WIDTH_IN * scale;
      const columnPx = structuredColumnWidthPx(this.dom, IMAGE_TEXT_WIDTH_IN * scale);
      const next = computeStructuredFrameResize({
        handle: handleId,
        startWidth: this.resizeStartWidthPx,
        startHeight: this.resizeStartHeightPx,
        startOffsetTop: 0,
        startOffsetLeft: 0,
        anchorRect: this.resizeStartRect,
        clientX: event.clientX,
        clientY: event.clientY,
        minWidth: minWidthPx,
        maxWidth: columnPx,
        minHeight: minWidthPx,
        maxHeight: IMAGE_TEXT_WIDTH_IN * 4 * scale,
        aspectMode: 'media-default',
        shiftKey: event.shiftKey,
        columnInnerPx: columnPx,
      });
      this.resizeLiveWidthIn = clampImageWidthInches(next.width / scale);
      this.resizeLiveHeightIn = clampImageHeightInches(next.height / scale);
      applyResizeOutline(this.resizeOutline, next);
    });
    const finishResize = (event: PointerEvent) => {
      if (this.resizeHandle !== handleId) {
        return;
      }
      this.resizeHandle = null;
      this.resizeStartRect = null;
      this.frame.classList.remove('image-block-frame--resizing');
      this.resizeOutline.hidden = true;
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // A handle that lost capture before pointerup is ignored.
      }
      this.commitSize(this.resizeLiveWidthIn, this.resizeLiveHeightIn);
    };
    handle.addEventListener('pointerup', finishResize);
    handle.addEventListener('pointercancel', (event) => {
      if (this.resizeHandle !== handleId) {
        return;
      }
      this.resizeHandle = null;
      this.resizeStartRect = null;
      this.frame.classList.remove('image-block-frame--resizing');
      this.resizeOutline.hidden = true;
      try {
        handle.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore.
      }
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
      const next = clampImageWidthInches(image.width + delta * horizontalFactor);
      this.commitSize(next, image.height ?? next * aspectRatio(activeImageStore().get(image.sha256)));
    });
  }

  private toolbarGapPx(): number {
    const value = getComputedStyle(this.dom).getPropertyValue('--space-s').trim();
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 8;
  }

  private currentBlockId(): string {
    return typeof this.node.attrs.blockId === 'string' ? this.node.attrs.blockId : '';
  }

  /** Dropping an image file on a picture swaps it in place. */
  private bindReplaceDrop(): void {
    this.frame.addEventListener('dragover', (event) => {
      if (this.isPlaceholder() || !transferHasImage(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.dom.classList.add('image-block--drop-target');
    });
    this.frame.addEventListener('dragleave', () => {
      this.dom.classList.remove('image-block--drop-target');
    });
    this.frame.addEventListener('drop', (event) => {
      this.dom.classList.remove('image-block--drop-target');
      if (this.isPlaceholder() || !transferHasImage(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void imageBytesFromTransfer(event.dataTransfer).then((bytes) => {
        if (bytes === null || this.destroyed) {
          return;
        }
        void replaceImageBytesAt(this.view, this.currentBlockId(), bytes);
      });
    });
  }

  private selectImageBlock(): void {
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
    const tr = selectBlockByIndex(this.view.state, index, false);
    if (tr === null) {
      return;
    }
    this.view.dispatch(tr.setMeta('pointer', true));
    this.selectNode();
  }

  private syncToolbarPlacement(): void {
    if (this.destroyed) {
      return;
    }
    const index = this.blockIndex();
    if (index !== null) {
      let pos = 0;
      for (let i = 0; i < index; i += 1) {
        pos += this.view.state.doc.child(i).nodeSize;
      }
      const sel = this.view.state.selection;
      const selected = sel instanceof NodeSelection && sel.from === pos;
      if (!selected && !this.dom.classList.contains('ProseMirror-selectednode')) {
        return;
      }
    } else if (!this.dom.classList.contains('ProseMirror-selectednode')) {
      return;
    }
    const frameRect = this.frame.getBoundingClientRect();
    const scrollHost = this.view.dom.closest('[data-region="page"]') ?? this.view.dom;
    const hostRect = scrollHost.getBoundingClientRect();
    const roomAbove = frameRect.top - hostRect.top;
    const drawMode = this.dom.classList.contains('image-block--draw-mode');
    const toolbarHeight = Math.max(
      this.imageBubble.root.offsetHeight || 36,
      this.drawingToolbar.root.offsetHeight || 36,
    );
    const needed = toolbarHeight + this.toolbarGapPx();
    this.frame.classList.toggle('image-block-frame--toolbar-below', roomAbove < needed);
    const column = this.view.dom.closest('.page-sheet') ?? this.view.dom;
    if (globalToolbarEnabled(this.view.dom.ownerDocument)) {
      this.imageBubble.setPortaledVisible(true);
      this.drawingToolbar.root.hidden = false;
      this.drawingToolbar.bubble.setPortaledVisible(true);
      presentFloatingBlockBubble(this.imageBubble, this.frame);
      if (drawMode) {
        presentFloatingBlockBubble(this.drawingToolbar.bubble, this.frame);
      }
    } else if (drawMode) {
      this.imageBubble.setPortaledVisible(false);
      this.drawingToolbar.root.hidden = false;
      this.drawingToolbar.bubble.placeAboveOrBelow(roomAbove, toolbarHeight, this.toolbarGapPx());
      this.drawingToolbar.bubble.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
    } else {
      this.drawingToolbar.root.hidden = false;
      this.imageBubble.setPortaledVisible(true);
      this.imageBubble.placeAboveOrBelow(roomAbove, toolbarHeight, this.toolbarGapPx());
      this.imageBubble.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
      this.drawingToolbar.bubble.placeAboveOrBelow(roomAbove, toolbarHeight, this.toolbarGapPx());
      this.drawingToolbar.bubble.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
    }
    this.imageBubble.layout();
    this.drawingToolbar.layout();
  }

  private commitSize(widthIn: number, heightIn: number): void {
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    const clampedW = clampImageWidthInches(widthIn);
    const clampedH = clampImageHeightInches(heightIn);
    let tr = updateImageAt(this.view.state, index, { width: clampedW, height: clampedH });
    if (tr === null) {
      return;
    }
    let pos = 0;
    for (let i = 0; i < index; i += 1) {
      pos += tr.doc.child(i).nodeSize;
    }
    tr = markCloseHistoryGroup(tr.setSelection(NodeSelection.create(tr.doc, pos)).setMeta('pointer', true));
    this.view.dispatch(tr);
    scheduleFrame(this.view.dom.ownerDocument, () => {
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
    if (this.destroyed) {
      return;
    }
    this.node = node;
    const image = parseImagePayload(node.attrs);
    if (image === null) {
      return;
    }
    const asset = activeImageStore().get(image.sha256);
    const displayKey = imageDisplayKey(image, asset);
    const needsBitmap = this.renderedDisplayKey !== displayKey;
    const placeholder = !isStoredSha256(image.sha256);
    this.dom.classList.toggle('image-block--empty', placeholder);
    this.placeholder.root.hidden = !placeholder;
    this.figure.hidden = placeholder;
    this.applyLayout(image, asset);
    this.img.alt = image.alt;
    if (placeholder) {
      if (needsBitmap) {
        this.img.removeAttribute('src');
        this.revokeUrls();
        this.renderedDisplayKey = displayKey;
      }
      this.imageBubble.root.hidden = true;
      for (const handle of this.handles.values()) {
        handle.hidden = true;
      }
      return;
    }
    this.imageBubble.root.hidden = false;
    for (const handle of this.handles.values()) {
      handle.hidden = false;
    }
    this.syncToolbarPlacement();
    if (asset === undefined) {
      if (needsBitmap) {
        this.img.removeAttribute('src');
        this.revokeUrls();
        this.renderedDisplayKey = displayKey;
      }
      this.renderDrawingLayer();
      this.syncDrawMode();
      return;
    }
    if (!needsBitmap) {
      this.renderDrawingLayer();
      this.syncDrawMode();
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
      if (this.destroyed) {
        if (still !== null) {
          URL.revokeObjectURL(still);
        }
        return;
      }
      this.stillUrl = still;
      this.img.src = still ?? this.objectUrl;
    } else {
      this.img.src = this.objectUrl;
    }
    this.renderedDisplayKey = displayKey;
    this.renderDrawingLayer();
    this.syncDrawMode();
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'image') {
      return false;
    }
    if (node.attrs.blockId !== this.node.attrs.blockId || node.attrs.payload !== this.node.attrs.payload) {
      void this.render(node);
    }
    this.syncSelectionChrome();
    return true;
  }

  private syncSelectionChrome(): void {
    const index = this.blockIndex();
    const gapAfter = index !== null && blockGapCaretAfterBlock(this.view.state, index);
    let pos: number | null = null;
    if (index !== null) {
      pos = blockStartPos(this.view.state.doc, index);
    }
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

  private isPlaceholder(): boolean {
    const image = this.imageData();
    return image !== null && !isStoredSha256(image.sha256);
  }

  destroy(): void {
    this.destroyed = true;
    this.placeholder.destroy();
    this.strokeUnbind?.();
    this.drawModeUnsub?.();
    this.drawingToolbar.destroy();
    this.imageBubble.destroy();
    this.revokeUrls();
  }

  ignoreMutation(): boolean {
    return true;
  }

  stopEvent(event: Event): boolean {
    if (event instanceof KeyboardEvent) {
      return false;
    }
    if (event.type === 'contextmenu') {
      this.selectImageBlock();
      return false;
    }
    if (!(event.target instanceof HTMLElement)) {
      return false;
    }
    if (this.dom.classList.contains('image-block--draw-mode')) {
      const target = event.target;
      if (target instanceof Node && this.dom.contains(target)) {
        return true;
      }
    }
    if (bubbleInteractionTarget(event.target)) {
      return true;
    }
    if (this.isPlaceholder() && this.placeholder.root.contains(event.target)) {
      return true;
    }
    if (event.target.closest('.image-resize-handle, .image-drawing-toolbar') !== null) {
      return true;
    }
    const onPicture = event.target.closest(
      '.image-block-img, .image-block-figure, .image-block-orient, .image-block-frame',
    ) !== null;
    return onPicture;
  }

  selectNode(): void {
    if (blockGripSelectionActive(this.view.state)) {
      syncBlockFocusRing(this.dom, { selected: true });
    }
    this.dom.classList.add('ProseMirror-selectednode');
    if (!this.isPlaceholder()) {
      this.drawingToolbar.root.hidden = false;
      this.drawingToolbar.bubble.setPortaledVisible(true);
    }
    this.imageBubble.setPortaledVisible(true);
    this.syncToolbarPlacement();
    this.imageBubble.layout();
    scheduleFrame(this.view.dom.ownerDocument, () => {
      this.syncToolbarPlacement();
      this.imageBubble.layout();
    });
  }

  deselectNode(): void {
    syncBlockFocusRing(this.dom, { selected: false });
    this.frame.classList.remove('image-block-frame--toolbar-below');
    const doc = this.view.dom.ownerDocument;
    const blockId = typeof this.node.attrs.blockId === 'string' ? this.node.attrs.blockId : '';
    if (!colorPickerOpen(doc) && blockId.length > 0 && imageDrawModeBlockId() === blockId) {
      setImageDrawMode(null);
    }
    parkBubble(this.drawingToolbar.root);
    this.drawingToolbar.root.hidden = true;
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
        || node.attrs.blockType === 'drawing'
        || node.attrs.blockType === 'canvas') {
        return tableViews.structured_block(node, view, getPos);
      }
      if (node.attrs.blockType === 'drawing') {
        return tableViews.structured_block(node, view, getPos);
      }
      if (node.attrs.blockType === 'image') {
        return new ImageBlockView(node, view, getPos);
      }
      if (node.attrs.blockType === 'signature') {
        return new SignatureBlockView(node, view, getPos);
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