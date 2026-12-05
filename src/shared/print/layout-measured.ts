import type { DocumentMessage, ExportAssets, JsonObject } from '../ipc/types.js';
import {
  ATOMIC_BLOCK_TYPES,
  PRINT_TABLE_BLOCK_MARGIN_PX,
  PRINT_TABLE_ROW_HEIGHT_PX,
  printBodyTextAreaHeight,
} from './constants.js';
import { orderedAssetSlots } from './assets.js';
import { printPageBox } from './page-box.js';
import { headerRunsHtml } from './inline-html.js';
import { paginateFlow, type FlowUnit, type PageLayout } from './pagination.js';
import { defaultPrintBlock } from './blocks/builtins.js';
import { renderPrintBlock } from './blocks/registry.js';
import type { PrintBlockContext } from './blocks/registry.js';
import type { MeasuredPrintUnit } from './measure-script.js';
import { renderFlowLineHtml } from './flow-line.js';
import { bodyColumnWidthPx, lineHeightPxForBlock, simulatedLineCount } from './wrap.js';
import { estimateBlockHeight } from './measure.js';
import { estimateTableRowHeightPx } from './table-print-measure.js';
import { flattenBlocksForPrint, printBlockAt } from './flatten-blocks.js';

export { estimatePrintPageCount, buildFlowBodyHtml } from './flow-body.js';

export interface PrintPageContent {
  page: number;
  fragments: { blockIndex: number; lineIndex: number; lineCount: number }[];
}

export interface MeasuredPrintLayout {
  pageBox: ReturnType<typeof printPageBox>;
  textAreaPx: number;
  pageCount: number;
  pages: PrintPageContent[];
  bodyHtml: string;
  usedHeightsPerPage: number[];
}

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function simulateMeasuredUnits(document: DocumentMessage): MeasuredPrintUnit[] {
  const pageBox = printPageBox(document);
  const columnWidthPx = bodyColumnWidthPx(pageBox);
  const units: MeasuredPrintUnit[] = [];
  const flatBlocks = flattenBlocksForPrint(document);
  for (let blockIndex = 0; blockIndex < flatBlocks.length; blockIndex += 1) {
    const block = flatBlocks[blockIndex]!;
    const type = typeof block.type === 'string' ? block.type : '';
    if (type === 'pageBreak') {
      units.push({ blockIndex, lineIndex: 0, height: 0, startsBlock: true, atomic: true });
      continue;
    }
    if (ATOMIC_BLOCK_TYPES.has(type)) {
      units.push({
        blockIndex,
        lineIndex: 0,
        height: estimateBlockHeight(block),
        startsBlock: true,
        atomic: true,
      });
      continue;
    }
    const lines = simulatedLineCount(block, columnWidthPx);
    const lineHeight = lineHeightPxForBlock(block);
    for (let lineIndex = 0; lineIndex < lines; lineIndex += 1) {
      units.push({
        blockIndex,
        lineIndex,
        height: lineHeight,
        startsBlock: lineIndex === 0,
        atomic: false,
        lineCount: lines,
      });
    }
  }
  return units;
}

/** Simulated flow units for page-count estimate only (row-split tables). */
export function simulatePaginatePageCountUnits(document: DocumentMessage): MeasuredPrintUnit[] {
  const pageBox = printPageBox(document);
  const columnWidthPx = bodyColumnWidthPx(pageBox);
  const units: MeasuredPrintUnit[] = [];
  const flatBlocks = flattenBlocksForPrint(document);
  const marginTop = Math.floor(PRINT_TABLE_BLOCK_MARGIN_PX / 2);
  const marginBottom = PRINT_TABLE_BLOCK_MARGIN_PX - marginTop;
  for (let blockIndex = 0; blockIndex < flatBlocks.length; blockIndex += 1) {
    const block = flatBlocks[blockIndex]!;
    const type = typeof block.type === 'string' ? block.type : '';
    if (type === 'pageBreak') {
      units.push({ blockIndex, lineIndex: 0, height: 0, startsBlock: true, atomic: true });
      continue;
    }
    if (type === 'table') {
      const tableRows = Array.isArray(block.rows) ? block.rows : [];
      const rowCount = tableRows.length > 0 ? tableRows.length : 1;
      for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
        const row = tableRows[rowIndex];
        let height = isRecord(row) ? estimateTableRowHeightPx(row) : PRINT_TABLE_ROW_HEIGHT_PX;
        if (rowIndex === 0) {
          height += marginTop;
        }
        if (rowIndex === rowCount - 1) {
          height += marginBottom;
        }
        units.push({
          blockIndex,
          lineIndex: rowIndex,
          height,
          startsBlock: rowIndex === 0,
          atomic: false,
          tableInternal: true,
          tableRowIndex: rowIndex,
        });
      }
      continue;
    }
    if (ATOMIC_BLOCK_TYPES.has(type)) {
      units.push({
        blockIndex,
        lineIndex: 0,
        height: estimateBlockHeight(block),
        startsBlock: true,
        atomic: true,
      });
      continue;
    }
    const lines = simulatedLineCount(block, columnWidthPx);
    const lineHeight = lineHeightPxForBlock(block);
    for (let lineIndex = 0; lineIndex < lines; lineIndex += 1) {
      units.push({
        blockIndex,
        lineIndex,
        height: lineHeight,
        startsBlock: lineIndex === 0,
        atomic: false,
        lineCount: lines,
      });
    }
  }
  return units;
}

export function measuredUnitsToFlow(
  document: DocumentMessage,
  measured: readonly MeasuredPrintUnit[],
): FlowUnit[] {
  return measured.map((unit, index) => {
    const block = printBlockAt(document, unit.blockIndex);
    const isBreak = isRecord(block) && block.type === 'pageBreak';
    return {
      pos: index,
      blockPos: unit.blockIndex,
      height: unit.height,
      kind: isBreak ? 'page-break' as const : 'line',
      startsBlock: unit.startsBlock,
      tableInternal: unit.tableInternal,
      tableRowIndex: unit.tableRowIndex,
    };
  });
}

function renderLineClip(
  block: JsonObject,
  lineIndex: number,
  lineCount: number,
  lineHeight: number,
  context: PrintBlockContext,
): string {
  if (lineCount <= 1) {
    return renderPrintBlock(block, context, defaultPrintBlock);
  }
  const inner = renderPrintBlock(block, context, defaultPrintBlock);
  const shift = lineIndex * lineHeight;
  return `<div class="print-line-clip" style="height:${lineHeight}px;line-height:${lineHeight}px;overflow:hidden">`
    + `<div class="print-line-shift" style="transform:translateY(-${shift}px)">${inner}</div></div>`;
}

export function buildMeasuredPrintLayout(
  document: DocumentMessage,
  assets: ExportAssets,
  measured: readonly MeasuredPrintUnit[],
): MeasuredPrintLayout {
  const pageBox = printPageBox(document);
  const columnWidthPx = bodyColumnWidthPx(pageBox);
  const textAreaPx = printBodyTextAreaHeight(pageBox.pageHeight, pageBox.marginTop, pageBox.marginBottom);
  const boxForPaginate = {
    ...pageBox,
    marginTop: 0,
    marginBottom: 0,
    pageHeight: textAreaPx,
  };
  const flowUnits = measuredUnitsToFlow(document, measured);
  const layout: PageLayout = paginateFlow(flowUnits, boxForPaginate);
  const slots = orderedAssetSlots(document);
  const context: PrintBlockContext = { assets, slots, pageCount: layout.pageCount };
  const pages: PrintPageContent[] = Array.from({ length: layout.pageCount }, (_, index) => ({
    page: index + 1,
    fragments: [],
  }));
  const usedHeightsPerPage = Array.from({ length: layout.pageCount }, () => 0);

  for (let index = 0; index < measured.length; index += 1) {
    const unit = measured[index]!;
    const pageIndex = layout.unitPage[index] ?? 0;
    usedHeightsPerPage[pageIndex] = (usedHeightsPerPage[pageIndex] ?? 0) + unit.height;
    const block = printBlockAt(document, unit.blockIndex);
    if (!isRecord(block)) {
      continue;
    }
    const type = typeof block.type === 'string' ? block.type : '';
    if (type === 'pageBreak') {
      continue;
    }
    const lineCount = unit.lineCount ?? 1;
    pages[pageIndex]?.fragments.push({
      blockIndex: unit.blockIndex,
      lineIndex: unit.lineIndex,
      lineCount,
    });
  }

  let bodyHtml = '';
  for (const slice of pages) {
    const header = headerRunsHtml(document.header, slice.page, layout.pageCount);
    const footer = headerRunsHtml(document.footer, slice.page, layout.pageCount);
    const parts: string[] = [];
    const handledBlocks = new Set<number>();
    const fragmentsByBlock = new Map<number, typeof slice.fragments>();
    for (const fragment of slice.fragments) {
      const list = fragmentsByBlock.get(fragment.blockIndex) ?? [];
      list.push(fragment);
      fragmentsByBlock.set(fragment.blockIndex, list);
    }
    for (const fragment of slice.fragments) {
      const block = printBlockAt(document, fragment.blockIndex);
      if (!isRecord(block)) {
        continue;
      }
      if (handledBlocks.has(fragment.blockIndex)) {
        continue;
      }
      handledBlocks.add(fragment.blockIndex);
      const type = typeof block.type === 'string' ? block.type : '';
      const group = fragmentsByBlock.get(fragment.blockIndex) ?? [fragment];
      const totalLinesForBlock = measured.filter((entry) => entry.blockIndex === fragment.blockIndex).length;
      const coversWholeBlock = totalLinesForBlock > 0
        && group.length === totalLinesForBlock
        && group.every((entry, index) => entry.lineIndex === index);
      if ((type === 'paragraph' || type === 'heading') && coversWholeBlock) {
        parts.push(renderPrintBlock(block, context, defaultPrintBlock));
        continue;
      }
      for (const lineFragment of group) {
        const measuredUnit = measured.find(
          (entry) => entry.blockIndex === lineFragment.blockIndex && entry.lineIndex === lineFragment.lineIndex,
        );
        const lineHeight = measuredUnit?.height ?? lineHeightPxForBlock(block);
        const flowLine = renderFlowLineHtml(
          block,
          lineFragment.lineIndex,
          lineFragment.lineCount,
          columnWidthPx,
        );
        const flowType = type === 'paragraph' || type === 'heading';
        if (flowLine !== null && flowType) {
          parts.push(flowLine);
          continue;
        }
        if (flowLine !== null && (lineFragment.lineCount > 1 || lineFragment.lineIndex > 0)) {
          parts.push(flowLine);
          continue;
        }
        const needsClip = lineFragment.lineCount > 1 || lineFragment.lineIndex > 0;
        if (needsClip) {
          const lines = Math.max(lineFragment.lineCount, lineFragment.lineIndex + 1);
          parts.push(renderLineClip(block, lineFragment.lineIndex, lines, lineHeight, context));
        } else {
          parts.push(renderPrintBlock(block, context, defaultPrintBlock));
        }
      }
    }
    bodyHtml += `<section class="print-page" data-page="${slice.page}">`;
    bodyHtml += `<header class="print-page-header">${header}</header>`;
    bodyHtml += `<main class="print-page-body">${parts.join('\n')}</main>`;
    bodyHtml += `<footer class="print-page-footer">${footer}</footer>`;
    bodyHtml += '</section>';
  }

  return {
    pageBox,
    textAreaPx,
    pageCount: layout.pageCount,
    pages,
    bodyHtml,
    usedHeightsPerPage,
  };
}