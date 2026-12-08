import type { JsonObject } from '../../../shared/ipc/types.js';
import { AlignmentType, LineRuleType, type IParagraphOptions } from 'docx';
import {
  LETTER_WIDTH_TWIPS,
  TWIPS_PER_INCH,
  TWIPS_PER_POINT,
} from './constants.js';
import { DEFAULT_SPACE_AFTER_TWIPS, textLineSpacing } from './spacing.js';

export { DEFAULT_SPACE_AFTER_PT } from './spacing.js';

const LINE_SPACING: Record<string, number> = {
  single: 240,
  '1.15': 276,
  '1.5': 360,
  double: 480,
};

function alignment(value: unknown): (typeof AlignmentType)[keyof typeof AlignmentType] {
  switch (value) {
    case 'center':
      return AlignmentType.CENTER;
    case 'right':
      return AlignmentType.RIGHT;
    case 'justify':
      return AlignmentType.JUSTIFIED;
    default:
      return AlignmentType.LEFT;
  }
}

function indentTwips(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.round(value * TWIPS_PER_INCH);
}

export function paragraphOptions(block: JsonObject): IParagraphOptions {
  const indents = (typeof block.indents === 'object' && block.indents !== null && !Array.isArray(block.indents))
    ? block.indents as JsonObject
    : {};
  const preset = typeof block.lineSpacing === 'string' ? block.lineSpacing : '';
  const line = LINE_SPACING[preset] ?? 240;
  const before = typeof block.spaceBefore === 'number' ? block.spaceBefore * TWIPS_PER_POINT : 0;
  const after = typeof block.spaceAfter === 'number' && block.spaceAfter > 0
    ? block.spaceAfter * TWIPS_PER_POINT
    : DEFAULT_SPACE_AFTER_TWIPS;
  const baseSpacing = textLineSpacing(before, after);
  const spacing = preset === 'double'
    ? { ...baseSpacing, line, lineRule: LineRuleType.EXACT }
    : { ...baseSpacing, line };
  return {
    alignment: alignment(block.align),
    spacing,
    indent: {
      left: indentTwips(indents.left),
      firstLine: indentTwips(indents.first),
      hanging: indentTwips(indents.hanging),
    },
  };
}

export function columnWidthsTwips(shares: readonly number[], textWidth: number): number[] {
  const sum = shares.reduce((total, share) => total + share, 0);
  if (sum <= 0) {
    const even = Math.floor(textWidth / Math.max(1, shares.length));
    return shares.map(() => even);
  }
  return shares.map((share) => Math.max(1, Math.round((share / sum) * textWidth)));
}

export { LETTER_WIDTH_TWIPS };