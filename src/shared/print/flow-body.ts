import type { DocumentMessage, ExportAssets } from '../ipc/types.js';
import { registerBuiltinPrintBlockRenderers } from './blocks/builtins.js';
import { defaultPrintBlock } from './blocks/builtins.js';
import { renderPrintBlock } from './blocks/registry.js';
import { orderedAssetSlots } from './assets.js';
import { flattenBlocksForPrint } from './flatten-blocks.js';
import { measuredUnitsToFlow, simulatePaginatePageCountUnits } from './layout-measured.js';
import { paginateFlow } from './pagination.js';
import { printPageBox } from './page-box.js';
import { printBodyTextAreaHeight } from './constants.js';

let builtinsReady = false;

function ensureBuiltins(): void {
  if (builtinsReady) {
    return;
  }
  registerBuiltinPrintBlockRenderers();
  builtinsReady = true;
}

/** Rough page count for UI; Chromium paginates the flowing body at export time. */
export function estimatePrintPageCount(document: DocumentMessage): number {
  const pageBox = printPageBox(document);
  const textAreaPx = printBodyTextAreaHeight(pageBox.pageHeight, pageBox.marginTop, pageBox.marginBottom);
  const boxForPaginate = {
    ...pageBox,
    marginTop: 0,
    marginBottom: 0,
    pageHeight: textAreaPx,
  };
  const measured = simulatePaginatePageCountUnits(document);
  const flowUnits = measuredUnitsToFlow(document, measured);
  return paginateFlow(flowUnits, boxForPaginate).pageCount;
}

export function buildFlowBodyHtml(document: DocumentMessage, assets: ExportAssets, pageCount: number): string {
  ensureBuiltins();
  const slots = orderedAssetSlots(document);
  const context = { assets, slots, pageCount };
  const parts: string[] = [];
  for (const raw of flattenBlocksForPrint(document)) {
    const html = renderPrintBlock(raw, context, defaultPrintBlock);
    if (html.length > 0) {
      parts.push(html);
    }
  }
  return parts.join('\n');
}