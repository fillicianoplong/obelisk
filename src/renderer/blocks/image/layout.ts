/** Letter text column width with 1 inch margins (FR-50). */
export const IMAGE_TEXT_WIDTH_IN = 6.5;

const PX_PER_IN = 96;

export const IMAGE_MIN_WIDTH_IN = 0.25;

export function snapImageWidthToColumn(inches: number): number {
  const rounded = Math.round(inches * 1000) / 1000;
  if (rounded >= IMAGE_TEXT_WIDTH_IN - 0.05) {
    return IMAGE_TEXT_WIDTH_IN;
  }
  return rounded;
}

export function clampImageWidthInches(inches: number): number {
  const rounded = Math.round(inches * 1000) / 1000;
  if (rounded <= 0) {
    return IMAGE_MIN_WIDTH_IN;
  }
  return snapImageWidthToColumn(Math.max(IMAGE_MIN_WIDTH_IN, Math.min(rounded, IMAGE_TEXT_WIDTH_IN)));
}

export function clampImageHeightInches(inches: number): number {
  const rounded = Math.round(inches * 1000) / 1000;
  if (rounded <= 0) {
    return IMAGE_MIN_WIDTH_IN;
  }
  return Math.max(IMAGE_MIN_WIDTH_IN, Math.min(rounded, IMAGE_TEXT_WIDTH_IN * 4));
}

/** A pasted or measured width. Tiny images stay their real size; wide ones stop at the text column. */
export function fitImageWidthInches(inches: number): number {
  const rounded = Math.round(inches * 1000) / 1000;
  if (!(rounded > 0)) {
    return IMAGE_MIN_WIDTH_IN;
  }
  return Math.min(rounded, IMAGE_TEXT_WIDTH_IN);
}

export function naturalWidthInches(pixelWidth: number): number {
  return fitImageWidthInches(pixelWidth / PX_PER_IN);
}

/** A length in inches that grows and shrinks with the page zoom, the way text does. */
export function zoomedInches(inches: number): string {
  return `calc(${inches}in * var(--page-zoom, 1))`;
}

/** The page zoom as a factor, 1 at 100%. */
export function pageZoomFactor(element: Element): number {
  const raw = element.ownerDocument.defaultView?.getComputedStyle(element).getPropertyValue('--page-zoom') ?? '';
  const factor = Number.parseFloat(raw);
  return Number.isFinite(factor) && factor > 0 ? factor : 1;
}

export function pixelsPerInch(): number {
  return PX_PER_IN;
}