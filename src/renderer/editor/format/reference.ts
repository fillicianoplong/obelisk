import {
  ALIGNMENTS,
  DEFAULT_FONT_SIZE_PT,
  FONT_SIZES_PT,
  INDENT_FIRST_MAX_IN,
  INDENT_GRID_IN,
  INDENT_HANGING_MAX_IN,
  INDENT_LEFT_MAX_IN,
  INDENT_LEFT_MIN_IN,
  INDENT_STEP_IN,
  LINE_SPACINGS,
  SPACE_BEFORE_AFTER_PT,
} from '../../../shared/schema/limits.js';

export const DEFAULT_FONT_FAMILY = 'Liberation Serif';

export { ALIGNMENTS, INDENT_LEFT_MAX_IN, INDENT_LEFT_MIN_IN, INDENT_STEP_IN, LINE_SPACINGS, SPACE_BEFORE_AFTER_PT };

export const FONT_SIZE_PT = FONT_SIZES_PT;

export const DEFAULT_FONT_SIZE = DEFAULT_FONT_SIZE_PT;

/** Default colors when the user picks Text color or Highlight from the menu. */
export const DEFAULT_TEXT_COLOR = '#B3261E';
export const DEFAULT_HIGHLIGHT_COLOR = '#F3E3A1';

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

/** A toolbar id `prefix` or `prefix:#rrggbb`. Null when the id is a different command. */
export function pickedColor(menuId: string, prefix: string, fallback: string): string | null {
  if (menuId === prefix) {
    return fallback;
  }
  const lead = `${prefix}:`;
  if (!menuId.startsWith(lead)) {
    return null;
  }
  const color = menuId.slice(lead.length);
  return HEX_COLOR.test(color) ? color.toLowerCase() : null;
}

import { BUNDLED_FONT_FAMILIES, BUNDLED_FONT_FAMILY_NAMES } from '../../../shared/fonts/manifest.js';

export { BUNDLED_FONT_FAMILY_NAMES as BUNDLED_FONT_FAMILIES };

const FONT_BY_MENU_ID: Record<string, string> = Object.fromEntries(
  BUNDLED_FONT_FAMILIES.map((row) => [row.menuId, row.family]),
);

export function fontFamilyFromMenuId(menuId: string): string | null {
  return FONT_BY_MENU_ID[menuId] ?? null;
}

export function fontSizeFromMenuId(menuId: string): number | null {
  const match = /^format-size-(\d+)$/.exec(menuId);
  if (match === null) {
    return null;
  }
  const size = Number(match[1]);
  return (FONT_SIZE_PT as readonly number[]).includes(size) ? size : null;
}

export function stepIndentInches(
  current: number,
  deltaSteps: number,
  min = INDENT_LEFT_MIN_IN,
  max = INDENT_LEFT_MAX_IN,
): number {
  // Add the command step to the stored value. A quarter-inch indent from an
  // older file stays on the storage grid instead of snapping to a half inch.
  const raw = current + deltaSteps * INDENT_STEP_IN;
  const clamped = Math.min(max, Math.max(min, raw));
  const units = Math.round(clamped / INDENT_GRID_IN);
  const minUnits = Math.ceil(min / INDENT_GRID_IN - 1e-9);
  const maxUnits = Math.floor(max / INDENT_GRID_IN + 1e-9);
  return Math.min(maxUnits, Math.max(minUnits, units)) * INDENT_GRID_IN;
}

function indentFromMenuId(
  menuId: string,
  prefix: string,
  min: number,
  max: number,
): number | null {
  const match = new RegExp(`^${prefix}-(\\d+(?:-\\d+)?)$`).exec(menuId);
  if (match === null) {
    return null;
  }
  const inches = Number(match[1].replace('-', '.'));
  if (!Number.isFinite(inches) || inches < min || inches > max) {
    return null;
  }
  const steps = inches / INDENT_GRID_IN;
  if (Math.abs(steps - Math.round(steps)) > 1e-6) {
    return null;
  }
  return inches;
}

export function alignmentFromMenuId(menuId: string): (typeof ALIGNMENTS)[number] | null {
  const map: Record<string, (typeof ALIGNMENTS)[number]> = {
    'format-align-left': 'left',
    'format-align-center': 'center',
    'format-align-right': 'right',
    'format-align-justify': 'justify',
  };
  return map[menuId] ?? null;
}

export function lineSpacingFromMenuId(menuId: string): (typeof LINE_SPACINGS)[number] | null {
  const map: Record<string, (typeof LINE_SPACINGS)[number]> = {
    'format-line-single': 'single',
    'format-line-115': '1.15',
    'format-line-125': '1.25',
    'format-line-150': '1.5',
    'format-line-double': 'double',
  };
  return map[menuId] ?? null;
}

export const TOOLBAR_LINE_SPACING_MENU_IDS = [
  'format-line-single',
  'format-line-115',
  'format-line-150',
  'format-line-double',
  'format-line-250',
  'format-line-300',
] as const;

export function lineSpacingFieldsFromMenuId(menuId: string): Record<string, unknown> | null {
  const preset = lineSpacingFromMenuId(menuId);
  if (preset !== null) {
    return { lineSpacing: preset, lineSpacingAt: null };
  }
  if (menuId === 'format-line-250') {
    return { lineSpacing: 'multiple', lineSpacingAt: 2.5 };
  }
  if (menuId === 'format-line-300') {
    return { lineSpacing: 'multiple', lineSpacingAt: 3 };
  }
  return null;
}

export function toolbarLineSpacingMenuId(rule: string, at: number | null): string | null {
  if (rule === 'multiple' && at !== null) {
    if (Math.abs(at - 2.5) < 0.01) {
      return 'format-line-250';
    }
    if (Math.abs(at - 3) < 0.01) {
      return 'format-line-300';
    }
    return null;
  }
  const map: Record<string, string> = {
    single: 'format-line-single',
    '1.15': 'format-line-115',
    '1.5': 'format-line-150',
    double: 'format-line-double',
  };
  return map[rule] ?? null;
}

export function spaceBeforeFromMenuId(menuId: string): (typeof SPACE_BEFORE_AFTER_PT)[number] | null {
  const match = /^format-space-before-(\d+)$/.exec(menuId);
  if (match === null) {
    return null;
  }
  const value = Number(match[1]);
  return (SPACE_BEFORE_AFTER_PT as readonly number[]).includes(value) ? value as (typeof SPACE_BEFORE_AFTER_PT)[number] : null;
}

export function spaceAfterFromMenuId(menuId: string): (typeof SPACE_BEFORE_AFTER_PT)[number] | null {
  const match = /^format-space-after-(\d+)$/.exec(menuId);
  if (match === null) {
    return null;
  }
  const value = Number(match[1]);
  return (SPACE_BEFORE_AFTER_PT as readonly number[]).includes(value) ? value as (typeof SPACE_BEFORE_AFTER_PT)[number] : null;
}

export function leftIndentFromMenuId(menuId: string): number | null {
  return indentFromMenuId(menuId, 'format-indent-left', INDENT_LEFT_MIN_IN, INDENT_LEFT_MAX_IN);
}

export function firstLineIndentFromMenuId(menuId: string): number | null {
  return indentFromMenuId(menuId, 'format-indent-first', INDENT_LEFT_MIN_IN, INDENT_FIRST_MAX_IN);
}

export function hangingIndentFromMenuId(menuId: string): number | null {
  return indentFromMenuId(menuId, 'format-indent-hanging', INDENT_LEFT_MIN_IN, INDENT_HANGING_MAX_IN);
}
