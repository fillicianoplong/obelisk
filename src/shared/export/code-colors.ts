import type { CodeTokenKind } from '../code/highlight.js';

export const EXPORT_CODE_FONT = 'Consolas';

/** VS Code Light+ token hex (no #) for clipboard HTML and Word export */
export const EXPORT_CODE_COLORS: Record<CodeTokenKind, string> = {
  keyword: '0000FF',
  type: '267F99',
  string: 'A31515',
  number: '098658',
  comment: '008000',
  preprocessor: 'AF00DB',
  function: '795E26',
  punctuation: '3B3B3B',
  property: '001080',
  tag: '800000',
  attribute: 'E50000',
};