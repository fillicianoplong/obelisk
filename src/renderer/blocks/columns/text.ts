import type { Node as ProseNode } from 'prosemirror-model';
import type { BodyInline, NestedBlock } from '../../../shared/schema/types.js';
import { parsePayload } from '../structured/payload.js';

function textFromContent(content: unknown): string {
  if (!Array.isArray(content)) {
    return '';
  }
  let text = '';
  for (const part of content) {
    if (typeof part !== 'object' || part === null || Array.isArray(part)) {
      continue;
    }
    const record = part as BodyInline;
    if ((record.type === 'text' || record.type === 'link') && 'text' in record) {
      text += record.text;
    }
  }
  return text;
}

export function nestedBlockPlainText(block: NestedBlock): string {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
    case 'quote':
      return textFromContent(block.content);
    case 'code':
      return block.text ?? '';
    default:
      return '';
  }
}

export function columnsPlainTextFromPayload(payload: unknown): string {
  const data = typeof payload === 'object' && payload !== null ? payload as { columns?: unknown } : {};
  const columns = Array.isArray(data.columns) ? data.columns : [];
  const lines: string[] = [];
  for (const column of columns) {
    if (typeof column !== 'object' || column === null || Array.isArray(column)) {
      continue;
    }
    const blocks = Array.isArray((column as { blocks?: unknown }).blocks)
      ? (column as { blocks: NestedBlock[] }).blocks
      : [];
    for (const block of blocks) {
      const text = nestedBlockPlainText(block);
      if (text.length > 0) {
        lines.push(text);
      }
    }
  }
  return lines.join('\n');
}

export function columnsPlainTextFromNode(node: ProseNode): string {
  if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'columns') {
    return '';
  }
  return columnsPlainTextFromPayload(parsePayload(node.attrs.payload));
}

export function documentColumnsPlainText(doc: ProseNode): string {
  const parts: string[] = [];
  doc.forEach((node) => {
    const text = columnsPlainTextFromNode(node);
    if (text.length > 0) {
      parts.push(text);
    }
  });
  return parts.join('\n');
}