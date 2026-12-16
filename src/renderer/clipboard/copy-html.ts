import type {
  Block,
  BodyInline,
  ColumnsBlock,
  Indents,
  TableBlock,
  TextMarks,
} from '../../shared/schema/types.js';
import type { JsonObject } from '../../shared/ipc/types.js';
import { highlightCode, type CodeTokenKind } from '../editor/code-highlight.js';
import { allowedLinkAddress } from './link.js';
import { INDENT_STEP_IN } from '../../shared/schema/limits.js';
import { cellPlainText } from '../blocks/table/cell-text.js';
import { drawingBlockToSvg } from '../../shared/drawing/svg-export.js';
import type { Stroke } from '../../shared/schema/types.js';

export interface BlocksRichHtmlContext {
  imageDataUrl?: (sha256: string) => string | null;
  blockPngDataUrl?: (block: Block | JsonObject) => string | null;
}

const TEXT_COLOR = '#1F2630';
const MUTED = '#5B6574';
const CODE_BG = '#F4F6F9';
const CODE_FONT = "Consolas, 'Courier New', monospace";
const SYMBOL_FONT = 'Segoe UI Symbol';
const CODE_FONT_SIZE = '10pt';
const CODE_COLORS: Record<CodeTokenKind, string> = {
  keyword: '#8F1FB0',
  type: '#116E85',
  string: '#A31515',
  number: '#0B6B45',
  comment: '#55754A',
  preprocessor: '#8A5A00',
  function: '#6E551F',
  punctuation: '#5B6574',
  property: '#0B5CAD',
  tag: '#0B4FA8',
  attribute: '#0B6A8A',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return escapeHtml(text).replace(/"/g, '&quot;');
}

function styleAttr(styles: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(styles)) {
    if (value === undefined || value === '') {
      continue;
    }
    parts.push(`${key}: ${value}`);
  }
  return parts.length === 0 ? '' : ` style="${escapeAttr(parts.join('; '))}"`;
}

function indentStyle(indents: Indents | undefined, align?: string): Record<string, string | number | undefined> {
  const styles: Record<string, string | number | undefined> = {
    color: TEXT_COLOR,
    'margin-top': '0',
    'margin-bottom': '0',
  };
  if (align && align !== 'left') {
    styles['text-align'] = align;
  }
  if (indents) {
    if (indents.left) {
      styles['margin-left'] = `${indents.left}in`;
    }
    if (indents.right) {
      styles['margin-right'] = `${indents.right}in`;
    }
    if (indents.first) {
      styles['text-indent'] = `${indents.first}in`;
    } else if (indents.hanging) {
      styles['padding-left'] = `${indents.hanging}in`;
      styles['text-indent'] = `-${indents.hanging}in`;
    }
  }
  return styles;
}

function marksStyle(marks: TextMarks | undefined): string {
  if (!marks) {
    return '';
  }
  const styles: Record<string, string | number | undefined> = {};
  if (marks.font) {
    styles['font-family'] = marks.font;
  }
  if (marks.size) {
    styles['font-size'] = `${marks.size}pt`;
  }
  if (marks.color) {
    styles.color = marks.color;
  }
  if (marks.highlight) {
    styles['background-color'] = marks.highlight;
    styles['mso-highlight'] = marks.highlight;
  }
  if (marks.superscript) {
    styles['vertical-align'] = 'super';
    styles['font-size'] = '0.8em';
  }
  if (marks.subscript) {
    styles['vertical-align'] = 'sub';
    styles['font-size'] = '0.8em';
  }
  return styleAttr(styles);
}

function wrapMarks(html: string, marks: TextMarks | undefined): string {
  if (!marks) {
    return html;
  }
  let out = html;
  const style = marksStyle(marks);
  if (style) {
    out = `<span${style}>${out}</span>`;
  }
  if (marks.code) {
    out = `<code style="font-family: ${CODE_FONT}; background-color: ${CODE_BG}">${out}</code>`;
  }
  if (marks.strike) {
    out = `<s>${out}</s>`;
  }
  if (marks.underline) {
    out = `<u>${out}</u>`;
  }
  if (marks.italic) {
    out = `<i>${out}</i>`;
  }
  if (marks.bold) {
    out = `<b>${out}</b>`;
  }
  return out;
}

function inlineText(content: readonly BodyInline[] | undefined): string {
  if (!content) {
    return '';
  }
  let text = '';
  for (const part of content) {
    if (part.type === 'text' || part.type === 'link') {
      text += part.text;
    }
  }
  return text;
}

function inlineToHtml(content: readonly BodyInline[] | undefined): string {
  if (!content) {
    return '';
  }
  let html = '';
  for (const part of content) {
    if (part.type !== 'text' && part.type !== 'link') {
      continue;
    }
    let piece = escapeHtml(part.text);
    const marks = part.type === 'text' ? part.marks : undefined;
    piece = wrapMarks(piece, marks);
    if (part.type === 'link') {
      const address = allowedLinkAddress(part.address);
      if (address) {
        piece = `<a href="${escapeAttr(address)}" style="color: #0B5CAD">${piece}</a>`;
      }
    }
    html += piece;
  }
  return html;
}

function tableToHtml(block: TableBlock): string {
  const cellStyle = 'border: 1px solid #5B6574; padding: 4px 8px; color: #1F2630';
  const rows = block.rows.map((row, rowIndex) => {
    const cells = row.cells.map((cell) => {
      const tag = block.headerRow && rowIndex === 0 ? 'th' : 'td';
      const text = cell.kind === 'formula' ? cell.source : cellPlainText(cell);
      const weight = tag === 'th' ? '; font-weight: bold' : '';
      return `<${tag} style="${cellStyle}${weight}">${escapeHtml(text)}</${tag}>`;
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  return `<table style="border-collapse: collapse; border: 1px solid #5B6574">${rows}</table>`;
}

function checklistItemPrefix(checked: boolean): string {
  const glyph = checked ? '\u2611' : '\u2610';
  const input = checked ? '<input type="checkbox" checked disabled' : '<input type="checkbox" disabled';
  const inputStyle = 'vertical-align: middle; width: 13px; height: 13px; margin: 0 4px 0 0';
  const symbolStyle = `font-family: '${SYMBOL_FONT}'; font-size: 11pt; color: ${TEXT_COLOR}`;
  return `${input} style="${inputStyle}">`
    + `<span style="${symbolStyle}">${glyph}</span> `;
}

function listToHtml(block: Extract<Block, { type: 'list' }>): string {
  const checklist = block.style === 'checklist';
  const tag = block.style === 'numbered' ? 'ol' : 'ul';
  const items = block.items.map((item) => {
    const level = Math.max(0, Number(item.level ?? 0));
    const pad = level * INDENT_STEP_IN;
    let body = inlineToHtml(item.content);
    if (checklist) {
      const checked = 'checked' in item && item.checked === true;
      body = `${checklistItemPrefix(checked)}${body}`;
    }
    const liStyle = checklist
      ? `margin-left: ${pad}in; color: ${TEXT_COLOR}; list-style-type: none`
      : `margin-left: ${pad}in; color: ${TEXT_COLOR}`;
    return `<li style="${liStyle}">${body}</li>`;
  }).join('');
  const listStyle = checklist ? 'list-style-type: none; padding-left: 0' : 'list-style-position: outside; padding-left: 0';
  return `<${tag} style="${listStyle}; color: ${TEXT_COLOR}">${items}</${tag}>`;
}

function highlightedLineHtml(line: string, language: string): string {
  const tokens = highlightCode(language, line).slice().sort((a, b) => a.from - b.from);
  let html = '';
  let cursor = 0;
  for (const token of tokens) {
    if (token.from > cursor) {
      html += plainCodeSpan(line.slice(cursor, token.from));
    }
    const slice = escapeHtml(line.slice(token.from, token.to));
    html += `<span style="color: ${CODE_COLORS[token.kind]}; font-family: ${CODE_FONT}; font-size: ${CODE_FONT_SIZE}">${slice}</span>`;
    cursor = token.to;
  }
  if (cursor < line.length) {
    html += plainCodeSpan(line.slice(cursor));
  }
  return html;
}

function plainCodeSpan(text: string): string {
  if (text.length === 0) {
    return '';
  }
  return `<span style="font-family: ${CODE_FONT}; font-size: ${CODE_FONT_SIZE}; color: ${TEXT_COLOR}">${escapeHtml(text)}</span>`;
}

function codeToHtml(text: string, language: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const body = lines.map((line) => highlightedLineHtml(line.replace(/\t/g, '    '), language)).join('<br>');
  const languageClass = language.length > 0 ? `obelisk-code language-${language}` : 'obelisk-code';
  const languageAttr = language.length > 0 ? ` data-language="${escapeAttr(language)}"` : '';
  const cell = styleAttr({
    'background-color': CODE_BG,
    color: TEXT_COLOR,
    'font-family': CODE_FONT,
    'font-size': CODE_FONT_SIZE,
    padding: '8px 12px',
    margin: '0',
    border: '1px solid #D7DEE8',
    'vertical-align': 'top',
    'white-space': 'pre-wrap',
  });
  return `<table style="border-collapse: collapse; border: none; margin: 0"><tr><td class="${languageClass}"${languageAttr}${cell}>${body}</td></tr></table>`;
}

function columnsToHtml(block: ColumnsBlock, context?: BlocksRichHtmlContext): string {
  const cells = block.columns.map((column) => {
    const width = Math.round((column.share ?? (1 / block.columns.length)) * 100);
    const inner = blocksRichHtml(column.blocks as Block[], context);
    return `<td style="border: none; padding: 0 8px 0 0; vertical-align: top; width: ${width}%">${inner}</td>`;
  }).join('');
  return `<table style="border-collapse: collapse; border: none; width: 100%"><tr>${cells}</tr></table>`;
}

function placeholder(label: string, extra = ''): string {
  return `<p style="color: ${MUTED}; margin: 0">${escapeHtml(label)}${extra ? `: ${escapeHtml(extra)}` : ''}</p>`;
}

function mediaImgHtml(alt: string, src: string | null): string {
  if (typeof src === 'string' && src.length > 0) {
    return `<p style="margin: 0"><img alt="${escapeAttr(alt)}" src="${escapeAttr(src)}" style="max-width: 100%"></p>`;
  }
  return `<p style="margin: 0"><img alt="${escapeAttr(alt)}" style="max-width: 100%"></p>`;
}

function canvasInkSvg(block: { width?: unknown; height?: unknown; objects?: unknown }): string | null {
  if (!Array.isArray(block.objects) || block.objects.length === 0) {
    return null;
  }
  const strokes: Stroke[] = [];
  for (const object of block.objects) {
    if (object === null || typeof object !== 'object' || !('kind' in object) || object.kind !== 'stroke') {
      return null;
    }
    if (!('points' in object) || !Array.isArray(object.points)) {
      return null;
    }
    if (!('width' in object) || typeof object.width !== 'number') {
      return null;
    }
    if (!('color' in object) || typeof object.color !== 'string') {
      return null;
    }
    const points: Stroke['points'] = [];
    for (const point of object.points) {
      if (point === null || typeof point !== 'object' || !('x' in point) || !('y' in point)) {
        return null;
      }
      if (typeof point.x !== 'number' || typeof point.y !== 'number') {
        return null;
      }
      points.push({ x: point.x, y: point.y });
    }
    strokes.push({
      points,
      width: object.width,
      color: object.color as Stroke['color'],
      ...('highlighter' in object && object.highlighter === true ? { highlighter: true } : {}),
    });
  }
  const width = typeof block.width === 'number' ? block.width : 0;
  const height = typeof block.height === 'number' ? block.height : 0;
  if (width < 1 || height < 1) {
    return null;
  }
  const svg = drawingBlockToSvg({ width, height, strokes });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function drawingToHtml(block: JsonObject, context?: BlocksRichHtmlContext): string {
  const raster = context?.blockPngDataUrl?.(block);
  if (typeof raster === 'string' && raster.length > 0) {
    return mediaImgHtml('Drawing', raster);
  }
  const width = typeof block.width === 'number' ? block.width : 0;
  const height = typeof block.height === 'number' ? block.height : 0;
  const strokes = Array.isArray(block.strokes) ? block.strokes as unknown as Stroke[] : [];
  if (width < 1 || height < 1 || strokes.length === 0) {
    return placeholder('Drawing');
  }
  const svg = drawingBlockToSvg({ width, height, strokes });
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  return mediaImgHtml('Drawing', src);
}

function blockToHtml(block: Block | JsonObject, context?: BlocksRichHtmlContext): string {
  const type = block.type;
  const align = 'align' in block && typeof block.align === 'string' ? block.align : undefined;
  const indents = 'indents' in block ? block.indents as Indents | undefined : undefined;
  if (type === 'paragraph') {
    return `<p${styleAttr(indentStyle(indents, align))}>${inlineToHtml(block.content as BodyInline[])}</p>`;
  }
  if (type === 'heading') {
    const level = typeof block.level === 'number' ? Math.min(6, Math.max(1, block.level)) : 1;
    const styles = indentStyle(indents, align);
    styles['font-weight'] = 'bold';
    styles['mso-outline-level'] = String(level);
    styles['mso-style-name'] = `Heading ${level}`;
    const sizePt = level === 1 ? '16pt' : level === 2 ? '13pt' : '12pt';
    styles['font-size'] = sizePt;
    return `<h${level}${styleAttr(styles)}>${inlineToHtml(block.content as BodyInline[])}</h${level}>`;
  }
  if (type === 'quote') {
    const styles = indentStyle(indents, align);
    styles['border-left'] = `3px solid ${MUTED}`;
    styles['padding-left'] = '12px';
    styles['font-style'] = 'italic';
    return `<blockquote${styleAttr(styles)}>${inlineToHtml(block.content as BodyInline[])}</blockquote>`;
  }
  if (type === 'list') {
    return listToHtml(block as Extract<Block, { type: 'list' }>);
  }
  if (type === 'code' && typeof block.text === 'string') {
    const language = typeof block.language === 'string' ? block.language : '';
    return codeToHtml(block.text, language);
  }
  if (type === 'divider') {
    return `<hr style="border: none; border-top: 1px solid ${MUTED}; margin: 8px 0">`;
  }
  if (type === 'pageBreak') {
    return '<br style="page-break-before: always">';
  }
  if (type === 'table') {
    return tableToHtml(block as TableBlock);
  }
  if (type === 'columns' && Array.isArray((block as ColumnsBlock).columns)) {
    return columnsToHtml(block as ColumnsBlock, context);
  }
  if (type === 'image') {
    const alt = typeof block.alt === 'string' && block.alt.length > 0 ? block.alt : 'Image';
    const sha = typeof block.sha256 === 'string' ? block.sha256 : '';
    const src = sha.length > 0 ? context?.imageDataUrl?.(sha) : null;
    return mediaImgHtml(alt, typeof src === 'string' && src.length > 0 ? src : null);
  }
  if (type === 'formula') {
    const raster = context?.blockPngDataUrl?.(block);
    if (typeof raster === 'string' && raster.length > 0) {
      return mediaImgHtml('Formula', raster);
    }
    const latex = typeof block.latex === 'string' ? block.latex : '';
    return placeholder('Formula', latex);
  }
  if (type === 'drawing') {
    return drawingToHtml(block as JsonObject, context);
  }
  if (type === 'signature') {
    const raster = context?.blockPngDataUrl?.(block);
    if (typeof raster === 'string' && raster.length > 0) {
      return mediaImgHtml('Signature', raster);
    }
    const sha = typeof block.sha256 === 'string' ? block.sha256 : '';
    const stored = sha.length > 0 ? context?.imageDataUrl?.(sha) : null;
    if (typeof stored === 'string' && stored.length > 0) {
      return mediaImgHtml('Signature', stored);
    }
    return placeholder('Signature');
  }
  if (type === 'diagram') {
    const raster = context?.blockPngDataUrl?.(block);
    if (typeof raster === 'string' && raster.length > 0) {
      return mediaImgHtml('Diagram', raster);
    }
    return placeholder('Diagram');
  }
  if (type === 'canvas') {
    const ink = canvasInkSvg(block);
    if (ink !== null) {
      return mediaImgHtml('Drawing', ink);
    }
    const raster = context?.blockPngDataUrl?.(block);
    if (typeof raster === 'string' && raster.length > 0) {
      return mediaImgHtml('Canvas', raster);
    }
    return placeholder('Canvas');
  }
  const text = inlineText((block as JsonObject).content as unknown as BodyInline[] | undefined);
  if (text.length > 0) {
    return `<p${styleAttr(indentStyle(undefined, align))}>${escapeHtml(text)}</p>`;
  }
  return placeholder(typeof type === 'string' ? type : 'Block');
}

function tablePlainText(block: TableBlock): string {
  return block.rows.map((row) => row.cells.map((cell) => (
    cell.kind === 'formula' ? cell.source : cellPlainText(cell)
  )).join('\t')).join('\n');
}

function blockPlainText(block: Block | JsonObject): string {
  const type = block.type;
  if (type === 'paragraph' || type === 'heading' || type === 'quote') {
    return inlineText(block.content as BodyInline[]);
  }
  if (type === 'list' && Array.isArray(block.items)) {
    return (block.items as Array<{ content?: BodyInline[]; checked?: boolean; level?: number }>).map((item) => {
      const prefix = (block as Extract<Block, { type: 'list' }>).style === 'checklist'
        ? (item.checked === true ? '[x] ' : '[ ] ')
        : '';
      return `${prefix}${inlineText(item.content)}`;
    }).join('\n');
  }
  if (type === 'code' && typeof block.text === 'string') {
    return block.text.replace(/\r\n/g, '\n');
  }
  if (type === 'table') {
    return tablePlainText(block as TableBlock);
  }
  if (type === 'columns' && Array.isArray((block as ColumnsBlock).columns)) {
    return (block as ColumnsBlock).columns
      .map((column) => blocksPlainText(column.blocks as Block[]))
      .filter((part) => part.length > 0)
      .join('\n\n');
  }
  if (type === 'formula' && typeof block.latex === 'string') {
    return block.latex;
  }
  if (type === 'image' && typeof block.alt === 'string') {
    return block.alt;
  }
  return '';
}

export function blocksRichHtml(blocks: readonly (Block | JsonObject)[], context?: BlocksRichHtmlContext): string {
  return blocks.map((block) => blockToHtml(block, context)).filter((html) => html.length > 0).join('');
}

export function blocksPlainText(blocks: readonly (Block | JsonObject)[]): string {
  const parts = blocks.map((block) => blockPlainText(block)).filter((text) => text.length > 0);
  return parts.join('\n\n');
}
