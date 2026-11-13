import { Paragraph, ShadingType, TextRun, type FileChild } from 'docx';
import type { JsonObject } from '../../../../shared/ipc/types.js';
import { highlightCode } from '../../../../shared/code/highlight.js';
import { EXPORT_CODE_COLORS, EXPORT_CODE_FONT } from '../../../../shared/export/code-colors.js';
import { CODE_FONT } from '../constants.js';
import { textLineSpacing } from '../spacing.js';
import { sanitizeWordText } from '../text.js';

function codeRunsForLine(line: string, language: string): TextRun[] {
  const tokens = highlightCode(language, line).slice().sort((a, b) => a.from - b.from);
  const runs: TextRun[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.from > cursor) {
      runs.push(new TextRun({
        text: line.slice(cursor, token.from),
        font: CODE_FONT,
        size: 24,
      }));
    }
    runs.push(new TextRun({
      text: line.slice(token.from, token.to),
      font: CODE_FONT,
      size: 24,
      color: EXPORT_CODE_COLORS[token.kind],
    }));
    cursor = token.to;
  }
  if (cursor < line.length) {
    runs.push(new TextRun({
      text: line.slice(cursor),
      font: CODE_FONT,
      size: 24,
    }));
  }
  if (runs.length === 0) {
    runs.push(new TextRun({ text: '', font: CODE_FONT, size: 24 }));
  }
  return runs;
}

export function mapCodeBlock(block: JsonObject): FileChild[] {
  const text = typeof block.text === 'string' ? block.text.replace(/\r\n/g, '\n') : '';
  const language = typeof block.language === 'string' ? block.language : '';
  const lines = sanitizeWordText(text).split('\n');
  const runs: TextRun[] = [];
  lines.forEach((line, index) => {
    runs.push(...codeRunsForLine(line, language));
    if (index < lines.length - 1) {
      runs.push(new TextRun({ break: 1 }));
    }
  });
  return [new Paragraph({
    shading: { type: ShadingType.CLEAR, fill: 'F2F2F2' },
    spacing: textLineSpacing(120, 120),
    children: runs.length > 0 ? runs : [new TextRun({ text: '', font: EXPORT_CODE_FONT, size: 24 })],
  })];
}