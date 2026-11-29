import type { JsonObject } from '../../ipc/types.js';
import type { OrderedAssetSlots } from '../assets.js';
import type { ExportAssets } from '../../ipc/types.js';

export interface PrintBlockContext {
  assets: ExportAssets;
  slots: OrderedAssetSlots;
  pageCount: number;
}

export type PrintBlockRenderer = (block: JsonObject, context: PrintBlockContext) => string;

const renderers = new Map<string, PrintBlockRenderer>();

export function registerPrintBlockRenderer(type: string, renderer: PrintBlockRenderer): void {
  renderers.set(type, renderer);
}

export function printBlockRenderer(type: string): PrintBlockRenderer | undefined {
  return renderers.get(type);
}

export function renderPrintBlock(
  block: JsonObject,
  context: PrintBlockContext,
  fallback: PrintBlockRenderer,
): string {
  const type = typeof block.type === 'string' ? block.type : '';
  const renderer = renderers.get(type) ?? fallback;
  return renderer(block, context);
}