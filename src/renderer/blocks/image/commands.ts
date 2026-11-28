import type { Command, EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { ImageBlock } from '../../../shared/schema/types.js';
import { caretBlockIndex } from '../../editor/block-handle-plugin.js';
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
import { imagePayloadFromBlock, imagePayloadString, parseImagePayload } from './document.js';
import { clampImageWidthInches, naturalWidthInches } from './layout.js';
import { runImagePick } from './pick.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import { selectedImageBlock, selectedImageBlockIndex } from './selection.js';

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
  return tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    blockId: image.id,
    blockType: 'image',
    payload,
  });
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
  const index = selectedImageBlockIndex(state);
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

export function insertImageAssetCommand(asset: StoredImageAsset, after?: number): Command {
  const block: ImageBlock = {
    type: 'image',
    id: newBlockId(),
    sha256: asset.sha256,
    width: defaultImageWidth(asset.pixelWidth),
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
    const tr = state.tr.insert(insertImagePos(state.tr, insertAfter), node);
    if (dispatch) {
      dispatch(tr.scrollIntoView());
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
  activeImageStore().put(asset);
  return insertImageAssetCommand(asset);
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
  activeImageStore().put(asset);
  const command = insertImageAssetCommand(asset, afterBlockIndex ?? undefined);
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

export function imageMenuCommand(menuId: string): Command | null {
  switch (menuId) {
    case 'insert-image':
      return (_state, _dispatch, view) => {
        if (!view) {
          return true;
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
    default:
      return null;
  }
}

const IMAGE_SELECTION_MENUS = new Set([
  'format-picture',
  'image-alt-text',
  'image-rotate-left',
  'image-rotate-right',
  'image-flip-horizontal',
  'image-flip-vertical',
  'image-reset-size',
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
  const payload = attrs.payload;
  let merged: Record<string, unknown> = {};
  if (typeof payload === 'string' && payload.length > 0) {
    try {
      const parsed = JSON.parse(payload) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        merged = parsed;
      }
    } catch {
      merged = {};
    }
  }
  const rotation = merged.rotation;
  const normalizedRotation = rotation === 90 || rotation === 180 || rotation === 270 ? rotation : 0;
  return {
    type: 'image',
    id: blockId,
    sha256: typeof merged.sha256 === 'string' ? merged.sha256 : '',
    width: typeof merged.width === 'number' ? merged.width : 1,
    rotation: normalizedRotation,
    flipHorizontal: merged.flipHorizontal === true,
    flipVertical: merged.flipVertical === true,
    alt: typeof merged.alt === 'string' ? merged.alt : '',
  };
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