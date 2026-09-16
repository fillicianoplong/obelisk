import { readPngSize } from '../../codec/images/png.js';

const BODY_PX_AT_EXPORT = 32;
const FORMULA_DISPLAY_HEIGHT_PX = 48;

export function imagePixels(
  data: Buffer,
  widthInches: number,
): { width: number; height: number } {
  const header = readPngSize(data);
  const targetWidthPx = Math.max(1, Math.round(widthInches * 96));
  if (!header.ok) {
    return { width: targetWidthPx, height: Math.round(targetWidthPx * 0.75) };
  }
  const aspect = header.size.height / header.size.width;
  const width = targetWidthPx;
  const height = Math.max(1, Math.round(width * aspect));
  return { width, height };
}

export function formulaPixels(data: Buffer, display: boolean): { width: number; height: number } {
  const header = readPngSize(data);
  const targetHeight = display ? FORMULA_DISPLAY_HEIGHT_PX : BODY_PX_AT_EXPORT;
  if (!header.ok || header.size.height < 1) {
    return { width: targetHeight * 3, height: targetHeight };
  }
  const scale = targetHeight / header.size.height;
  return {
    width: Math.max(1, Math.round(header.size.width * scale)),
    height: targetHeight,
  };
}