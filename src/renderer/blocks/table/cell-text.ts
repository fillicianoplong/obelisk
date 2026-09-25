import type { BodyInline, TableCell, TextMarks } from '../../../shared/schema/types.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function marksOpen(marks: TextMarks | undefined): { open: string[]; close: string[] } {
  const open: string[] = [];
  const close: string[] = [];
  if (!marks) {
    return { open, close };
  }
  if (marks.bold) {
    open.push('<b>');
    close.unshift('</b>');
  }
  if (marks.italic) {
    open.push('<i>');
    close.unshift('</i>');
  }
  if (marks.underline) {
    open.push('<u>');
    close.unshift('</u>');
  }
  if (marks.strike) {
    open.push('<s>');
    close.unshift('</s>');
  }
  if (marks.code) {
    open.push('<code>');
    close.unshift('</code>');
  }
  return { open, close };
}

export function inlinesToHtml(content: readonly BodyInline[]): string {
  let html = '';
  for (const part of content) {
    if (part.type !== 'text' && part.type !== 'link') {
      continue;
    }
    const { open, close } = part.type === 'text' ? marksOpen(part.marks) : { open: [], close: [] };
    html += `${open.join('')}${escapeHtml(part.text)}${close.join('')}`;
  }
  return html;
}

function marksFromElement(el: HTMLElement): TextMarks {
  const marks: TextMarks = {};
  let node: HTMLElement | null = el;
  while (node !== null) {
    const tag = node.tagName;
    if (tag === 'B' || tag === 'STRONG') {
      marks.bold = true;
    }
    if (tag === 'I' || tag === 'EM') {
      marks.italic = true;
    }
    if (tag === 'U') {
      marks.underline = true;
    }
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') {
      marks.strike = true;
    }
    if (tag === 'CODE') {
      marks.code = true;
    }
    node = node.parentElement;
  }
  return marks;
}

function collectInlines(node: Node, inherited: TextMarks, out: BodyInline[]): void {
  if (node.nodeType === 3) {
    const text = node.textContent ?? '';
    if (text.length === 0) {
      return;
    }
    const marks = Object.keys(inherited).length > 0 ? { ...inherited } : undefined;
    out.push({ type: 'text', text, marks });
    return;
  }
  if (!(node instanceof HTMLElement)) {
    return;
  }
  const next = { ...inherited, ...marksFromElement(node) };
  for (const child of node.childNodes) {
    collectInlines(child, next, out);
  }
}

export function inlinesFromHtml(html: string): BodyInline[] {
  if (html.trim().length === 0) {
    return [];
  }
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstChild;
  if (!(root instanceof HTMLElement)) {
    return [{ type: 'text', text: html }];
  }
  const out: BodyInline[] = [];
  for (const child of root.childNodes) {
    collectInlines(child, {}, out);
  }
  return out.length > 0 ? out : [{ type: 'text', text: root.textContent ?? '' }];
}

export function mergeRuns(inlines: BodyInline[]): BodyInline[] {
  const merged: BodyInline[] = [];
  for (const part of inlines) {
    if (part.type !== 'text') {
      merged.push(part);
      continue;
    }
    const prev = merged[merged.length - 1];
    if (prev?.type === 'text' && JSON.stringify(prev.marks ?? {}) === JSON.stringify(part.marks ?? {})) {
      prev.text += part.text;
    } else {
      merged.push({ ...part });
    }
  }
  return merged;
}

export function cellPlainText(cell: TableCell): string {
  if (cell.kind === 'formula') {
    return cell.source;
  }
  let text = '';
  for (const part of cell.content) {
    if (part.type === 'text' || part.type === 'link') {
      text += part.text;
    }
  }
  return text;
}

export function textCellFromPlain(text: string): TableCell {
  const trimmed = text;
  if (trimmed.length > 0 && trimmed.startsWith('=')) {
    return { kind: 'formula', source: trimmed };
  }
  if (trimmed.length === 0) {
    return { kind: 'text', content: [] };
  }
  return { kind: 'text', content: [{ type: 'text', text: trimmed }] };
}

export function textCellFromInlines(content: BodyInline[]): TableCell {
  return { kind: 'text', content: content.slice() };
}