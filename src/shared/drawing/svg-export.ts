import type { Stroke } from '../schema/types.js';
import { strokeSvgAttributes } from './render.js';

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}

function polylineMarkup(stroke: Stroke): string {
  const attrs = strokeSvgAttributes(stroke, { forExport: true });
  const parts: string[] = [];
  for (const [key, value] of Object.entries(attrs)) {
    parts.push(`${key}="${escapeAttr(value)}"`);
  }
  return `<polyline ${parts.join(' ')} />`;
}

export function drawingBlockToSvg(block: {
  width: number;
  height: number;
  strokes: readonly Stroke[];
}): string {
  const width = Math.max(1, Math.round(block.width));
  const height = Math.max(1, Math.round(block.height));
  const body = block.strokes.map((stroke) => polylineMarkup(stroke)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">${body}</svg>`;
}