import type { DocumentMessage, ExportAssets, JsonObject } from '../ipc/types.js';
import { registerBuiltinPrintBlockRenderers } from './blocks/builtins.js';
import {
  buildMeasuredPrintLayout,
  simulateMeasuredUnits,
} from './layout-measured.js';
import type { MeasuredPrintUnit } from './measure-script.js';
import { ATOMIC_BLOCK_TYPES } from './constants.js';
import { orderedAssetSlots } from './assets.js';
import { printPageBox } from './page-box.js';
import { defaultPrintBlock } from './blocks/builtins.js';
import { renderPrintBlock } from './blocks/registry.js';
import { printStyles } from './styles.js';

let builtinsReady = false;

function ensureBuiltins(): void {
  if (builtinsReady) {
    return;
  }
  registerBuiltinPrintBlockRenderers();
  builtinsReady = true;
}

export interface PrintHtmlDocument {
  html: string;
  pageCount: number;
  pageBox: ReturnType<typeof printPageBox>;
  textAreaPx: number;
  usedHeightsPerPage: number[];
}

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function wrapMeasureBlock(html: string, blockIndex: number, blockType: string, atomic: boolean): string {
  return `<div class="print-measure-block" data-block-index="${blockIndex}" data-block-type="${blockType}" data-atomic="${atomic ? 'true' : 'false'}">${html}</div>`;
}

export function buildPrintMeasureHtml(document: DocumentMessage, assets: ExportAssets, extraCss = ''): string {
  ensureBuiltins();
  const pageBox = printPageBox(document);
  const width = Math.round(pageBox.pageWidth - pageBox.marginLeft - pageBox.marginRight);
  const slots = orderedAssetSlots(document);
  const context = { assets, slots, pageCount: 1 };
  const parts: string[] = [];
  for (let blockIndex = 0; blockIndex < document.blocks.length; blockIndex += 1) {
    const block = document.blocks[blockIndex];
    if (!isRecord(block)) {
      continue;
    }
    const type = typeof block.type === 'string' ? block.type : '';
    const html = renderPrintBlock(block, context, defaultPrintBlock);
    if (html.length === 0) {
      continue;
    }
    const atomic = ATOMIC_BLOCK_TYPES.has(type) || type === 'list';
    parts.push(wrapMeasureBlock(html, blockIndex, type, atomic));
  }
  const css = printStyles(pageBox, extraCss);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="color-scheme" content="light only" />
<title>Obelisk measure</title>
<style>${css}
#print-measure { width: ${width}px; font-size: 12pt; line-height: 1.5; }
</style>
</head>
<body class="print-sheet">
<div id="print-measure">${parts.join('\n')}</div>
</body>
</html>`;
}

export function buildPrintHtmlFromMeasured(
  document: DocumentMessage,
  assets: ExportAssets,
  measured: readonly MeasuredPrintUnit[],
  extraCss = '',
): PrintHtmlDocument {
  ensureBuiltins();
  const layout = buildMeasuredPrintLayout(document, assets, measured);
  const css = printStyles(layout.pageBox, extraCss);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="color-scheme" content="light only" />
<title>Obelisk print</title>
<style>${css}</style>
</head>
<body class="print-sheet">
${layout.bodyHtml}
</body>
</html>`;
  return {
    html,
    pageCount: layout.pageCount,
    pageBox: layout.pageBox,
    textAreaPx: layout.textAreaPx,
    usedHeightsPerPage: layout.usedHeightsPerPage,
  };
}

export function buildPrintHtmlDocument(document: DocumentMessage, assets: ExportAssets): PrintHtmlDocument {
  const measured = simulateMeasuredUnits(document);
  return buildPrintHtmlFromMeasured(document, assets, measured);
}