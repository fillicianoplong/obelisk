import type { JsonObject } from '../ipc/types.js';
import { PRINT_LINE_HEIGHT_PX, PRINT_TABLE_BLOCK_MARGIN_PX, PRINT_TABLE_ROW_HEIGHT_PX } from './constants.js';
import { CSS_PX_PER_INCH } from './pagination.js';

const LINE_HEIGHT_PX = PRINT_LINE_HEIGHT_PX;
const TEXT_WIDTH_CHARS = 48;

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function textLength(block: JsonObject): number {
  if (typeof block.text === 'string') {
    return block.text.length;
  }
  if (!Array.isArray(block.content)) {
    return 0;
  }
  let length = 0;
  for (const part of block.content) {
    if (isRecord(part) && typeof part.text === 'string') {
      length += part.text.length;
    }
  }
  return length;
}

export function estimateBlockHeight(block: JsonObject): number {
  const type = typeof block.type === 'string' ? block.type : '';
  switch (type) {
    case 'pageBreak':
      return 0;
    case 'divider':
      return 12;
    case 'heading': {
      const level = typeof block.level === 'number' ? block.level : 1;
      const lines = Math.max(1, Math.ceil(textLength(block) / TEXT_WIDTH_CHARS));
      return lines * LINE_HEIGHT_PX * (1 + (7 - level) * 0.1) + 12;
    }
    case 'list': {
      const items = Array.isArray(block.items) ? block.items.length : 1;
      return items * LINE_HEIGHT_PX + 8;
    }
    case 'code': {
      const text = typeof block.text === 'string' ? block.text : '';
      const lines = Math.max(1, text.split('\n').length);
      return lines * LINE_HEIGHT_PX + 16;
    }
    case 'table': {
      const rows = Array.isArray(block.rows) ? block.rows.length : 1;
      return rows * PRINT_TABLE_ROW_HEIGHT_PX + PRINT_TABLE_BLOCK_MARGIN_PX;
    }
    case 'image': {
      const widthIn = typeof block.width === 'number' ? block.width : 3;
      return Math.max(48, Math.round(widthIn * CSS_PX_PER_INCH)) + 16;
    }
    case 'diagram':
    case 'drawing':
      return 148;
    case 'signature': {
      const widthIn = typeof block.width === 'number' ? block.width : 3;
      return Math.max(48, Math.round(widthIn * 72)) + 12;
    }
    case 'formula':
    case 'equation':
      return 64;
    default: {
      const lines = Math.max(1, Math.ceil(textLength(block) / TEXT_WIDTH_CHARS));
      return lines * LINE_HEIGHT_PX + 6;
    }
  }
}