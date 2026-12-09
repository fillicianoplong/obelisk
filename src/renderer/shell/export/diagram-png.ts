import type { DiagramCanvas } from '../../../shared/diagram/shape-model.js';
import { drawDemoFlowchart } from '../../../shared/print/diagram-draw.js';
import { drawShapeDiagram } from '../../blocks/diagram/shape-draw.js';
import { renderDiagramSource } from '../../blocks/diagram/render.js';
import { pngFromSvg } from './svg-png.js';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

function diagramStyleNonce(): string {
  const nonce = (globalThis as { window?: { obeliskStyleNonce?: string } }).window?.obeliskStyleNonce;
  return typeof nonce === 'string' && nonce.length > 0 ? nonce : '';
}

export async function shapeDiagramPng(canvas: DiagramCanvas): Promise<string> {
  const surface = document.createElement('canvas');
  surface.width = canvas.width;
  surface.height = canvas.height;
  const ctx = surface.getContext('2d');
  if (ctx === null) {
    return '';
  }
  drawShapeDiagram(ctx, canvas);
  return blobToBase64(surface);
}

/** PNG of the Mermaid source, using the export palette. Empty when it cannot be drawn. */
async function mermaidDiagramPng(source: string): Promise<string> {
  const trimmed = source.trim();
  if (trimmed.length === 0 || typeof document === 'undefined') {
    return '';
  }
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;background:transparent';
  document.body.append(host);
  try {
    const result = await renderDiagramSource(trimmed, 'word-export', host, diagramStyleNonce(), 'export');
    if (!result.ok) {
      return '';
    }
    const svg = host.querySelector('svg');
    if (!(svg instanceof SVGSVGElement)) {
      return '';
    }
    return (await pngFromSvg(svg)) ?? '';
  } catch {
    return '';
  } finally {
    host.remove();
  }
}

/**
 * Theme-independent diagram raster for export (stroke uses print colours).
 * With a Mermaid source it draws that source; without one it draws the sample flowchart.
 */
export async function diagramExportPng(source?: string): Promise<string> {
  if (source !== undefined) {
    return mermaidDiagramPng(source);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 120;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return '';
  }
  drawDemoFlowchart(ctx, canvas.width, canvas.height);
  return blobToBase64(canvas);
}

async function blobToBase64(canvas: HTMLCanvasElement): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/png');
  });
  if (blob === null) {
    return '';
  }
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}
