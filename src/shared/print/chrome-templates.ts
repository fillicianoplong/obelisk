import type { DocumentMessage, JsonObject } from '../ipc/types.js';
import { escapeHtml } from './escape.js';
import { PRINT_COLORS } from './colors.js';
import { HEADER_OFFSET_IN } from '../schema/limits.js';
import type { PageBox } from './pagination.js';
import { printPageBox } from './page-box.js';
import { textEndsWithPagePrefix, type PageFieldFormat, type PageFieldKind } from './page-field.js';

const DEFAULT_BAND_FONT = "'Liberation Serif', 'Times New Roman', serif";
const DEFAULT_BAND_SIZE_PT = 10;
const LINE_HEIGHT_RATIO = 1.35;

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cssFontFamily(name: string): string {
  if (name.includes(',')) {
    return name.replace(/"/g, "'");
  }
  return name.includes(' ') ? `'${name}'` : name;
}

export function resolveBandTypography(paragraph: JsonObject | undefined): { fontFamily: string; fontSizePt: number } {
  let fontFamily = DEFAULT_BAND_FONT;
  let fontSizePt = DEFAULT_BAND_SIZE_PT;
  if (!isRecord(paragraph) || !Array.isArray(paragraph.content)) {
    return { fontFamily, fontSizePt };
  }
  for (const raw of paragraph.content) {
    if (!isRecord(raw) || !isRecord(raw.marks)) {
      continue;
    }
    if (typeof raw.marks.font === 'string' && raw.marks.font.length > 0) {
      fontFamily = cssFontFamily(raw.marks.font);
    }
    if (typeof raw.marks.size === 'number' && raw.marks.size > 0) {
      fontSizePt = raw.marks.size;
    }
  }
  return { fontFamily, fontSizePt };
}

function chromeBaseStyle(
  typography: { fontFamily: string; fontSizePt: number },
  marks?: JsonObject,
  important = false,
): string {
  const suffix = important ? ' !important' : '';
  const parts = [
    `font-family:${typography.fontFamily}${suffix}`,
    `font-size:${typography.fontSizePt}pt${suffix}`,
    `line-height:${LINE_HEIGHT_RATIO}${suffix}`,
    `color:${PRINT_COLORS.muted}${suffix}`,
  ];
  if (marks && typeof marks.bold === 'boolean' && marks.bold) {
    parts.push('font-weight:700');
  }
  if (marks && typeof marks.italic === 'boolean' && marks.italic) {
    parts.push('font-style:italic');
  }
  return parts.join(';');
}

function pageFieldSpan(
  className: 'pageNumber' | 'totalPages',
  typography: { fontFamily: string; fontSizePt: number },
  marks?: JsonObject,
): string {
  const baseStyle = chromeBaseStyle(typography, marks, true);
  return `<span class="${className}" style="${baseStyle}"></span>`;
}

function pageFieldTemplate(
  kind: PageFieldKind,
  format: PageFieldFormat,
  typography: { fontFamily: string; fontSizePt: number },
  marks?: JsonObject,
  suppressPagePrefix = false,
): string {
  const baseStyle = chromeBaseStyle(typography, marks);
  if (kind === 'pages') {
    return pageFieldSpan('totalPages', typography, marks);
  }
  if (format === 'page-of-n') {
    const pageWord = suppressPagePrefix
      ? ''
      : `<span style="${baseStyle}">Page </span>`;
    return `${pageWord}${pageFieldSpan('pageNumber', typography, marks)}`
      + `<span style="${baseStyle}"> of </span>${pageFieldSpan('totalPages', typography, marks)}`;
  }
  return pageFieldSpan('pageNumber', typography, marks);
}

function chromeRunsHtml(paragraph: JsonObject | undefined, typography: { fontFamily: string; fontSizePt: number }): string {
  if (!isRecord(paragraph)) {
    return '';
  }
  const items = Array.isArray(paragraph.content) ? paragraph.content : [];
  let html = '';
  let leadingText = '';
  for (const raw of items) {
    if (!isRecord(raw)) {
      continue;
    }
    const marks = isRecord(raw.marks) ? raw.marks : undefined;
    const baseStyle = chromeBaseStyle(typography, marks);
    if (raw.type === 'pageField') {
      const kind: PageFieldKind = raw.kind === 'pages' ? 'pages' : 'page';
      const format: PageFieldFormat = raw.format === 'roman' || raw.format === 'page-of-n'
        ? raw.format
        : 'decimal';
      const suppressPagePrefix = format === 'page-of-n' && textEndsWithPagePrefix(leadingText);
      html += pageFieldTemplate(kind, format, typography, marks, suppressPagePrefix);
      leadingText = '';
      continue;
    }
    if (raw.type === 'text' && typeof raw.text === 'string') {
      html += `<span style="${baseStyle}">${escapeHtml(raw.text)}</span>`;
      leadingText += raw.text;
    }
  }
  return html;
}

function wrapChromeTemplate(
  inner: string,
  align: string,
  typography: { fontFamily: string; fontSizePt: number },
  band: 'header' | 'footer',
  pageBox: PageBox,
): string {
  const textAlign = align === 'right' || align === 'center' || align === 'justify' ? align : 'left';
  const padTopBottom = Math.round(HEADER_OFFSET_IN * 72);
  const padLeft = Math.round(pageBox.marginLeft);
  const padRight = Math.round(pageBox.marginRight);
  const vertical = band === 'header'
    ? `padding-top:${padTopBottom}px !important;padding-bottom:0`
    : `padding-bottom:${padTopBottom}px !important;padding-top:0`;
  const horizontal = `padding-left:${padLeft}px !important;padding-right:${padRight}px !important`;
  const rootStyle = [
    'width:100%',
    'margin:0',
    'box-sizing:border-box',
    `text-align:${textAlign}`,
    vertical,
    horizontal,
    chromeBaseStyle(typography, undefined, true),
  ].join(';');
  return `<div style="${rootStyle}">${inner}</div>`;
}

export interface PrintChromeTemplates {
  headerTemplate: string;
  footerTemplate: string;
}

export function buildPrintChromeTemplates(document: DocumentMessage, pageBox?: PageBox): PrintChromeTemplates {
  const box = pageBox ?? printPageBox(document);
  const headerAlign = typeof document.header?.align === 'string' ? document.header.align : 'left';
  const footerAlign = typeof document.footer?.align === 'string' ? document.footer.align : 'center';
  const headerTypography = resolveBandTypography(document.header);
  const footerTypography = resolveBandTypography(document.footer);
  const headerInner = chromeRunsHtml(document.header, headerTypography);
  const footerInner = chromeRunsHtml(document.footer, footerTypography);
  return {
    headerTemplate: wrapChromeTemplate(headerInner, headerAlign, headerTypography, 'header', box),
    footerTemplate: wrapChromeTemplate(footerInner, footerAlign, footerTypography, 'footer', box),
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