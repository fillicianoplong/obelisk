import type { DocumentMessage, ExportAssets, JsonObject } from '../../../shared/ipc/types.js';
import { diagramExportPng } from './diagram-png.js';
import { formulaPngFromLatex } from './formula-png.js';

const IMAGE_TYPES = new Set(['image', 'diagram', 'drawing', 'signature']);
const FORMULA_TYPES = new Set(['formula', 'equation']);

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

async function firstFrameFromBlob(blob: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return null;
    }
    ctx.drawImage(bitmap, 0, 0);
    const out = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((value) => resolve(value), 'image/png');
    });
    if (out === null) {
      return null;
    }
    const bytes = new Uint8Array(await out.arrayBuffer());
    return bytesToBase64(bytes);
  } catch {
    return null;
  }
}

async function pngFromEditor(blockId: string): Promise<string | null> {
  const selector = `[data-block-id="${CSS.escape(blockId)}"]`;
  const candidates = document.querySelectorAll(selector);
  for (const node of candidates) {
    const img = node.querySelector('img');
    if (img instanceof HTMLImageElement && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (ctx !== null) {
        ctx.drawImage(img, 0, 0);
        const out = await new Promise<Blob | null>((resolve) => {
          canvas.toBlob((value) => resolve(value), 'image/png');
        });
        if (out !== null) {
          return bytesToBase64(new Uint8Array(await out.arrayBuffer()));
        }
      }
    }
    if (img instanceof HTMLImageElement && img.currentSrc.startsWith('blob:')) {
      const response = await fetch(img.currentSrc);
      const blob = await response.blob();
      return firstFrameFromBlob(blob);
    }
    const canvas = node.querySelector('canvas');
    if (canvas instanceof HTMLCanvasElement) {
      const out = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((value) => resolve(value), 'image/png');
      });
      if (out !== null) {
        const bytes = new Uint8Array(await out.arrayBuffer());
        return bytesToBase64(bytes);
      }
    }
  }
  return null;
}

async function formulaMathml(latex: string): Promise<string | null> {
  if (latex.length < 1) {
    return null;
  }
  try {
    const katex = await import('katex');
    return katex.default.renderToString(latex, {
      output: 'mathml',
      throwOnError: false,
      trust: false,
      maxSize: 50,
      maxExpand: 1000,
      strict: (errorCode) => (errorCode === 'htmlExtension' ? 'error' : 'ignore'),
      macros: {},
    });
  } catch {
    return null;
  }
}

// OBL-66: gather export and print assets in block order at run time.
export async function prepareExportAssets(document: DocumentMessage): Promise<ExportAssets> {
  const mathml: string[] = [];
  const formulaPngs: string[] = [];
  const firstFramePngs: string[] = [];
  for (const block of document.blocks) {
    if (!isRecord(block) || typeof block.type !== 'string') {
      continue;
    }
    if (FORMULA_TYPES.has(block.type)) {
      const latex = typeof block.latex === 'string' ? block.latex : '';
      const ml = await formulaMathml(latex);
      mathml.push(ml ?? '');
      let png = (typeof block.id === 'string' ? await pngFromEditor(block.id) : null)
        ?? await formulaPngFromLatex(latex);
      if (png !== null && png.length < 256) {
        png = null;
      }
      formulaPngs.push(png ?? '');
      continue;
    }
    if (block.type === 'diagram') {
      const png = typeof block.id === 'string' ? await pngFromEditor(block.id) : null;
      firstFramePngs.push(png ?? (await diagramExportPng()));
      continue;
    }
    if (IMAGE_TYPES.has(block.type)) {
      const png = typeof block.id === 'string' ? await pngFromEditor(block.id) : null;
      firstFramePngs.push(png ?? '');
    }
  }
  return { mathml, formulaPngs, firstFramePngs, images: [] };
}