import { crc32, deflateSync } from 'node:zlib';
import type { Stroke } from '../../shared/schema/types.js';
import { HIGHLIGHTER_COLORS } from '../../shared/drawing/strokes.js';
import { strokeExportColor } from '../../shared/drawing/colors.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_EDGE = 2000;

export interface StrokeRaster {
  width: number;
  height: number;
  strokes: readonly Stroke[];
}

function pngChunk(type: string, data: Buffer): Buffer {
  const name = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0, 0);
  return Buffer.concat([length, name, data, crc]);
}

export function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const offset = y * (stride + 1);
    raw[offset] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), offset + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function parseHex(color: string): { r: number; g: number; b: number } {
  const match = /^#([0-9A-Fa-f]{6})$/.exec(strokeExportColor(color));
  if (match === null) {
    return { r: 0, g: 0, b: 0 };
  }
  const value = Number.parseInt(match[1] ?? '000000', 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

function strokeAlpha(color: string): number {
  const key = color.toLowerCase();
  for (const entry of HIGHLIGHTER_COLORS) {
    if (entry.toLowerCase() === key) {
      return 0.45;
    }
  }
  return 1;
}

function stamp(
  pixels: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): void {
  const rad = Math.max(0.5, radius);
  const minX = Math.max(0, Math.floor(cx - rad));
  const maxX = Math.min(width - 1, Math.ceil(cx + rad));
  const minY = Math.max(0, Math.floor(cy - rad));
  const maxY = Math.min(height - 1, Math.ceil(cy + rad));
  const limit = rad * rad;
  const keep = 1 - alpha;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > limit) {
        continue;
      }
      const index = (y * width + x) * 4;
      const prevA = (pixels[index + 3] ?? 0) / 255;
      const outA = alpha + prevA * keep;
      pixels[index] = outA > 0 ? Math.round((r * alpha + (pixels[index] ?? 0) * prevA * keep) / outA) : 0;
      pixels[index + 1] = outA > 0 ? Math.round((g * alpha + (pixels[index + 1] ?? 0) * prevA * keep) / outA) : 0;
      pixels[index + 2] = outA > 0 ? Math.round((b * alpha + (pixels[index + 2] ?? 0) * prevA * keep) / outA) : 0;
      pixels[index + 3] = Math.round(outA * 255);
    }
  }
}

function paintStroke(
  pixels: Uint8Array,
  width: number,
  height: number,
  scale: number,
  stroke: Stroke,
): void {
  if (!Array.isArray(stroke.points) || stroke.points.length === 0) {
    return;
  }
  const radius = Math.max(0.5, (typeof stroke.width === 'number' ? stroke.width : 2) / 2) * scale;
  const { r, g, b } = parseHex(typeof stroke.color === 'string' ? stroke.color : '#000000');
  const alpha = strokeAlpha(typeof stroke.color === 'string' ? stroke.color : '#000000');
  const points = stroke.points;
  const first = points[0];
  if (first === undefined) {
    return;
  }
  if (points.length === 1) {
    stamp(pixels, width, height, first.x * scale, first.y * scale, radius, r, g, b, alpha);
    return;
  }
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];
    if (start === undefined || end === undefined) {
      continue;
    }
    const x0 = start.x * scale;
    const y0 = start.y * scale;
    const dx = end.x * scale - x0;
    const dy = end.y * scale - y0;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(0.5, radius * 0.5)));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      stamp(pixels, width, height, x0 + dx * t, y0 + dy * t, radius, r, g, b, alpha);
    }
  }
}

export function rasterSize(width: number, height: number): { width: number; height: number; scale: number } {
  const rawWidth = Number.isFinite(width) ? Math.round(width) : 1;
  const rawHeight = Number.isFinite(height) ? Math.round(height) : 1;
  const edge = Math.max(rawWidth, rawHeight, 1);
  const scale = edge > MAX_EDGE ? MAX_EDGE / edge : 1;
  return {
    width: Math.max(1, Math.round(rawWidth * scale)),
    height: Math.max(1, Math.round(rawHeight * scale)),
    scale,
  };
}

export function rasterizeStrokesRgba(block: StrokeRaster): { width: number; height: number; rgba: Uint8Array } {
  const size = rasterSize(block.width, block.height);
  const rgba = new Uint8Array(size.width * size.height * 4);
  rgba.fill(0);
  for (const stroke of block.strokes) {
    paintStroke(rgba, size.width, size.height, size.scale, stroke);
  }
  return { width: size.width, height: size.height, rgba };
}

export function rasterizeStrokesPng(block: StrokeRaster): Buffer {
  const raster = rasterizeStrokesRgba(block);
  return encodeRgbaPng(raster.width, raster.height, raster.rgba);
}
