import type { DocumentMessage } from '../ipc/types.js';

function blockId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraphFields(id: number) {
  return {
    id: blockId(id),
    align: 'left' as const,
    lineSpacing: 'single' as const,
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
  };
}

/** Roughly fifty pages of body text for open, save, and export timing checks. */
export function fiftyPageDocument(): DocumentMessage {
  const blocks = [];
  const line = 'The campus fountain cools the courtyard on warm afternoons in May.';
  let id = 3;
  for (let page = 0; page < 50; page += 1) {
    for (let index = 0; index < 28; index += 1) {
      blocks.push({
        type: 'paragraph' as const,
        ...paragraphFields(id),
        content: [{ type: 'text' as const, text: `${line} Page ${page + 1} line ${index + 1}.` }],
      });
      id += 1;
    }
    if (page < 49) {
      blocks.push({ type: 'pageBreak' as const, id: blockId(id) });
      id += 1;
    }
  }
  return {
    view: 'pages',
    page: {
      paper: 'letter',
      orientation: 'portrait',
      margins: { top: 1, right: 1, bottom: 1, left: 1 },
    },
    header: { ...paragraphFields(1), content: [] },
    footer: { ...paragraphFields(2), content: [] },
    blocks,
  };
}