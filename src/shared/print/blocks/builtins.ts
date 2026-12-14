import type { JsonObject } from '../../ipc/types.js';
import type { Stroke, TableCell } from '../../schema/types.js';
import { LIST_LEVEL_MAX } from '../../schema/limits.js';
import {
  isLineSpacingPreset,
  isLineSpacingRule,
  lineSpacingBlockCss,
  lineSpacingRuleNeedsAt,
} from '../../schema/line-spacing.js';
import { drawingBlockToSvg } from '../../drawing/svg-export.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../drawing/pad-size.js';
import { highlightCode } from '../../code/highlight.js';
import { EXPORT_CODE_COLORS } from '../../export/code-colors.js';
import { escapeHtml } from '../escape.js';
import { firstFramePngForBlock, formulaAssetsForBlock } from '../assets.js';
import { demoFlowchartSvg } from '../diagram-draw.js';
import { parseDiagramCanvas } from '../../diagram/shape-model.js';
import { diagramCanvasToSvg } from '../../diagram/shape-svg.js';
import { bodyRunsHtml } from '../inline-html.js';
import type { PrintBlockContext } from './registry.js';
import { registerPrintBlockRenderer } from './registry.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function pngDataUrl(base64: string): string {
  return `data:image/png;base64,${base64}`;
}

function alignAttr(block: JsonObject): string {
  const align = typeof block.align === 'string' ? block.align : 'left';
  return ` data-align="${escapeHtml(align)}"`;
}

const PRESET_LINE_HEIGHT: Record<string, number> = {
  single: 1,
  '1.15': 1.15,
  '1.25': 1.25,
  '1.5': 1.5,
  double: 2,
};

function paragraphLineSpacingStyle(block: JsonObject): string {
  const rule = isLineSpacingRule(block.lineSpacing) ? block.lineSpacing : 'single';
  if (isLineSpacingPreset(rule)) {
    const height = PRESET_LINE_HEIGHT[rule] ?? 1.5;
    return `line-height:${height}`;
  }
  if (lineSpacingRuleNeedsAt(rule) && typeof block.lineSpacingAt === 'number') {
    const css = lineSpacingBlockCss(rule, block.lineSpacingAt);
    return css ?? '';
  }
  return '';
}

function blockStyleAttr(block: JsonObject, extra = ''): string {
  const parts: string[] = [];
  const line = paragraphLineSpacingStyle(block);
  if (line.length > 0) {
    parts.push(line);
  }
  if (extra) {
    parts.push(extra);
  }
  const indents = isRecord(block.indents) ? block.indents : null;
  const left = typeof indents?.left === 'number' && Number.isFinite(indents.left)
    ? Math.max(0, indents.left)
    : 0;
  if (left > 0) {
    parts.push(`padding-inline-start:${left}in`);
  }
  return parts.length > 0 ? ` style="${parts.join(';')}"` : '';
}

function leftIndentStyle(block: JsonObject, extra = ''): string {
  const indents = isRecord(block.indents) ? block.indents : null;
  const left = typeof indents?.left === 'number' && Number.isFinite(indents.left)
    ? Math.max(0, indents.left)
    : 0;
  const parts: string[] = [];
  if (left > 0) {
    parts.push(`padding-inline-start:${left}in`);
  }
  if (extra) {
    parts.push(extra);
  }
  return parts.length > 0 ? ` style="${parts.join(';')}"` : '';
}

function renderParagraph(block: JsonObject): string {
  return `<p class="print-block"${alignAttr(block)}${blockStyleAttr(block)}>${bodyRunsHtml(block.content)}</p>`;
}

function renderHeading(block: JsonObject): string {
  const level = typeof block.level === 'number'
    ? Math.min(6, Math.max(1, Math.floor(block.level)))
    : 1;
  return `<h${level} class="print-block print-heading"${blockStyleAttr(block)}>${bodyRunsHtml(block.content)}</h${level}>`;
}

function renderList(block: JsonObject): string {
  const style = block.style === 'numbered' ? 'ol' : 'ul';
  const items = Array.isArray(block.items) ? block.items : [];
  const checklist = block.style === 'checklist';
  const listClass = checklist ? 'print-block print-list print-list-checklist' : 'print-block print-list';
  let html = `<${style} class="${listClass}">`;
  for (const item of items) {
    if (!isRecord(item)) {
      continue;
    }
    const level = typeof item.level === 'number'
      ? Math.max(0, Math.min(LIST_LEVEL_MAX, Math.trunc(item.level)))
      : 0;
    const checked = item.checked === true ? ' data-checked="true"' : '';
    html += `<li data-level="${level}"${checked}>${bodyRunsHtml(item.content)}</li>`;
  }
  html += `</${style}>`;
  return html;
}

function renderQuote(block: JsonObject): string {
  return `<blockquote class="print-block">${bodyRunsHtml(block.content)}</blockquote>`;
}

function highlightedCodeHtml(text: string, language: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  return lines.map((line) => {
    const leading = line.match(/^\s*/)?.[0] ?? '';
    const tokens = highlightCode(language, line).slice().sort((a, b) => a.from - b.from);
    let html = escapeHtml(leading);
    let cursor = leading.length;
    for (const token of tokens) {
      if (token.from > cursor) {
        html += escapeHtml(line.slice(cursor, token.from));
      }
      const slice = escapeHtml(line.slice(token.from, token.to));
      html += `<span style="color:#${EXPORT_CODE_COLORS[token.kind]}">${slice}</span>`;
      cursor = token.to;
    }
    if (cursor < line.length) {
      html += escapeHtml(line.slice(cursor));
    }
    return html;
  }).join('\n');
}

function renderCode(block: JsonObject): string {
  const text = typeof block.text === 'string' ? block.text : '';
  const language = typeof block.language === 'string' ? block.language : '';
  const body = highlightedCodeHtml(text, language);
  return `<pre class="print-block print-code"><code>${body}</code></pre>`;
}

function renderDivider(): string {
  return '<hr class="print-block print-divider" />';
}

function renderPageBreak(): string {
  return '<div class="print-page-break" data-page-break="true"></div>';
}

function cellHtml(cell: TableCell): string {
  if (cell.kind === 'text') {
    const inner = bodyRunsHtml(cell.content as unknown as import('../../ipc/types.js').JsonValue[]);
    return `<div class="print-cell-body">${inner}</div>`;
  }
  return escapeHtml(cell.source);
}

function renderTable(block: JsonObject): string {
  const rows = Array.isArray(block.rows) ? block.rows : [];
  const headerRow = block.headerRow === true;
  let html = '<table class="print-block print-table"><tbody>';
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    if (!isRecord(row) || !Array.isArray(row.cells)) {
      continue;
    }
    const tag = headerRow && rowIndex === 0 ? 'th' : 'td';
    const rowClass = headerRow && rowIndex === 0 ? ' class="print-table-header-row"' : '';
    html += `<tr${rowClass}>`;
    for (let col = 0; col < row.cells.length; col += 1) {
      const cell = row.cells[col] as unknown as TableCell;
      html += `<${tag}>${cellHtml(cell)}</${tag}>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table>';
  return html;
}

function renderImage(block: JsonObject, context: PrintBlockContext): string {
  const png = firstFramePngForBlock(block, context.slots, context.assets);
  const alt = typeof block.alt === 'string' ? block.alt : '';
  const widthIn = typeof block.width === 'number' ? block.width : 3;
  const widthPx = Math.max(1, Math.round(widthIn * 96));
  if (png === null) {
    return `<figure class="print-block print-figure"${leftIndentStyle(block)}><p class="print-image-missing">[${escapeHtml(alt || 'Image')}]</p></figure>`;
  }
  return `<figure class="print-block print-figure"${leftIndentStyle(block)}><img src="${pngDataUrl(png)}" alt="${escapeHtml(alt)}" style="width:${widthPx}px;max-width:100%;height:auto" /></figure>`;
}

function renderFormula(block: JsonObject, context: PrintBlockContext): string {
  const { png, mathml: formulaMarkup } = formulaAssetsForBlock(block, context.slots, context.assets);
  const pngBytes = png !== null ? png.length : 0;
  if (formulaMarkup !== null && formulaMarkup.includes('katex')) {
    return `<figure class="print-block print-formula print-formula-katex">${formulaMarkup}</figure>`;
  }
  if (formulaMarkup !== null && !formulaMarkup.includes('<img')) {
    return `<figure class="print-block print-formula print-formula-katex">${formulaMarkup}</figure>`;
  }
  if (png !== null && pngBytes > 256) {
    return `<figure class="print-block print-formula"><img src="${pngDataUrl(png)}" alt="" /></figure>`;
  }
  const latex = typeof block.latex === 'string' ? block.latex : '';
  if (latex.length > 0) {
    return `<figure class="print-block print-formula" data-latex="${escapeHtml(latex)}"></figure>`;
  }
  return '<figure class="print-block print-formula print-formula-empty"></figure>';
}

function renderDrawing(block: JsonObject, context: PrintBlockContext): string {
  const png = firstFramePngForBlock(block, context.slots, context.assets);
  const widthPx = typeof block.width === 'number' && block.width > 0 ? Math.round(block.width) : DEFAULT_DRAWING_WIDTH;
  const widthPrintPx = Math.max(1, Math.round((widthPx / DEFAULT_DRAWING_WIDTH) * 480));
  if (png !== null && png.length > 40) {
    return `<figure class="print-block print-drawing"><img src="${pngDataUrl(png)}" alt="" style="width:${widthPrintPx}px;max-width:100%;height:auto" /></figure>`;
  }
  const strokes = Array.isArray(block.strokes) ? block.strokes as unknown as Stroke[] : [];
  const heightPx = typeof block.height === 'number' && block.height > 0
    ? Math.round(block.height)
    : DEFAULT_DRAWING_HEIGHT;
  const svg = drawingBlockToSvg({ width: widthPx, height: heightPx, strokes });
  return `<figure class="print-block print-drawing">${svg}</figure>`;
}

function renderCanvas(block: JsonObject, context: PrintBlockContext): string {
  const parts: string[] = [];
  const objects = Array.isArray(block.objects) ? block.objects : [];
  for (const raw of objects) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      continue;
    }
    const object = raw as JsonObject;
    const kind = object.kind;
    if (kind === 'ink') {
      parts.push(renderDrawing({
        type: 'drawing',
        width: object.width,
        height: object.height,
        strokes: object.strokes,
      }, context));
      continue;
    }
    if (kind === 'diagram') {
      parts.push(renderDiagram({
        type: 'diagram',
        source: typeof object.source === 'string' ? object.source : 'shape',
        canvas: object.canvas,
      }, context));
      continue;
    }
    if (kind === 'image') {
      parts.push(renderImage({
        type: 'image',
        sha256: object.sha256,
        width: 4,
        alt: typeof object.alt === 'string' ? object.alt : '',
      }, context));
      continue;
    }
    if (kind === 'signature') {
      parts.push(renderImage({
        type: 'image',
        sha256: object.sha256,
        width: 2,
        alt: 'Signature',
      }, context));
    }
  }
  if (parts.length === 0) {
    return '';
  }
  return `<figure class="print-block print-canvas">${parts.join('')}</figure>`;
}

function renderDiagram(block: JsonObject, context: PrintBlockContext): string {
  const png = firstFramePngForBlock(block, context.slots, context.assets);
  if (png !== null && png.length > 40) {
    return `<figure class="print-block print-diagram"><img src="${pngDataUrl(png)}" alt="" /></figure>`;
  }
  const canvas = parseDiagramCanvas(block.canvas);
  if (canvas !== null) {
    return `<figure class="print-block print-diagram">${diagramCanvasToSvg(canvas)}</figure>`;
  }
  const source = typeof block.source === 'string' ? block.source : '';
  if (source.length > 0) {
    return `<figure class="print-block print-diagram">${demoFlowchartSvg()}</figure>`;
  }
  return '<figure class="print-block print-diagram print-diagram-empty"></figure>';
}

export function defaultPrintBlock(block: JsonObject, context: PrintBlockContext): string {
  const type = typeof block.type === 'string' ? block.type : '';
  switch (type) {
    case 'paragraph':
      return renderParagraph(block);
    case 'heading':
      return renderHeading(block);
    case 'list':
      return renderList(block);
    case 'quote':
      return renderQuote(block);
    case 'code':
      return renderCode(block);
    case 'divider':
      return renderDivider();
    case 'pageBreak':
      return renderPageBreak();
    case 'table':
      return renderTable(block);
    case 'image':
      return renderImage(block, context);
    case 'formula':
    case 'equation':
      return renderFormula(block, context);
    case 'diagram':
      return renderDiagram(block, context);
    case 'drawing':
      return renderDrawing(block, context);
    case 'canvas':
      return renderCanvas(block, context);
    case 'signature':
      return renderImage({
        type: 'image',
        sha256: typeof block.sha256 === 'string' ? block.sha256 : '',
        alt: Array.isArray(block.labels) && typeof block.labels[0] === 'string' ? block.labels[0] : 'Signature',
        width: typeof block.width === 'number' ? block.width : 2,
      }, context);
    default:
      return '';
  }
}

export function registerBuiltinPrintBlockRenderers(): void {
  for (const type of [
    'paragraph', 'heading', 'list', 'quote', 'code', 'divider', 'pageBreak',
    'table', 'image', 'formula', 'equation', 'diagram', 'drawing', 'canvas', 'signature',
  ]) {
    registerPrintBlockRenderer(type, (block, context) => defaultPrintBlock(block, context));
  }
}