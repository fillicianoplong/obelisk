import type { DocumentMessage, JsonObject } from '../ipc/types.js';
import { escapeHtml } from './escape.js';
import { PRINT_COLORS } from './colors.js';
import type { PageBox } from './pagination.js';
import type { PageFieldFormat, PageFieldKind } from './page-field.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function templateRunStyle(marks: JsonObject | undefined): string {
  const parts = [
    `color:${PRINT_COLORS.muted}`,
    'font-family: Liberation Serif, Times New Roman, serif',
    'font-size:10pt',
    'line-height:1.35',
  ];
  if (marks && typeof marks.bold === 'boolean' && marks.bold) {
    parts.push('font-weight:700');
  }
  if (marks && typeof marks.italic === 'boolean' && marks.italic) {
    parts.push('font-style:italic');
  }
  return parts.join(';');
}

function pageFieldTemplate(kind: PageFieldKind, format: PageFieldFormat): string {
  if (kind === 'pages') {
    return '<span class="totalPages"></span>';
  }
  if (format === 'page-of-n') {
    return 'Page <span class="pageNumber"></span> of <span class="totalPages"></span>';
  }
  return '<span class="pageNumber"></span>';
}

function chromeRunsHtml(paragraph: JsonObject | undefined): string {
  if (!isRecord(paragraph)) {
    return '';
  }
  const items = Array.isArray(paragraph.content) ? paragraph.content : [];
  let html = '';
  for (const raw of items) {
    if (!isRecord(raw)) {
      continue;
    }
    if (raw.type === 'pageField') {
      const kind: PageFieldKind = raw.kind === 'pages' ? 'pages' : 'page';
      const format: PageFieldFormat = raw.format === 'roman' || raw.format === 'page-of-n'
        ? raw.format
        : 'decimal';
      html += pageFieldTemplate(kind, format);
      continue;
    }
    if (raw.type === 'text' && typeof raw.text === 'string') {
      const marks = isRecord(raw.marks) ? raw.marks : undefined;
      html += `<span style="${templateRunStyle(marks)}">${escapeHtml(raw.text)}</span>`;
    }
  }
  return html;
}

function wrapChromeTemplate(inner: string, align: string, pageBox: PageBox): string {
  const sidePadPx = Math.round(Math.max(pageBox.marginLeft, pageBox.marginRight));
  const textAlign = align === 'right' || align === 'center' || align === 'justify' ? align : 'left';
  return `<div style="width:100%;margin:0;padding:0 ${sidePadPx}px;box-sizing:border-box;text-align:${textAlign};font-size:10pt;line-height:1.35;color:${PRINT_COLORS.muted}">`
    + `${inner}</div>`;
}

export interface PrintChromeTemplates {
  headerTemplate: string;
  footerTemplate: string;
}

export function buildPrintChromeTemplates(document: DocumentMessage, pageBox: PageBox): PrintChromeTemplates {
  const headerAlign = typeof document.header?.align === 'string' ? document.header.align : 'left';
  const footerAlign = typeof document.footer?.align === 'string' ? document.footer.align : 'center';
  const headerInner = chromeRunsHtml(document.header);
  const footerInner = chromeRunsHtml(document.footer);
  return {
    headerTemplate: wrapChromeTemplate(headerInner, headerAlign, pageBox),
    footerTemplate: wrapChromeTemplate(footerInner, footerAlign, pageBox),
  };
}

export function printMarginOptions(pageBox: PageBox): {
  marginType: 'custom';
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  const toIn = (pixels: number) => pixels / 96;
  return {
    marginType: 'custom',
    top: toIn(pageBox.marginTop),
    bottom: toIn(pageBox.marginBottom),
    left: toIn(pageBox.marginLeft),
    right: toIn(pageBox.marginRight),
  };
}