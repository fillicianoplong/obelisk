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
      const lines = Math.max(1, Math.round(height / ${lineHeight}));
      const lineH = height / lines;
      for (let lineIndex = 0; lineIndex < lines; lineIndex += 1) {
        units.push({
          blockIndex,
          lineIndex,
          height: lineH,
          startsBlock: lineIndex === 0,
          atomic: false,
          lineCount: lines,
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
}