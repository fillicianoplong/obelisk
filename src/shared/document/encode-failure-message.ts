import { blockAtPath } from './block-ids.js';

const BLOCK_TYPE_WORDS: Record<string, string> = {
  paragraph: 'paragraph',
  heading: 'heading',
  list: 'list',
  quote: 'quote',
  code: 'code',
  divider: 'divider',
  pageBreak: 'page break',
  table: 'table',
  image: 'image',
  formula: 'equation',
  drawing: 'drawing',
  diagram: 'diagram',
  signature: 'signature',
  columns: 'column layout',
  dateChip: 'date',
};

export function encodeFailureUserMessage(
  failure: { path: string; message: string },
  document?: { blocks?: readonly unknown[] },
): string {
  const lead = 'This document could not be saved.';
  const trimmed = failure.message.trim();
  if (trimmed.length === 0) {
    return lead;
  }
  if (trimmed === 'Block id is repeated.') {
    const type = (blockAtPath(document, failure.path) as { type?: unknown } | null)?.type;
    const word = typeof type === 'string' ? (BLOCK_TYPE_WORDS[type] ?? type) : 'block';
    const article = /^[aeiou]/i.test(word) ? 'An' : 'A';
    return `${lead} ${article} ${word} block has the same id as another block. Copy that block, delete the original, and save again.`;
  }
  const hint = blockHint(failure.path);
  const detail = fieldWords(failure.path, trimmed);
  if (hint.length > 0) {
    return `${lead} ${hint}: ${detail}`;
  }
  return `${lead} ${detail}`;
}

function blockHint(path: string): string {
  const match = /^\/blocks\/(\d+)(?:\/(.*))?$/.exec(path);
  if (match === null) {
    return '';
  }
  const rest = match[2] ?? '';
  if (rest === 'source') {
    return 'The diagram source';
  }
  if (rest.startsWith('strokes')) {
    return 'A drawing stroke';
  }
  if (rest === 'width' || rest === 'height') {
    return 'The drawing pad size';
  }
  return 'A block';
}

function fieldWords(path: string, message: string): string {
  if (message === 'Text is shorter than the minimum.' && path.endsWith('/source')) {
    return 'Add Mermaid source text, or remove the empty diagram block.';
  }
  if (message === 'Expected an integer.' && (path.endsWith('/width') || path.endsWith('/height'))) {
    return 'The drawing pad size must be a whole number of pixels.';
  }
  if (message === 'Point is outside the drawing.') {
    return 'A pen stroke extends outside the drawing pad.';
  }
  if (message === 'Text does not match the required pattern.' && path.includes('/color')) {
    return 'A stroke color must be a #RRGGBB value.';
  }
  return message;
}
