import { NodeSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import type { ImageBlock } from '../../../shared/schema/types.js';
import { caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { finishStructuredBlockInsert } from '../../editor/structured-block-trailing.js';
import { newBlockId } from '../../editor/block-id.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { cleanAlt } from '../../clipboard/image-bytes.js';
import { stringifyPayload } from '../structured/payload.js';
import { blockStartPos } from '../table/position.js';
import {
  activeImageStore,
  assetFromPicked,
  assetFromRawBytes,
  defaultImageWidth,
  type StoredImageAsset,
} from './assets.js';
import {
  defaultImageDrawingLayer,
  imagePayloadFromBlock,
  imagePayloadString,
  parseImagePayload,
} from './document.js';
import { setImageDrawMode } from './draw-mode.js';
import { INDENT_LEFT_MAX_IN, INDENT_LEFT_MIN_IN, stepIndentInches } from '../../editor/format/reference.js';
import { clampImageHeightInches, clampImageWidthInches, naturalWidthInches } from './layout.js';
import { runImagePick, runImageReplace } from './pick.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import { selectedImageBlock, selectedImageBlockIndex } from './selection.js';
import { canvasBlockIndexForInsert, insertCanvasImageAssetCommand } from '../canvas/commands.js';

export function resolvedImageBlockIndex(state: EditorState): number | null {
  const selected = selectedImageBlockIndex(state);
  if (selected !== null) {
    return selected;
  }
  const index = caretBlockIndex(state);
  if (index < 0 || index >= state.doc.childCount) {
    return null;
  }
  const node = state.doc.child(index);
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
    return index;
  }
  return null;
}

function insertImagePos(tr: Transaction, after: number | undefined): number {
  if (after === undefined || after < 0 || after >= tr.doc.childCount) {
    let pos = 0;
    for (let index = 0; index < tr.doc.childCount; index += 1) {
      pos += tr.doc.child(index).nodeSize;
    }
    return pos;
  }
  let pos = 0;
  for (let index = 0; index <= after; index += 1) {
    pos += tr.doc.child(index).nodeSize;
  }
  return pos;
}

function replaceImagePayload(tr: Transaction, blockIndex: number, image: ImageBlock): Transaction {
  const pos = blockStartPos(tr.doc, blockIndex);
  const node = tr.doc.child(blockIndex);
  const payload = stringifyPayload(imagePayloadFromBlock(image as never));
  const next = tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    blockId: image.id,
    blockType: 'image',
    payload,
  });
  return next.setSelection(NodeSelection.create(next.doc, pos));
}

export function updateImageAt(
  state: EditorState,
  blockIndex: number,
  patch: Partial<Omit<ImageBlock, 'type' | 'id'>>,
): Transaction | null {
  const node = state.doc.child(blockIndex);
  const image = parseImagePayload(node.attrs);
  if (image === null) {
    return null;
  }
  const next: ImageBlock = {
    ...image,
    ...patch,
    width: patch.width !== undefined ? clampImageWidthInches(patch.width) : image.width,
    height: patch.height !== undefined ? clampImageHeightInches(patch.height) : image.height,
    alt: patch.alt !== undefined ? cleanAlt(patch.alt) : image.alt,
  };
  return replaceImagePayload(state.tr, blockIndex, next);
}

const ROTATIONS: readonly (0 | 90 | 180 | 270)[] = [0, 90, 180, 270];

function rotateQuarter(rotation: 0 | 90 | 180 | 270, steps: number): 0 | 90 | 180 | 270 {
  const index = ROTATIONS.indexOf(rotation);
  const base = index < 0 ? 0 : index;
  return ROTATIONS[(base + steps + 4) % 4];
}

function withSelectedImage(
  state: EditorState,
  fn: (index: number, image: ImageBlock) => ImageBlock | null,
): Transaction | null {
  const index = selectedImageBlockIndex(state) ?? resolvedImageBlockIndex(state);
  if (index === null) {
    return null;
  }
  const image = parseImagePayload(state.doc.child(index).attrs);
  if (image === null) {
    return null;
  }
  const next = fn(index, image);
  if (next === null) {
    return null;
  }
  return replaceImagePayload(state.tr, index, next);
}

function emptyImageBlockIndex(state: EditorState): number | null {
  const index = selectedImageBlockIndex(state) ?? resolvedImageBlockIndex(state);
  if (index === null) {
    return null;
  }
  const image = parseImagePayload(state.doc.child(index).attrs);
  if (image === null || isStoredSha256(image.sha256)) {
    return null;
  }
  return index;
}

/** Fill a selected empty image placeholder instead of inserting a second block. */
export function fillSelectedEmptyImage(view: EditorView, asset: StoredImageAsset): boolean {
  const index = emptyImageBlockIndex(view.state);
  if (index === null) {
    return false;
  }
  activeImageStore().put(asset);
  const tr = updateImageAt(view.state, index, {
    sha256: asset.sha256,
    width: clampImageWidthInches(defaultImageWidth(asset.pixelWidth)),
  });
  if (tr === null) {
    return false;
  }
  view.dispatch(tr);
  return true;
}

export function insertImageAssetCommand(asset: StoredImageAsset, after?: number): Command {
  const block: ImageBlock = {
    type: 'image',
    id: newBlockId(),
    sha256: asset.sha256,
    width: clampImageWidthInches(defaultImageWidth(asset.pixelWidth)),
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: '',
  };
  const blockId = block.id;
  const payload = stringifyPayload(imagePayloadFromBlock(block as never));
  const nodeType = (state: EditorState) => state.schema.nodes.structured_block.create({
    blockId,
    blockType: 'image',
    payload,
  });
  return (state, dispatch) => {
    const node = nodeType(state);
    const insertAfter = after ?? caretBlockIndex(state);
    const pos = insertImagePos(state.tr, insertAfter);
    const tr = finishStructuredBlockInsert(state.tr.insert(pos, node), pos, newBlockId).scrollIntoView();
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function applyPickedImage(image: {
  sha256: string;
  type: 'png' | 'jpeg' | 'gif' | 'webp';
  data: string;
  pixelWidth: number;
  pixelHeight: number;
  frames: number;
}): Command {
  const asset = assetFromPicked(image);
  return (state, dispatch, view) => {
    if (view !== undefined && fillSelectedEmptyImage(view, asset)) {
      return true;
    }
    activeImageStore().put(asset);
    if (canvasBlockIndexForInsert(state) !== null) {
      return insertCanvasImageAssetCommand(asset)(state, dispatch, view);
    }
    return insertImageAssetCommand(asset)(state, dispatch, view);
  };
}

function imageBlockIndexById(state: EditorState, blockId: string): number | null {
  for (let index = 0; index < state.doc.childCount; index += 1) {
    const node = state.doc.child(index);
    if (node.type.name === 'structured_block'
      && node.attrs.blockType === 'image'
      && node.attrs.blockId === blockId) {
      return index;
    }
  }
  return null;
}

/** Replace an empty image drop area with a file or pasted image, keeping the block. */
export async function fillImagePlaceholder(
  view: EditorView,
  blockId: string,
  bytes: Uint8Array,
): Promise<string | null> {
  const asset = await assetFromRawBytes(bytes);
  if (asset === null) {
    return 'That file is not a supported image (PNG, JPEG, GIF, or WebP).';
  }
  const index = imageBlockIndexById(view.state, blockId);
  if (index === null) {
    return 'The image block is no longer in the document.';
  }
  const image = parseImagePayload(view.state.doc.child(index).attrs);
  if (image === null || isStoredSha256(image.sha256)) {
    return null;
  }
  activeImageStore().put(asset);
  const tr = updateImageAt(view.state, index, {
    sha256: asset.sha256,
    width: clampImageWidthInches(defaultImageWidth(asset.pixelWidth)),
  });
  if (tr === null) {
    return 'The image could not be added.';
  }
  view.dispatch(tr);
  return null;
}

function replacementPatch(image: ImageBlock, asset: StoredImageAsset): Partial<Omit<ImageBlock, 'type' | 'id'>> {
  const old = activeImageStore().get(image.sha256);
  const sameShape = old !== undefined
    && old.pixelWidth === asset.pixelWidth
    && old.pixelHeight === asset.pixelHeight;
  return {
    sha256: asset.sha256,
    ...(sameShape ? {} : { drawing: undefined, drawingHidden: undefined }),
  };
}

/** Swap the picture in an image block, keeping its size, rotation, flips, alignment, indents and alt text. */
export function replaceImageAssetAt(view: EditorView, blockId: string, asset: StoredImageAsset): boolean {
  const index = imageBlockIndexById(view.state, blockId);
  if (index === null) {
    return false;
  }
  const image = parseImagePayload(view.state.doc.child(index).attrs);
  if (image === null) {
    return false;
  }
  activeImageStore().put(asset);
  const tr = updateImageAt(view.state, index, replacementPatch(image, asset));
  if (tr === null) {
    return false;
  }
  view.dispatch(markCloseHistoryGroup(tr));
  return true;
}

export async function replaceImageBytesAt(view: EditorView, blockId: string, bytes: Uint8Array): Promise<string | null> {
  const asset = await assetFromRawBytes(bytes);
  if (asset === null) {
    return 'That file is not a supported image (PNG, JPEG, GIF, or WebP).';
  }
  return replaceImageAssetAt(view, blockId, asset) ? null : 'The image could not be replaced.';
}

export async function insertPastedImageBytes(
  view: EditorView,
  bytes: Uint8Array,
  afterBlockIndex: number | null,
): Promise<boolean> {
  const asset = await assetFromRawBytes(bytes);
  if (asset === null) {
    return false;
  }
  if (fillSelectedEmptyImage(view, asset)) {
    return true;
  }
  activeImageStore().put(asset);
  const onCanvas = canvasBlockIndexForInsert(view.state) !== null;
  const command = onCanvas
    ? insertCanvasImageAssetCommand(asset, afterBlockIndex ?? undefined)
    : insertImageAssetCommand(asset, afterBlockIndex ?? undefined);
  return command(view.state, view.dispatch.bind(view), view);
}

export function imageAltDraftFromState(state: EditorState): { alt: string } | null {
  const image = selectedImageBlock(state);
  if (image === null) {
    return null;
  }
  return { alt: image.alt };
}

export function applyImageAltCommand(alt: string): Command {
  const cleaned = cleanAlt(alt);
  return (state, dispatch) => {
    const tr = withSelectedImage(state, (_index, image) => ({ ...image, alt: cleaned }));
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}

function rotateCommand(steps: number): Command {
  return (state, dispatch) => {
    const tr = withSelectedImage(state, (_index, image) => ({
      ...image,
      rotation: rotateQuarter(image.rotation, steps),
    }));
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}

function flipCommand(horizontal: boolean): Command {
  return (state, dispatch) => {
    const tr = withSelectedImage(state, (_index, image) => ({
      ...image,
      flipHorizontal: horizontal ? !image.flipHorizontal : image.flipHorizontal,
      flipVertical: horizontal ? image.flipVertical : !image.flipVertical,
    }));
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}

function resetImageSizeCommand(): Command {
  return (state, dispatch) => {
    const index = selectedImageBlockIndex(state);
    if (index === null) {
      return false;
    }
    const image = parseImagePayload(state.doc.child(index).attrs);
    if (image === null) {
      return false;
    }
    const asset = activeImageStore().get(image.sha256);
    const width = asset !== undefined
      ? naturalWidthInches(asset.pixelWidth)
      : defaultImageWidth(96);
    const tr = replaceImagePayload(state.tr, index, { ...image, width });
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}


export function applyImageAlignCommand(align: 'left' | 'center' | 'right'): Command {
  return (state, dispatch) => {
    const tr = withSelectedImage(state, (_index, image) => ({
      ...image,
      align: align === 'left' ? undefined : align,
    }));
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}

export function stepImageIndentCommand(deltaSteps: number): Command {
  return (state, dispatch) => {
    const tr = withSelectedImage(state, (_index, image) => {
      const current = Number(image.indents?.left ?? 0);
      const next = stepIndentInches(current, deltaSteps, INDENT_LEFT_MIN_IN, INDENT_LEFT_MAX_IN);
      if (next === current) {
        return null;
      }
      const right = Number(image.indents?.right ?? 0);
      const first = Number(image.indents?.first ?? 0);
      const hanging = Number(image.indents?.hanging ?? 0);
      const indents = next === 0 && right === 0 && first === 0 && hanging === 0
        ? undefined
        : {
            left: next,
            first,
            hanging,
            ...(right !== 0 ? { right } : {}),
          };
      return { ...image, indents };
    });
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}

export function imageLayoutMenuCommand(menuId: string): Command | null {
  if (menuId === 'format-align-left') {
    return applyImageAlignCommand('left');
  }
  if (menuId === 'format-align-center') {
    return applyImageAlignCommand('center');
  }
  if (menuId === 'format-align-right') {
    return applyImageAlignCommand('right');
  }
  if (menuId === 'format-indent-increase') {
    return stepImageIndentCommand(1);
  }
  if (menuId === 'format-indent-decrease') {
    return stepImageIndentCommand(-1);
  }
  return null;
}

export function imageMenuCommand(menuId: string): Command | null {
  switch (menuId) {
    case 'insert-image':
      return (_state, _dispatch, view) => {
        if (view === undefined) {
          return false;
        }
        runImagePick(view);
        return true;
      };
    case 'format-picture':
    case 'image-alt-text':
      return (state, _dispatch, view) => {
        if (imageAltDraftFromState(state) === null) {
          return false;
        }
        requestShellCommand(menuId, view?.dom.ownerDocument.defaultView ?? null);
        return true;
      };
    case 'image-replace':
      return (state, _dispatch, view) => {
        const index = selectedImageBlockIndex(state);
        if (index === null || !view) {
          return false;
        }
        const blockId = String(state.doc.child(index).attrs.blockId ?? '');
        runImageReplace(view, blockId);
        return true;
      };
    case 'image-rotate-left':
      return rotateCommand(-1);
    case 'image-rotate-right':
      return rotateCommand(1);
    case 'image-flip-horizontal':
      return flipCommand(true);
    case 'image-flip-vertical':
      return flipCommand(false);
    case 'image-reset-size':
      return resetImageSizeCommand();
    case 'image-draw':
      return (state, dispatch, _view) => {
        const index = resolvedImageBlockIndex(state);
        if (index === null) {
          return false;
        }
        const node = state.doc.child(index);
        const blockId = typeof node.attrs.blockId === 'string' ? node.attrs.blockId : '';
        if (blockId.length === 0) {
          return false;
        }
        const image = parseImagePayload(node.attrs);
        if (image === null) {
          return false;
        }
        const asset = activeImageStore().get(image.sha256);
        let tr = state.tr;
        if (image.drawing === undefined && asset !== undefined) {
          const patched = updateImageAt(state, index, {
            drawing: defaultImageDrawingLayer(asset.pixelWidth, asset.pixelHeight),
          });
          if (patched !== null) {
            tr = patched;
          }
        }
        setImageDrawMode(blockId);
        if (dispatch) {
          let nodePos = 0;
          for (let i = 0; i < index; i += 1) {
            nodePos += tr.doc.child(i).nodeSize;
          }
          tr = tr.setSelection(NodeSelection.create(tr.doc, nodePos)).setMeta('pointer', true);
          dispatch(tr);
        }
        return true;
      };
    case 'image-drawing-clear':
      return (state, dispatch) => {
        const tr = withSelectedImage(state, (_index, image) => {
          if (image.drawing === undefined) {
            return image;
          }
          return {
            ...image,
            drawing: { ...image.drawing, strokes: [] },
            drawingHidden: false,
          };
        });
        if (tr === null) {
          return false;
        }
        if (dispatch) {
          dispatch(markCloseHistoryGroup(tr));
        }
        return true;
      };
    case 'image-drawing-toggle':
      return (state, dispatch) => {
        const tr = withSelectedImage(state, (_index, image) => {
          if (image.drawing === undefined) {
            return null;
          }
          return {
            ...image,
            drawingHidden: image.drawingHidden !== true,
          };
        });
        if (tr === null) {
          return false;
        }
        if (dispatch) {
          dispatch(markCloseHistoryGroup(tr));
        }
        return true;
      };
    default:
      return null;
  }
}

const IMAGE_SELECTION_MENUS = new Set([
  'image-replace',
  'format-picture',
  'image-alt-text',
  'image-rotate-left',
  'image-rotate-right',
  'image-flip-horizontal',
  'image-flip-vertical',
  'image-reset-size',
  'image-draw',
  'image-drawing-clear',
  'image-drawing-toggle',
]);

export function imageCommandEnabled(state: EditorState, menuId: string): boolean {
  if (menuId === 'insert-image') {
    return true;
  }
  if (IMAGE_SELECTION_MENUS.has(menuId)) {
    return selectedImageBlockIndex(state) !== null;
  }
  return false;
}

export function imageBlockJsonFromAttrs(
  blockId: string,
  attrs: Record<string, unknown>,
): import('../../../shared/ipc/types.js').JsonObject {
  const image = parseImagePayload({ blockId, ...attrs });
  if (image === null) {
    return { type: 'image', id: blockId, sha256: '', width: 1, rotation: 0, flipHorizontal: false, flipVertical: false, alt: '' };
  }
  const block: import('../../../shared/ipc/types.js').JsonObject = {
    type: 'image',
    id: image.id,
    sha256: image.sha256,
    width: image.width,
    rotation: image.rotation,
    flipHorizontal: image.flipHorizontal,
    flipVertical: image.flipVertical,
    alt: image.alt,
  };
  if (image.drawing !== undefined) {
    block.drawing = JSON.parse(JSON.stringify(image.drawing));
  }
  if (image.drawingHidden === true) {
    block.drawingHidden = true;
  }
  return block;
}

export function createImageNode(
  schema: EditorState['schema'],
  block: import('../../../shared/ipc/types.js').JsonObject,
  blockId: string,
) {
  return schema.nodes.structured_block.create({
    blockId,
    blockType: 'image',
    payload: imagePayloadString(block),
  });
}