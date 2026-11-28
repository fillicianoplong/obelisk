import { LineRuleType, type ISpacingProperties } from 'docx';
import { TWIPS_PER_POINT } from './constants.js';

export const DEFAULT_SPACE_AFTER_PT = 8;
export const DEFAULT_SPACE_AFTER_TWIPS = DEFAULT_SPACE_AFTER_PT * TWIPS_PER_POINT;

const BODY_LINE = 276;

/** Body paragraphs: 1.15 line spacing with an explicit auto rule (not exact height). */
export function textLineSpacing(
  before = 0,
  after: number = DEFAULT_SPACE_AFTER_TWIPS,
): ISpacingProperties {
  return {
    before,
    after,
    line: BODY_LINE,
    lineRule: LineRuleType.AUTO,
  };
}

/** Blocks that must grow with inline drawings or Office Math (no `w:line`). */
export function floatedBlockSpacing(
  before: number = DEFAULT_SPACE_AFTER_TWIPS,
  after: number = DEFAULT_SPACE_AFTER_TWIPS,
): ISpacingProperties {
  return { before, after };
}

export function spaceAfterOnly(after: number = DEFAULT_SPACE_AFTER_TWIPS): ISpacingProperties {
  return { after };
}

export function headingTitleSpacing(): ISpacingProperties {
  return textLineSpacing(0, 18 * TWIPS_PER_POINT);
}

export function heading1Spacing(): ISpacingProperties {
  return textLineSpacing(18 * TWIPS_PER_POINT, DEFAULT_SPACE_AFTER_TWIPS);
}

export function heading2Spacing(): ISpacingProperties {
  return textLineSpacing(9 * TWIPS_PER_POINT, DEFAULT_SPACE_AFTER_TWIPS);
}

export function heading3Spacing(): ISpacingProperties {
  return textLineSpacing(8 * TWIPS_PER_POINT, DEFAULT_SPACE_AFTER_TWIPS);
}