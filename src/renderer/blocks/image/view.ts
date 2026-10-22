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
import { clampImageWidthInches, pageZoomFactor, pixelsPerInch, zoomedInches } from './layout.js';
import { tableNodeViews } from '../table/view.js';
import { cloneToolIcon } from '../drawing/icons.js';
import { DrawingToolbar, type DrawingToolbarToolState } from '../drawing/toolbar.js';
import { bindStrokeSurface, paintStrokeLayer } from '../drawing/stroke-surface.js';
import { imageDrawModeBlockId, setImageDrawMode, subscribeImageDrawMode } from './draw-mode.js';
import '../drawing/drawing.css';
import './image.css';
import '../bubble/bubble.css';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { runFormat } from '../bubble/run-format.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../bubble/global-toolbar-dock.js';
import { scheduleFrame } from '../bubble/schedule-frame.js';
import { syncBlockFocusRing, bubbleInteractionTarget, isElementNode } from '../bubble/block-focus.js';
import { blockGripSelectionActive } from '../../editor/block-handle-plugin.js';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
import { SignatureBlockView } from '../signature/view.js';

const IMAGE_OVERLAY_STROKE_OPTIONS = { useDocumentColors: true } as const;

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

  private readonly drawSurface: HTMLElement;

  private readonly drawSvg: SVGSVGElement;

  private readonly liveLayer: SVGGElement;

  private readonly drawingToolbar: DrawingToolbar;

  private readonly drawModeDone: HTMLButtonElement;

  private readonly drawToggleVis: HTMLButtonElement;

  private drawToolbarBtn!: HTMLButtonElement;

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
    this.orient = document.createElement('div');
    this.orient.className = 'image-block-orient';
    this.figure = document.createElement('figure');
    this.figure.className = 'image-block-figure';
    this.img = document.createElement('img');
    this.img.className = 'image-block-img';
    this.img.draggable = false;
    this.imageBubble = this.buildImageBubble();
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
    });
    this.drawingToolbar.root.classList.add('image-drawing-toolbar');
    this.drawingToolbar.root.hidden = true;

    this.drawToggleVis = document.createElement('button');
    this.drawToggleVis.type = 'button';
    this.drawToggleVis.className = 'bubble-btn';
    this.drawToggleVis.setAttribute('aria-label', 'Show or hide drawing');
    this.drawToggleVis.title = 'Show or hide drawing';
    this.drawToggleVis.append(cloneToolIcon('visibility'));
    this.drawToggleVis.addEventListener('mousedown', (event) => event.preventDefault());
    this.drawToggleVis.addEventListener('click', () => this.runImageCommand('image-drawing-toggle'));

    this.drawModeDone = document.createElement('button');
    this.drawModeDone.type = 'button';
    this.drawModeDone.className = 'bubble-btn';
    this.drawModeDone.setAttribute('aria-label', 'Done drawing');
    this.drawModeDone.title = 'Done drawing';
    this.drawModeDone.textContent = 'Done';
    this.drawModeDone.addEventListener('mousedown', (event) => event.preventDefault());
    this.drawModeDone.addEventListener('click', () => {
      setImageDrawMode(null);
    });
    this.drawingToolbar.bubble.divider('motion-div');
    this.drawingToolbar.bubble.register({ id: 'toggle-vis', node: this.drawToggleVis });
    this.drawingToolbar.bubble.register({ id: 'draw-done', node: this.drawModeDone, pinned: true });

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
    this.bindDrawOnImageActivation();
    this.drawModeUnsub = subscribeImageDrawMode(() => this.syncDrawMode());
    void this.render(node);
    this.syncDrawMode();
  }

  private blockIndex(): number | null {
    const resolved = this.getPos() ?? this.view.posAtDOM(this.dom, 0);
    if (resolved < 0) {
      return null;
    }
    return this.view.state.doc.resolve(resolved).index(0);
  }

  private runImageCommand(commandId: string): void {
    const command = imageMenuCommand(commandId);
    if (command !== null) {
      command(this.view.state, this.view.dispatch.bind(this.view), this.view);
    }
  }

  private drawPressArmed = false;

  private bindDrawOnImageActivation(): void {
    const isDrawControl = (target: EventTarget | null): boolean => {
      if (!isElementNode(target)) {
        return false;
      }
      return target.closest('button[aria-label^="Draw on image"]') !== null;
    };
    const ensureSelected = (): void => {
      const index = this.blockIndex();
      if (index === null) {
        return;
      }
      let pos = 0;
      for (let i = 0; i < index; i += 1) {
        pos += this.view.state.doc.child(i).nodeSize;
      }
      const sel = this.view.state.selection;
      if (!(sel instanceof NodeSelection) || sel.from !== pos) {
        const tr = this.view.state.tr
          .setSelection(NodeSelection.create(this.view.state.doc, pos))
          .setMeta('pointer', true);
        this.view.dispatch(tr);
      }
    };
    const activateDraw = () => {
      this.runImageCommand('image-draw');
    };
    this.imageBubble.root.addEventListener(
      'mousedown',
      (event: MouseEvent) => {
        if (event.button !== 0 || !isDrawControl(event.target)) {
          return;
        }
        event.stopPropagation();
        ensureSelected();
        this.drawPressArmed = true;
      },
      true,
    );
    this.imageBubble.root.addEventListener(
      'mouseup',
      (event: MouseEvent) => {
        if (event.button !== 0 || !this.drawPressArmed) {
          return;
        }
        this.drawPressArmed = false;
        event.stopPropagation();
        activateDraw();
      },
      true,
    );
    this.drawToolbarBtn.addEventListener('click', (event: MouseEvent) => {
      event.stopPropagation();
      if (this.drawPressArmed) {
        this.drawPressArmed = false;
        return;
      }
      ensureSelected();
      activateDraw();
    });
    this.drawToolbarBtn.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        ensureSelected();
        activateDraw();
      }
    });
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
    this.drawingToolbar.root.hidden = !active;
    this.drawToolbarBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    for (const handle of this.handles.values()) {
      handle.style.display = active ? 'none' : '';
    }
    if (active) {
      this.dom.classList.add('ProseMirror-selectednode');
      this.drawingToolbar.root.hidden = false;
      this.drawSurface.focus({ preventScroll: true });
      scheduleFrame(this.view.dom.ownerDocument, () => {
        if (!this.destroyed) {
          this.syncToolbarPlacement();
        }
      });
    } else {
      this.drawingToolbar.closePopover();
      parkBubble(this.drawingToolbar.root);
      this.drawingToolbar.root.hidden = true;
      scheduleFrame(this.view.dom.ownerDocument, () => {
        if (!this.destroyed) {
          this.syncToolbarPlacement();
        }
      });
    }
  }

  private buildImageBubble(): BubbleToolbar {
    const doc = this.view.dom.ownerDocument;
    const bubble = new BubbleToolbar({ ariaLabel: 'Image', ownerDocument: doc });
    const run = (id: string) => this.runImageCommand(id);
    const onTool = (node: HTMLElement) => {
      node.addEventListener('mousedown', (event) => event.preventDefault());
    };
    for (const align of [
      { id: 'align-left', menu: 'format-align-left', icon: 'AlignLeft', title: 'Align left' },
      { id: 'align-center', menu: 'format-align-center', icon: 'AlignCenter', title: 'Align center' },
      { id: 'align-right', menu: 'format-align-right', icon: 'AlignRight', title: 'Align right' },
    ] as const) {
      const btn = bubbleButton(doc, { label: align.title, icon: align.icon, title: align.title });
      onTool(btn);
      btn.addEventListener('click', () => runFormat(this.view, align.menu));
      bubble.register({ id: align.id, node: btn });
    }
    const indent = doc.createElement('div');
    indent.className = 'bubble-group';
    indent.setAttribute('role', 'group');
    indent.setAttribute('aria-label', 'Indent');
    for (const row of [
      { menu: 'format-indent-decrease', icon: 'IndentDecrease', title: 'Decrease indent' },
      { menu: 'format-indent-increase', icon: 'IndentIncrease', title: 'Increase indent' },
    ] as const) {
      const btn = bubbleButton(doc, { label: row.title, icon: row.icon, title: row.title });
      onTool(btn);
      btn.addEventListener('click', () => runFormat(this.view, row.menu));
      indent.append(btn);
    }
    bubble.register({ id: 'indent', node: indent });
    bubble.divider('div-common', true);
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
    const draw = bubbleButton(doc, { label: 'Draw on image', icon: 'Pencil', title: 'Draw on image', pressed: false });
    this.drawToolbarBtn = draw;
    onTool(draw);
    bubble.register({ id: 'draw', node: draw, pinned: true });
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

  private applyLayout(image: ImageBlock, asset: StoredImageAsset | undefined, widthIn?: number): void {
    const contentWidthIn = widthIn ?? image.width;
    const ratio = aspectRatio(asset);
    const contentHeightIn = contentWidthIn * ratio;
    const rotated = image.rotation === 90 || image.rotation === 270;
    const frameWidthIn = rotated ? contentHeightIn : contentWidthIn;
    const frameHeightIn = rotated ? contentWidthIn : contentHeightIn;
    const fitted = `min(${zoomedInches(frameWidthIn)}, 100%)`;
    this.dom.style.width = '100%';
    this.dom.style.maxWidth = '100%';
    const placeholder = !isStoredSha256(image.sha256);
    if (placeholder) {
      this.frame.style.width = '100%';
      this.frame.style.maxWidth = '100%';
      this.frame.style.height = 'auto';
      this.frame.style.aspectRatio = 'auto';
      this.frame.style.minHeight = zoomedInches(1.75);
      return;
    }
    this.frame.style.width = fitted;
    this.frame.style.maxWidth = '100%';
    this.frame.style.height = 'auto';
    this.frame.style.minHeight = '';
    this.frame.style.overflow = 'hidden';
    this.frame.style.aspectRatio = frameHeightIn > 0 ? `${frameWidthIn} / ${frameHeightIn}` : 'auto';
    this.dom.style.display = 'flex';
    this.dom.style.justifyContent = image.align === 'center' ? 'center' : image.align === 'right' ? 'flex-end' : 'flex-start';
    const indentLeft = Number(image.indents?.left ?? 0);
    this.dom.style.boxSizing = 'border-box';
    this.dom.style.paddingInlineStart = indentLeft > 0 ? `min(${zoomedInches(indentLeft)}, 70%)` : '';
    const orientShare = frameWidthIn > 0 ? (contentWidthIn / frameWidthIn) * 100 : 100;
    this.orient.style.width = rotated ? `${orientShare}%` : zoomedInches(contentWidthIn);
    this.orient.style.maxWidth = '100%';
    this.orient.style.transform = orientationTransform(image);
    this.figure.style.width = '100%';
    this.figure.style.maxWidth = '100%';
    this.img.style.width = '100%';
    this.img.style.maxWidth = '100%';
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
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic drags and a pointer that is already released still resize from the handle.
      }
    });
    handle.addEventListener('pointermove', (event) => {
      if (this.resizeCorner !== corner) {
        return;
      }
      const deltaPx = event.clientX - this.resizeStartX;
      const horizontalFactor = corner === 'nw' || corner === 'sw' ? -1 : 1;
      const deltaIn = (deltaPx * horizontalFactor) / (pixelsPerInch() * pageZoomFactor(this.dom));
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
    const tr = this.view.state.tr
      .setSelection(NodeSelection.create(this.view.state.doc, pos))
      .setMeta('pointer', true);
    this.view.dispatch(tr);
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
    const activeToolbar = drawMode ? this.drawingToolbar.bubble : this.imageBubble;
    const toolbarHeight = activeToolbar.root.offsetHeight || 36;
    const needed = toolbarHeight + this.toolbarGapPx();
    this.frame.classList.toggle('image-block-frame--toolbar-below', roomAbove < needed);
    const column = this.view.dom.closest('.page-sheet') ?? this.view.dom;
    if (globalToolbarEnabled(this.view.dom.ownerDocument)) {
      if (drawMode) {
        this.imageBubble.setPortaledVisible(true);
        dockBubbleRoot(this.imageBubble.root, this.drawingToolbar.root);
        dockBubbleRoot(this.drawingToolbar.root, this.imageBubble.root);
      } else {
        this.drawingToolbar.root.hidden = true;
        parkBubble(this.drawingToolbar.root);
        this.imageBubble.setPortaledVisible(true);
        dockBubbleRoot(this.imageBubble.root);
      }
    } else if (drawMode) {
      this.imageBubble.setPortaledVisible(false);
      this.drawingToolbar.root.hidden = false;
      this.drawingToolbar.bubble.placeAboveOrBelow(roomAbove, toolbarHeight, this.toolbarGapPx());
      this.drawingToolbar.bubble.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
    } else {
      this.drawingToolbar.root.hidden = true;
      this.imageBubble.setPortaledVisible(true);
      this.imageBubble.placeAboveOrBelow(roomAbove, toolbarHeight, this.toolbarGapPx());
      this.imageBubble.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
    }
    activeToolbar.layout();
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
    const placeholder = !isStoredSha256(image.sha256);
    this.dom.classList.toggle('image-block--empty', placeholder);
    this.placeholder.root.hidden = !placeholder;
    this.figure.hidden = placeholder;
    this.applyLayout(image, asset);
    this.img.alt = image.alt;
    if (placeholder) {
      this.img.removeAttribute('src');
      this.revokeUrls();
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
    this.renderDrawingLayer();
    this.syncDrawMode();
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'image') {
      return false;
    }
    void this.render(node);
    return true;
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
    const blockId = typeof this.node.attrs.blockId === 'string' ? this.node.attrs.blockId : '';
    if (blockId.length > 0 && imageDrawModeBlockId() === blockId) {
      setImageDrawMode(null);
    }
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