import { BorderStyle } from 'docx';
import {
  DEFAULT_FONT_SIZE_PT,
  INDENT_STEP_IN,
  LETTER_HEIGHT_IN,
  LETTER_WIDTH_IN,
} from '../../../shared/schema/limits.js';
import { DEFAULT_DEFAULT_FONT } from '../../preferences/defaults.js';

export const TWIPS_PER_INCH = 1440;
export const TWIPS_PER_POINT = 20;
export const INDENT_STEP_TWIPS = Math.round(INDENT_STEP_IN * TWIPS_PER_INCH);

export const LETTER_WIDTH_TWIPS = Math.round(LETTER_WIDTH_IN * TWIPS_PER_INCH);
export const LETTER_HEIGHT_TWIPS = Math.round(LETTER_HEIGHT_IN * TWIPS_PER_INCH);

export const HEADER_FOOTER_MARGIN_TWIPS = 720;

export const SYMBOL_FONT = 'Segoe UI Symbol';
export const CODE_FONT = 'Liberation Mono';
export const BODY_FONT = DEFAULT_DEFAULT_FONT;
export const BODY_SIZE_HALF_PT = DEFAULT_FONT_SIZE_PT * 2;

// App table grid is 1px #9AA4B2. Word sizes borders in eighths of a point; 6 is 0.75pt.
export const TABLE_BORDER = { style: BorderStyle.SINGLE, size: 6, color: '9AA4B2' };