import type { JsonObject } from '../../../shared/ipc/types.js';
import { MARGIN_MAX_IN, MARGIN_MIN_IN } from '../../../shared/schema/limits.js';
import {
  HEADER_FOOTER_MARGIN_TWIPS,
  LETTER_HEIGHT_TWIPS,
  LETTER_WIDTH_TWIPS,
  TWIPS_PER_INCH,
} from './constants.js';

export interface PageTwips {
  width: number;
  height: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
}

function marginTwips(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.min(MARGIN_MAX_IN, Math.max(MARGIN_MIN_IN, value));
  return Math.round(clamped * TWIPS_PER_INCH);
}

export function pageTwipsFromDocument(page: JsonObject): PageTwips {
  const margins = (typeof page.margins === 'object' && page.margins !== null && !Array.isArray(page.margins))
    ? page.margins as JsonObject
    : {};
  const marginFallback = TWIPS_PER_INCH;
  const marginTop = marginTwips(margins.top, marginFallback);
  const marginRight = marginTwips(margins.right, marginFallback);
  const marginBottom = marginTwips(margins.bottom, marginFallback);
  const marginLeft = marginTwips(margins.left, marginFallback);

  const portrait = page.orientation !== 'landscape';
  const width = portrait ? LETTER_WIDTH_TWIPS : LETTER_HEIGHT_TWIPS;
  const height = portrait ? LETTER_HEIGHT_TWIPS : LETTER_WIDTH_TWIPS;

  return {
    width,
    height,
    marginTop,
    marginRight,
    marginBottom,
    marginLeft,
  };
}

export function contentWidthTwips(page: PageTwips): number {
  return page.width - page.marginLeft - page.marginRight;
}

export function sectionMargins(page: PageTwips) {
  return {
    top: page.marginTop,
    right: page.marginRight,
    bottom: page.marginBottom,
    left: page.marginLeft,
    header: HEADER_FOOTER_MARGIN_TWIPS,
    footer: HEADER_FOOTER_MARGIN_TWIPS,
  };
}