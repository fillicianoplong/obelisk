import { renderDiagramSource } from '../../blocks/diagram/render.js';
import { pngFromSvg } from './svg-png.js';

function diagramStyleNonce(): string {
  const nonce = (globalThis as { window?: { obeliskStyleNonce?: string } }).window?.obeliskStyleNonce;
  return typeof nonce === 'string' && nonce.length > 0 ? nonce : '';
}

/** PNG of the Mermaid source, using the export palette. Empty when it cannot be drawn. */
export async function diagramExportPng(source: string): Promise<string> {
  const trimmed = source.trim();
  if (trimmed.length === 0 || typeof document === 'undefined') {
    return '';
  }
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#ffffff';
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
