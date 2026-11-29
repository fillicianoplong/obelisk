import type { DocumentMessage, ExportAssets } from '../ipc/types.js';
import { printPageBox } from './page-box.js';
import { printStyles } from './styles.js';
import { printBodyTextAreaHeight } from './constants.js';
import { buildFlowBodyHtml, estimatePrintPageCount } from './flow-body.js';

export interface PrintHtmlDocument {
  html: string;
  pageCount: number;
  pageBox: ReturnType<typeof printPageBox>;
  textAreaPx: number;
  usedHeightsPerPage: number[];
}

export function buildPrintHtmlDocument(
  document: DocumentMessage,
  assets: ExportAssets,
  extraCss = '',
): PrintHtmlDocument {
  const pageBox = printPageBox(document);
  const pageCount = estimatePrintPageCount(document);
  const textAreaPx = printBodyTextAreaHeight(pageBox.pageHeight, pageBox.marginTop, pageBox.marginBottom);
  const bodyHtml = buildFlowBodyHtml(document, assets, pageCount);
  const css = printStyles(pageBox, extraCss);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="color-scheme" content="light only" />
<title>Obelisk print</title>
<style>${css}</style>
</head>
<body class="print-sheet">
<main class="print-flow-body">
${bodyHtml}
</main>
</body>
</html>`;
  return {
    html,
    pageCount,
    pageBox,
    textAreaPx,
    usedHeightsPerPage: [],
  };
}

/** Single-column measure page for DOM line heights (optional diagnostics). */
export function buildPrintMeasureHtml(document: DocumentMessage, assets: ExportAssets, extraCss = ''): string {
  const built = buildPrintHtmlDocument(document, assets, extraCss);
  const pageBox = printPageBox(document);
  const width = Math.round(pageBox.pageWidth - pageBox.marginLeft - pageBox.marginRight);
  const body = built.html.match(/<main class="print-flow-body">([\s\S]*?)<\/main>/)?.[1] ?? '';
  return built.html.replace(
    /<main class="print-flow-body">[\s\S]*?<\/main>/,
    `<div id="print-measure" style="width:${width}px;font-size:12pt;line-height:1.5">${body}</div>`,
  );
}