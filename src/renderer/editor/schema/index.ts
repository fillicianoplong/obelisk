import { Schema } from 'prosemirror-model';
import { codeBlockSpec } from './code.js';
import { dividerSpec } from './divider.js';
import { foreignBlockSpec } from './foreign.js';
import { structuredBlockSpec } from '../../blocks/structured/schema.js';
import { headingSpec } from './heading.js';
import { dateChipSpec } from './date-chip.js';
import { inlineFormulaSpec } from './inline-formula.js';
import { inlineSpecs } from './inline.js';
import { listNodeSpecs } from './lists.js';
import { pageBreakSpec } from './page-break.js';
import { paragraphSpec } from './paragraph.js';
import { quoteSpec } from './quote.js';
import { markSpecs } from './marks.js';

const blockTypes = [
  'paragraph',
  'heading',
  'bullet_list',
  'ordered_list',
  'checklist',
  'blockquote',
  'code_block',
  'horizontal_rule',
  'page_break',
  'foreign_block',
  'structured_block',
].join(' | ');

export const editorSchema = new Schema({
  nodes: {
    doc: {
      content: `(${blockTypes})+`,
    },
    paragraph: paragraphSpec,
    heading: headingSpec,
    ...listNodeSpecs,
    blockquote: quoteSpec,
    code_block: codeBlockSpec,
    horizontal_rule: dividerSpec,
    page_break: pageBreakSpec,
    foreign_block: foreignBlockSpec,
    structured_block: structuredBlockSpec,
    date_chip: dateChipSpec,
    inline_formula: inlineFormulaSpec,
    ...inlineSpecs,
  },
  marks: markSpecs,
});

export type TextBlockKind =
  | 'paragraph'
  | 'heading'
  | 'bulleted-list'
  | 'numbered-list'
  | 'checklist'
  | 'quote'
  | 'code'
  | 'divider'
  | 'page-break';

export const TEXT_BLOCK_KINDS: readonly TextBlockKind[] = [
  'paragraph',
  'heading',
  'bulleted-list',
  'numbered-list',
  'checklist',
  'quote',
  'code',
  'divider',
  'page-break',
];
