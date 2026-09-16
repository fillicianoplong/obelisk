import type { JsonObject } from '../ipc/types.js';
import { escapeHtml } from './escape.js';
import { plainTextFromBlock, wrapCharsForColumn, wrapPlainText } from './wrap.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function alignAttr(block: JsonObject): string {
  const align = typeof block.align === 'string' ? block.align : 'left';
  return ` data-align="${escapeHtml(align)}"`;
}

function flowClasses(lineIndex: number, lineCount: number): string {
  const isLast = lineIndex >= lineCount - 1;
  if (lineIndex === 0) {
    return isLast ? 'print-flow-first print-flow-end' : 'print-flow-first';
  }
  return isLast ? 'print-flow-line print-flow-end' : 'print-flow-line';
}

/** One wrapped line of body text for pagination without clipped duplicate content. */
export function renderFlowLineHtml(
  block: JsonObject,
  lineIndex: number,
  lineCount: number,
  columnWidthPx: number,
): string | null {
  if (!isRecord(block)) {
    return null;
  }
  const type = typeof block.type === 'string' ? block.type : '';
  if (type !== 'paragraph' && type !== 'heading') {
    return null;
  }
  const maxChars = type === 'heading'
    ? Math.max(16, Math.floor(wrapCharsForColumn(columnWidthPx) * 0.75))
    : wrapCharsForColumn(columnWidthPx);
  const lines = wrapPlainText(plainTextFromBlock(block), maxChars);
  const text = lines[lineIndex];
  if (text === undefined) {
    return null;
  }
  const klass = flowClasses(lineIndex, Math.max(lineCount, lines.length));
  if (type === 'heading') {
    const level = typeof block.level === 'number'
      ? Math.min(6, Math.max(1, Math.floor(block.level)))
      : 1;
    return `<h${level} class="${klass} print-heading">${escapeHtml(text)}</h${level}>`;
  }
  return `<p class="${klass}"${alignAttr(block)}>${escapeHtml(text)}</p>`;
}