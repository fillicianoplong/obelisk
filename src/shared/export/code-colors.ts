import type { CodeTokenKind } from '../code/highlight.js';

export const EXPORT_CODE_FONT = 'Consolas';
export const EXPORT_CODE_COLORS: Record<CodeTokenKind, string> = {
  keyword: '8F1FB0',
  type: '116E85',
  string: 'A31515',
  number: '0B6B45',
  comment: '55754A',
  preprocessor: '8A5A00',
  function: '6E551F',
  punctuation: '5B6574',
  property: '0B5CAD',
  tag: '0B4FA8',
  attribute: '0B6A8A',
};