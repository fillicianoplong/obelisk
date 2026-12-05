import { PRINT_LINE_HEIGHT_PX } from './constants.js';

// Injected into the print BrowserWindow after the measure layout loads.
export function printMeasurePageScript(): string {
  const lineHeight = PRINT_LINE_HEIGHT_PX;
  return `(() => {
    const host = document.getElementById('print-measure');
    if (!host) {
      return { units: [], lineHeight: ${lineHeight} };
    }
    const atomic = new Set(${JSON.stringify([...['table', 'list', 'image', 'diagram', 'drawing', 'signature', 'formula', 'equation', 'divider', 'code']])});
    const units = [];
    const nodes = host.querySelectorAll('[data-block-index]');
    nodes.forEach((el) => {
      const blockIndex = Number(el.getAttribute('data-block-index'));
      const type = el.getAttribute('data-block-type') ?? '';
      const rect = el.getBoundingClientRect();
      const height = Math.max(0, rect.height);
      if (atomic.has(type) || el.getAttribute('data-atomic') === 'true') {
        units.push({ blockIndex, lineIndex: 0, height, startsBlock: true, atomic: true });
        return;
      }
      const rects = [...el.getClientRects()].filter((r) => r.width > 1 && r.height > 0.5);
      const tops = [...new Set(rects.map((r) => Math.round(r.top)))].sort((a, b) => a - b);
      const lineTops = tops.length > 0 ? tops : [Math.round(rect.top)];
      const lineCount = lineTops.length;
      for (let lineIndex = 0; lineIndex < lineCount; lineIndex += 1) {
        const top = lineTops[lineIndex];
        const rowRects = rects.filter((r) => Math.round(r.top) === top);
        const lineH = rowRects.length > 0
          ? Math.max(...rowRects.map((r) => r.height))
          : (height / lineCount);
        units.push({
          blockIndex,
          lineIndex,
          height: lineH,
          startsBlock: lineIndex === 0,
          atomic: false,
          lineCount,
        });
      }
    });
    return { units, lineHeight: ${lineHeight} };
  })()`;
}

export interface MeasuredPrintUnit {
  blockIndex: number;
  lineIndex: number;
  height: number;
  startsBlock: boolean;
  atomic: boolean;
  lineCount?: number;
  /** Table body row: paginate inside the block like the editor pages view. */
  tableInternal?: boolean;
  tableRowIndex?: number;
}