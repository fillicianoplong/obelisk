import type { JsonObject } from '../ipc/types.js';
import { PRINT_LINE_HEIGHT_PX } from './constants.js';
import type { PageBox } from './pagination.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function plainTextFromBlock(block: JsonObject): string {
  if (typeof block.text === 'string') {
    return block.text;
  }
  if (!Array.isArray(block.content)) {
    return '';
  }
  let text = '';
  for (const part of block.content) {
    if (isRecord(part) && typeof part.text === 'string') {
      text += part.text;
    }
  }
  return text;
}

export function bodyColumnWidthPx(box: PageBox): number {
  return Math.max(1, Math.round(box.pageWidth - box.marginLeft - box.marginRight));
}

export function wrapCharsForColumn(columnWidthPx: number): number {
  // Approximate average glyph width for 12pt Liberation Serif at 96dpi.
  return Math.max(16, Math.floor(columnWidthPx / 6));
}

export function wrapPlainText(text: string, maxChars = 62): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  if (words.length === 0 || words[0] === '') {
    return [''];
  }
  const lines: string[] = [];
  let current = words[0] ?? '';
  for (let index = 1; index < words.length; index += 1) {
    const next = `${current} ${words[index]}`;
    if (next.length > maxChars) {
      lines.push(current);
      current = words[index] ?? '';
    } else {
      current = next;
    }
  }
  lines.push(current);
  return lines;
}

export function simulatedLineCount(block: JsonObject, columnWidthPx: number): number {
  const maxChars = wrapCharsForColumn(columnWidthPx);
  const type = typeof block.type === 'string' ? block.type : '';
  if (type === 'heading') {
    const headingChars = Math.max(16, Math.floor(maxChars * 0.75));
    return Math.max(1, wrapPlainText(plainTextFromBlock(block), headingChars).length);
  }
  if (type === 'list') {
    const items = Array.isArray(block.items) ? block.items : [];
    return Math.max(1, items.reduce<number>((sum, item) => {
      if (!isRecord(item)) {
        return sum + 1;
      }
      return sum + Math.max(1, wrapPlainText(plainTextFromBlock(item), maxChars).length);
    }, 0));
  }
  if (type === 'code') {
    const text = typeof block.text === 'string' ? block.text : '';
    return Math.max(1, text.split('\n').length);
  }
  return Math.max(1, wrapPlainText(plainTextFromBlock(block), maxChars).length);
}

export function lineHeightPxForBlock(block: JsonObject): number {
  const type = typeof block.type === 'string' ? block.type : '';
  if (type === 'heading') {
    const level = typeof block.level === 'number' ? block.level : 1;
    return PRINT_LINE_HEIGHT_PX + Math.max(0, 4 - level) * 2;
  }
  return PRINT_LINE_HEIGHT_PX;
}