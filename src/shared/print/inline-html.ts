import type { JsonObject, JsonValue } from '../ipc/types.js';
import { escapeHtml } from './escape.js';
import { PRINT_COLORS } from './colors.js';
import { pageFieldText, textEndsWithPagePrefix, type PageFieldFormat, type PageFieldKind } from './page-field.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function marksStyle(marks: JsonObject | undefined): string {
  if (!marks) {
    return '';
  }
  const parts: string[] = [];
  if (typeof marks.font === 'string' && marks.font.length > 0) {
    parts.push(`font-family:${escapeHtml(marks.font)}`);
  }
  if (typeof marks.size === 'number') {
    parts.push(`font-size:${marks.size}pt`);
  }
  if (typeof marks.color === 'string' && marks.color.length > 0) {
    parts.push(`color:${escapeHtml(marks.color)}`);
  } else {
    parts.push(`color:${PRINT_COLORS.text}`);
  }
  if (typeof marks.highlight === 'string' && marks.highlight.length > 0) {
    parts.push(`background:${escapeHtml(marks.highlight)}`);
  }
  return parts.length > 0 ? ` style="${parts.join(';')}"` : '';
}

function htmlForPlainText(text: string, marks: JsonObject | undefined): string {
  const lines = text.split('\n');
  if (lines.length <= 1) {
    return wrapMarksSingleLine(text, marks);
  }
  return lines.map((line) => wrapMarksSingleLine(line, marks)).join('<br />');
}

function wrapMarksSingleLine(text: string, marks: JsonObject | undefined): string {
  let html = escapeHtml(text);
  if (!marks) {
    return html;
  }
  if (marks.code === true) {
    html = `<code class="print-inline-code">${html}</code>`;
  }
  if (marks.bold === true) {
    html = `<strong>${html}</strong>`;
  }
  if (marks.italic === true) {
    html = `<em>${html}</em>`;
  }
  if (marks.strike === true) {
    html = `<s>${html}</s>`;
  }
  const underlineColor = typeof marks.color === 'string' && marks.color.length > 0
    ? `text-decoration-color:${escapeHtml(marks.color)};`
    : '';
  if (marks.underline === true) {
    const style = underlineColor.length > 0 ? ` style="${underlineColor}"` : '';
    html = `<span class="print-underline"${style}>${html}</span>`;
  }
  if (marks.superscript === true) {
    html = `<sup>${html}</sup>`;
  }
  if (marks.subscript === true) {
    html = `<sub>${html}</sub>`;
  }
  const style = marksStyle(marks);
  return style.length > 0 ? `<span${style}>${html}</span>` : html;
}

function wrapMarks(text: string, marks: JsonObject | undefined): string {
  return htmlForPlainText(text, marks);
}

export function headerRunsHtml(
  paragraph: JsonObject,
  page: number,
  pageCount: number,
): string {
  const items = Array.isArray(paragraph.content) ? paragraph.content : [];
  let html = '';
  let leadingText = '';
  for (const raw of items) {
    if (!isRecord(raw)) {
      continue;
    }
    if (raw.type === 'pageField') {
      const kind: PageFieldKind = raw.kind === 'pages' ? 'pages' : 'page';
      const format: PageFieldFormat = raw.format === 'roman' || raw.format === 'page-of-n'
        ? raw.format
        : 'decimal';
      const suppressPagePrefix = format === 'page-of-n' && textEndsWithPagePrefix(leadingText);
      html += escapeHtml(pageFieldText(kind, format, page, pageCount, { suppressPagePrefix }));
      leadingText = '';
      continue;
    }
    if (raw.type === 'text' && typeof raw.text === 'string') {
      html += wrapMarks(raw.text, isRecord(raw.marks) ? raw.marks : undefined);
      leadingText += raw.text;
    }
  }
  const align = typeof paragraph.align === 'string' ? paragraph.align : 'left';
  return `<p class="print-band" data-align="${escapeHtml(align)}">${html}</p>`;
}

export function bodyRunsHtml(content: JsonValue | undefined): string {
  if (!Array.isArray(content)) {
    return '';
  }
  let html = '';
  for (const raw of content) {
    if (!isRecord(raw)) {
      continue;
    }
    if (raw.type === 'text' && typeof raw.text === 'string') {
      html += wrapMarks(raw.text, isRecord(raw.marks) ? raw.marks : undefined);
      continue;
    }
    if (raw.type === 'link' && typeof raw.text === 'string') {
      html += wrapMarks(raw.text, undefined);
    }
  }
  return html;
}