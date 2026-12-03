import type { Command, EditorState, Transaction } from 'prosemirror-state';
import type { JsonObject } from '../../../shared/ipc/types.js';
import type { CanvasBlockBody, CanvasObjectKind } from '../../../shared/canvas/model.js';
import { emptyDiagramCanvas } from '../../../shared/diagram/shape-model.js';
import { caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { newBlockId } from '../../editor/block-id.js';
import { finishStructuredBlockInsert } from '../../editor/structured-block-trailing.js';
import { parsePayload, stringifyPayload } from '../structured/payload.js';
import { blockStartPos } from '../table/position.js';
import { defaultCanvasBody, canvasPayloadFromBlock } from './document.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../shared/drawing/pad-size.js';
import { DEFAULT_SIGNATURE_WIDTH } from '../signature/document.js';
import { layoutFieldsToJson, structuredAlignFromRecord, structuredIndentsFromRecord } from '../structured/block-layout-payload.js';
import { parseCanvasPayload } from './document.js';
import { NodeSelection } from 'prosemirror-state';
import type { StoredImageAsset } from '../image/assets.js';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import { addCanvasObject } from './stage.js';

function insertAfterIndex(tr: Transaction, after: number | undefined): number {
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

export function canvasBodyForKind(kind: CanvasObjectKind, width = DEFAULT_DRAWING_WIDTH): CanvasBlockBody {
  const base = defaultCanvasBody(width, Math.round(width * 0.45));
  const id = newBlockId();
  if (kind === 'ink') {
    return base;
  }
  if (kind === 'diagram') {
    const canvas = emptyDiagramCanvas();
    return {
      ...base,
      objects: [{
        kind: 'diagram',
        id,
        x: 0,
        y: 0,
        width: canvas.width,
        height: canvas.height,
        canvas,
      }],
    };
  }
  if (kind === 'image') {
    return {
      ...base,
      objects: [{
        kind: 'image',
        id,
        x: 0,
        y: 0,
        width,
        height: Math.round(width * 0.45),
        sha256: '',
        alt: '',
      }],
    };
  }
  return {
    ...base,
    objects: [{
      kind: 'signature',
      id,
      x: 0,
      y: 0,
      width: DEFAULT_SIGNATURE_WIDTH * 96,
      height: Math.round(DEFAULT_SIGNATURE_WIDTH * 96 * 0.35),
      sha256: '',
    }],
  };
}

export function createCanvasNode(
  schema: EditorState['schema'],
  body: CanvasBlockBody,
  blockId: string,
) {
  const payload = stringifyPayload(canvasPayloadFromBlock(body as unknown as JsonObject));
  return schema.nodes.structured_block.create({
    blockId,
    blockType: 'canvas',
    payload,
  });
}

const CANVAS_MENU_INSERT_IDS = new Set([
  'insert-canvas',
  'insert-drawing',
  'insert-diagram',
  'insert-image',
  'insert-signature',
]);

export function canvasMenuCommand(menuId: string): Command | null {
  if (CANVAS_MENU_INSERT_IDS.has(menuId)) {
    return insertCanvasCommand('ink');
  }
  return null;
}

export function canvasCommandEnabled(state: EditorState, menuId: string): boolean {
  if (CANVAS_MENU_INSERT_IDS.has(menuId)) {
    return insertCanvasCommand('ink')(state);
  }
  return false;
}

export function insertCanvasCommand(kind: CanvasObjectKind = 'ink'): Command {
  return (state, dispatch) => {
    const blockId = newBlockId();
    const body = canvasBodyForKind(kind);
    const node = createCanvasNode(state.schema, body, blockId);
    const after = caretBlockIndex(state);
    const pos = insertAfterIndex(state.tr, after);
    const tr = finishStructuredBlockInsert(state.tr.insert(pos, node), pos, newBlockId);
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function canvasBlockJsonFromAttrs(blockId: string, attrs: Record<string, unknown>): JsonObject {
  const body = parseCanvasPayload({ ...attrs, blockId });
  const json: JsonObject = {
    type: 'canvas',
    id: blockId,
    width: body?.width ?? DEFAULT_DRAWING_WIDTH,
    height: body?.height ?? DEFAULT_DRAWING_HEIGHT,
    grid: {
      size: body?.grid.size ?? 8,
      visible: body?.grid.visible ?? false,
      snap: body?.grid.snap ?? true,
    },
    objects: JSON.parse(JSON.stringify(body?.objects ?? [])) as JsonObject[],
  };
  const payload = parsePayload(attrs.payload);
  const merged = payload ?? {};
  Object.assign(json, layoutFieldsToJson(
    structuredAlignFromRecord(merged),
    structuredIndentsFromRecord(merged),
  ));
  return json;
}

export function selectedCanvasBlockIndex(state: EditorState): number | null {
  const { selection } = state;
  if (selection instanceof NodeSelection && selection.node.type.name === 'structured_block'
    && selection.node.attrs.blockType === 'canvas') {
    return selection.$from.index(0);
  }
  const index = caretBlockIndex(state);
  if (index < 0 || index >= state.doc.childCount) {
    return null;
  }
  const node = state.doc.child(index);
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'canvas') {
    return index;
  }
  return null;
}

export function insertCanvasImageAssetCommand(asset: StoredImageAsset, after?: number): Command {
  return (state, dispatch) => {
    const blockIndex = selectedCanvasBlockIndex(state);
    const blockId = newBlockId();
    const imageObject = {
      kind: 'image' as const,
      id: newBlockId(),
      x: 0,
      y: 0,
      width: Math.min(800, Math.max(120, Math.round(asset.pixelWidth))),
      height: Math.min(800, Math.max(80, Math.round(asset.pixelHeight))),
      sha256: asset.sha256,
      alt: '',
    };
    if (blockIndex === null) {
      const body = canvasBodyForKind('image');
      body.objects = [imageObject];
      const node = createCanvasNode(state.schema, body, blockId);
      const pos = insertAfterIndex(state.tr, after ?? caretBlockIndex(state));
      const tr = finishStructuredBlockInsert(state.tr.insert(pos, node), pos, newBlockId);
      if (dispatch) {
        dispatch(tr);
      }
      return true;
    }
    const attrs = state.doc.child(blockIndex).attrs;
    const body = parseCanvasPayload(attrs);
    if (body === null) {
      return false;
    }
    const next = addCanvasObject(body, imageObject);
    const tr = replaceCanvasPayload(state.tr, blockIndex, next);
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function applyCanvasSignatureAssetCommand(asset: StoredImageAsset): Command {
  return (state, dispatch) => {
    const blockIndex = selectedCanvasBlockIndex(state);
    if (blockIndex === null) {
      return false;
    }
    const body = parseCanvasPayload(state.doc.child(blockIndex).attrs);
    if (body === null) {
      return false;
    }
    let pendingId: string | null = null;
    for (const object of body.objects) {
      if (object.kind === 'signature' && !isStoredSha256(object.sha256)) {
        pendingId = object.id;
        break;
      }
    }
    const targetId = pendingId
      ?? body.objects.find((object) => object.kind === 'signature')?.id
      ?? null;
    if (targetId === null) {
      return false;
    }
    const objects = body.objects.map((object) => (
      object.kind === 'signature' && object.id === targetId
        ? { ...object, sha256: asset.sha256 }
        : object
    ));
    const tr = replaceCanvasPayload(state.tr, blockIndex, { ...body, objects });
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function replaceCanvasPayload(tr: Transaction, blockIndex: number, body: CanvasBlockBody): Transaction {
  const pos = blockStartPos(tr.doc, blockIndex);
  const node = tr.doc.child(blockIndex);
  const payload = stringifyPayload(canvasPayloadFromBlock(body as unknown as JsonObject));
  return tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    payload,
  });
}