import type { Command, EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { JsonObject } from '../../../shared/ipc/types.js';
import type { CanvasBlockBody } from '../../../shared/canvas/model.js';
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
import { addCanvasObject, canvasImageObject, canvasSignatureObject, visibleCanvasCenter, type CanvasPoint } from './placement.js';
import { canvasObjectSelection, clearArmedCanvas, peekArmedCanvas } from './selection.js';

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

export function canvasBodyForKind(kind: 'image' | 'signature' | 'scene' = 'scene', width = DEFAULT_DRAWING_WIDTH): CanvasBlockBody {
  const base = defaultCanvasBody(width, Math.round(width * 0.45));
  const id = newBlockId();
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
  if (kind === 'signature') {
    return {
      ...base,
      objects: [{
        kind: 'signature',
        id,
        x: 0,
        y: 0,
        width: Math.round(DEFAULT_SIGNATURE_WIDTH * 96),
        height: Math.round(DEFAULT_SIGNATURE_WIDTH * 96 * 0.35),
        sha256: '',
      }],
    };
  }
  return base;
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
  'insert-signature',
]);

export function canvasMenuCommand(menuId: string): Command | null {
  if (CANVAS_MENU_INSERT_IDS.has(menuId)) {
    return insertCanvasCommand();
  }
  return null;
}

export function canvasCommandEnabled(state: EditorState, menuId: string): boolean {
  if (CANVAS_MENU_INSERT_IDS.has(menuId)) {
    return insertCanvasCommand()(state);
  }
  return false;
}

export function insertCanvasCommand(): Command {
  return (state, dispatch) => {
    const blockId = newBlockId();
    const body = canvasBodyForKind('scene');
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
    width: Math.round(body?.width ?? DEFAULT_DRAWING_WIDTH),
    height: Math.round(body?.height ?? DEFAULT_DRAWING_HEIGHT),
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

function canvasIndexByBlockId(state: EditorState, blockId: string): number | null {
  for (let index = 0; index < state.doc.childCount; index += 1) {
    const node = state.doc.child(index);
    if (node.type.name === 'structured_block'
      && node.attrs.blockType === 'canvas'
      && node.attrs.blockId === blockId) {
      return index;
    }
  }
  return null;
}

/** The selected canvas, or the one whose toolbar button opened the dialog. */
export function canvasBlockIndexForInsert(state: EditorState, consume = false): number | null {
  const selected = selectedCanvasBlockIndex(state);
  if (selected !== null) {
    if (consume) {
      clearArmedCanvas();
    }
    return selected;
  }
  const armed = peekArmedCanvas();
  if (armed === null) {
    return null;
  }
  const index = canvasIndexByBlockId(state, armed);
  if (index !== null && consume) {
    clearArmedCanvas();
  }
  return index;
}

function canvasCenter(canvas: { width: number; height: number }): CanvasPoint {
  return { x: canvas.width / 2, y: canvas.height / 2 };
}

/** Centre of the selected canvas that is inside the page scroller. */
export function canvasViewportCenter(view: EditorView, blockIndex: number, canvas: { width: number; height: number }): CanvasPoint {
  const pos = blockStartPos(view.state.doc, blockIndex);
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) {
    return canvasCenter(canvas);
  }
  const stage = dom.querySelector('.canvas-objects-stage');
  const scroller = stage?.closest('.page-region');
  if (!(stage instanceof HTMLElement) || !(scroller instanceof HTMLElement)) {
    return canvasCenter(canvas);
  }
  const stageRect = stage.getBoundingClientRect();
  const viewRect = scroller.getBoundingClientRect();
  return visibleCanvasCenter(stageRect, viewRect, canvas);
}

export function insertCanvasImageAssetCommand(
  asset: StoredImageAsset,
  after?: number,
  at?: CanvasPoint,
): Command {
  return (state, dispatch) => {
    const blockIndex = canvasBlockIndexForInsert(state, true);
    if (blockIndex === null) {
      const body = canvasBodyForKind('scene');
      const imageObject = canvasImageObject(body, asset, at);
      const node = createCanvasNode(state.schema, { ...body, objects: [imageObject] }, newBlockId());
      const pos = insertAfterIndex(state.tr, after ?? caretBlockIndex(state));
      const tr = finishStructuredBlockInsert(state.tr.insert(pos, node), pos, newBlockId);
      if (dispatch) {
        dispatch(tr);
      }
      return true;
    }
    const body = parseCanvasPayload(state.doc.child(blockIndex).attrs);
    if (body === null) {
      return false;
    }
    const imageObject = canvasImageObject(body, asset, at);
    const next = at === undefined ? addCanvasObject(body, imageObject) : {
      ...body,
      objects: [...body.objects, imageObject],
    };
    const tr = replaceCanvasPayload(state.tr, blockIndex, {
      width: next.width,
      height: next.height,
      grid: body.grid,
      objects: next.objects,
    });
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function applyCanvasSignatureAssetCommand(asset: StoredImageAsset): Command {
  return (state, dispatch, view) => {
    const blockIndex = canvasBlockIndexForInsert(state, true);
    if (blockIndex === null) {
      return false;
    }
    const body = parseCanvasPayload(state.doc.child(blockIndex).attrs);
    if (body === null) {
      return false;
    }
    const selected = new Set(canvasObjectSelection(body.id));
    const target = body.objects.find((object) => object.kind === 'signature' && selected.has(object.id));
    const center = view === undefined ? canvasCenter(body) : canvasViewportCenter(view, blockIndex, body);
    let objects = body.objects;
    if (target !== undefined) {
      objects = body.objects.map((object) => (
        object.kind === 'signature' && object.id === target.id
          ? { ...object, sha256: asset.sha256 }
          : object
      ));
    } else {
      const created = canvasSignatureObject(body, asset, center);
      const pending = body.objects.find((object) => object.kind === 'signature' && !isStoredSha256(object.sha256));
      objects = pending === undefined
        ? [...body.objects, created]
        : body.objects.map((object) => (
          object.kind === 'signature' && object.id === pending.id
            ? { ...created, id: pending.id }
            : object
        ));
    }
    const tr = replaceCanvasPayload(state.tr, blockIndex, {
      ...body,
      width: body.width,
      height: body.height,
      objects,
    });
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