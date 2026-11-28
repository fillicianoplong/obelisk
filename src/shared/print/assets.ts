import type { DocumentMessage, ExportAssets, JsonObject } from '../ipc/types.js';

const IMAGE_LIKE = new Set(['image', 'diagram', 'drawing', 'signature']);
const FORMULA_LIKE = new Set(['formula', 'equation']);

export interface OrderedAssetSlots {
  imageIndices: Map<string, number>;
  formulaIndices: Map<string, number>;
}

export function orderedAssetSlots(document: DocumentMessage): OrderedAssetSlots {
  const imageIndices = new Map<string, number>();
  const formulaIndices = new Map<string, number>();
  let imageSlot = 0;
  let formulaSlot = 0;
  for (const block of document.blocks) {
    if (!isRecord(block) || typeof block.id !== 'string') {
      continue;
    }
    const type = typeof block.type === 'string' ? block.type : '';
    if (IMAGE_LIKE.has(type)) {
      imageIndices.set(block.id, imageSlot);
      imageSlot += 1;
    }
    if (FORMULA_LIKE.has(type)) {
      formulaIndices.set(block.id, formulaSlot);
      formulaSlot += 1;
    }
  }
  return { imageIndices, formulaIndices };
}

export function firstFramePngForBlock(
  block: JsonObject,
  slots: OrderedAssetSlots,
  assets: ExportAssets,
): string | null {
  if (typeof block.id !== 'string') {
    return null;
  }
  const index = slots.imageIndices.get(block.id);
  if (index === undefined) {
    return null;
  }
  const value = assets.firstFramePngs[index];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function formulaAssetsForBlock(
  block: JsonObject,
  slots: OrderedAssetSlots,
  assets: ExportAssets,
): { mathml: string | null; png: string | null } {
  if (typeof block.id !== 'string') {
    return { mathml: null, png: null };
  }
  const index = slots.formulaIndices.get(block.id);
  if (index === undefined) {
    return { mathml: null, png: null };
  }
  const mathml = assets.mathml[index];
  const png = assets.formulaPngs[index];
  return {
    mathml: typeof mathml === 'string' && mathml.length > 0 ? mathml : null,
    png: typeof png === 'string' && png.length > 0 ? png : null,
  };
}

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}