import type { DrawingLayer } from '../schema/types.js';
import { renderStrokesSvg } from './render.js';

function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) {
    return null;
  }
  const meta = dataUrl.slice(0, comma);
  const data = dataUrl.slice(comma + 1);
  if (meta.includes(';base64')) {
    const binary = atob(data);
    const out = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      out[index] = binary.charCodeAt(index);
    }
    return out;
  }
  const encoded = encodeURIComponent(data);
  const decoded = decodeURIComponent(encoded);
  return new TextEncoder().encode(decoded);
}

export async function flattenImageWithDrawing(
  doc: Document,
  imageBytes: Uint8Array,
  mime: string,
  layer: DrawingLayer,
): Promise<Uint8Array | null> {
  const copy = new Uint8Array(imageBytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = doc.createElement('img');
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image decode failed'));
      img.src = url;
    });
    const width = layer.width > 0 ? layer.width : image.naturalWidth;
    const height = layer.height > 0 ? layer.height : image.naturalHeight;
    const canvas = doc.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return null;
    }
    ctx.drawImage(image, 0, 0, width, height);
    if (layer.strokes.length > 0) {
      const svg = renderStrokesSvg(doc, width, height, layer.strokes, { forExport: true });
      const svgBlob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
      const svgUrl = URL.createObjectURL(svgBlob);
      try {
        const overlay = await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = doc.createElement('img');
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('SVG rasterize failed'));
          img.src = svgUrl;
        });
        ctx.drawImage(overlay, 0, 0, width, height);
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    }
    const dataUrl = canvas.toDataURL('image/png');
    return dataUrlToBytes(dataUrl);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}