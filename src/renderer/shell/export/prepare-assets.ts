import type { DocumentMessage, ExportAssets, JsonObject } from '../../../shared/ipc/types.js';
import { flattenBlocksForPrint } from '../../../shared/print/flatten-blocks.js';
import type { ImageBlock } from '../../../shared/schema/types.js';
import { parseDiagramCanvas } from '../../../shared/diagram/shape-model.js';
import { diagramExportPng, shapeDiagramPng } from './diagram-png.js';
import { formulaPngFromLatex } from './formula-png.js';
import { pngFromSvg } from './svg-png.js';
import { flattenImageWithDrawing } from '../../../shared/drawing/flatten.js';
import { activeImageStore } from '../../blocks/image/assets.js';
import { rasterizeStoredImageBlock } from './image-raster.js';
import { canvasBlockExportPng } from './canvas-png.js';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

const IMAGE_TYPES = new Set(['image', 'diagram', 'drawing', 'signature', 'canvas']);
const FORMULA_TYPES = new Set(['formula', 'equation']);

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

async function pngFromImageElement(img: HTMLImageElement): Promise<string | null> {
  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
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
  if (img.currentSrc.startsWith('blob:')) {
    const response = await fetch(img.currentSrc);
    const blob = await response.blob();
    return firstFrameFromBlob(blob);
  }
  return null;
}

async function pngFromEditor(blockId: string): Promise<string | null> {
  const selector = `[data-block-id="${CSS.escape(blockId)}"]`;
  const candidates = document.querySelectorAll(selector);
  for (const node of candidates) {
    const padCanvas = node.querySelector('.drawing-pad-frame canvas');
    if (padCanvas instanceof HTMLCanvasElement) {
      const out = await new Promise<Blob | null>((resolve) => {
        padCanvas.toBlob((value) => resolve(value), 'image/png');
      });
      if (out !== null) {
        return bytesToBase64(new Uint8Array(await out.arrayBuffer()));
      }
    }
    const signatureImg = node.querySelector('img.signature-block-img');
    if (signatureImg instanceof HTMLImageElement) {
      const raster = await pngFromImageElement(signatureImg);
      if (raster !== null) {
        return raster;
      }
    }
    const canvasFrame = node.querySelector('.canvas-block .canvas-objects-stage');
    if (canvasFrame instanceof HTMLElement) {
      const frameHost = canvasFrame.closest('.canvas-frame-host');
      const rect = frameHost?.getBoundingClientRect();
      if (rect !== undefined && rect.width > 1 && rect.height > 1) {
        try {
          const surface = document.createElement('canvas');
          surface.width = Math.round(rect.width);
          surface.height = Math.round(rect.height);
          const ctx = surface.getContext('2d');
          if (ctx !== null) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, surface.width, surface.height);
            const layers = canvasFrame.querySelectorAll('.canvas-object-shell');
            for (const shell of layers) {
              if (!(shell instanceof HTMLElement)) {
                continue;
              }
              const shellRect = shell.getBoundingClientRect();
              const dx = shellRect.left - rect.left;
              const dy = shellRect.top - rect.top;
              const img = shell.querySelector('img');
              const svg = shell.querySelector('svg');
              const inkCanvas = shell.querySelector('canvas');
              if (inkCanvas instanceof HTMLCanvasElement) {
                ctx.drawImage(inkCanvas, dx, dy, shellRect.width, shellRect.height);
              } else if (img instanceof HTMLImageElement && img.naturalWidth > 0) {
                ctx.drawImage(img, dx, dy, shellRect.width, shellRect.height);
              } else if (svg instanceof SVGSVGElement) {
                const serialized = new XMLSerializer().serializeToString(svg);
                const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
                const image = new Image();
                await new Promise<void>((resolve, reject) => {
                  image.onload = () => {
                    ctx.drawImage(image, dx, dy, shellRect.width, shellRect.height);
                    resolve();
                  };
                  image.onerror = () => reject(new Error('svg'));
                  image.src = url;
                });
              }
            }
            const out = await new Promise<Blob | null>((resolve) => {
              surface.toBlob((value) => resolve(value), 'image/png');
            });
            if (out !== null) {
              return bytesToBase64(new Uint8Array(await out.arrayBuffer()));
            }
          }
        } catch {
          // fall through
        }
      }
    }
    const previewSvg = node.querySelector('.diagram-preview svg, .diagram-canvas-host svg');
    if (
      typeof previewSvg === 'object'
      && previewSvg !== null
      && 'tagName' in previewSvg
      && String((previewSvg as { tagName: string }).tagName).toLowerCase() === 'svg'
    ) {
      const png = await pngFromSvg(previewSvg as unknown as SVGSVGElement);
      if (png !== null && png.length > 0) {
        return png;
      }
    }
    const blockImg = node.querySelector('.image-block-view img, .image-frame img');
    if (blockImg instanceof HTMLImageElement) {
      const raster = await pngFromImageElement(blockImg);
      if (raster !== null) {
        return raster;
      }
    }
    const canvas = node.querySelector('canvas:not(.drawing-toolbar *)');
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

function imageNeedsRaster(image: ImageBlock): boolean {
  return image.rotation !== 0
    || image.flipHorizontal
    || image.flipVertical
    || image.drawing !== undefined;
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

/** PNG of an image with its drawing layer burned in, or null when it has no strokes. */
async function flattenedImagePng(block: JsonObject): Promise<string | null> {
  const image = block as unknown as ImageBlock;
  if (image.drawing === undefined || image.drawing.strokes.length === 0) {
    return null;
  }
  const stored = activeImageStore().get(image.sha256);
  if (stored === undefined) {
    return null;
  }
  const mime = MIME[stored.type] ?? 'image/png';
  try {
    const flattened = await flattenImageWithDrawing(document, stored.bytes, mime, image.drawing);
    return flattened === null ? null : bytesToBase64(flattened);
  } catch {
    return null;
  }
}

// OBL-66: gather export and print assets in block order at run time.
export async function prepareExportAssets(document: DocumentMessage): Promise<ExportAssets> {
  const mathml: string[] = [];
  const formulaPngs: string[] = [];
  const firstFramePngs: string[] = [];
  const images: string[] = [];
  for (const block of flattenBlocksForPrint(document)) {
    if (typeof block.type !== 'string') {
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
      const shapes = parseDiagramCanvas(block.canvas);
      if (shapes !== null) {
        const raster = await shapeDiagramPng(shapes);
        firstFramePngs.push(raster);
        images.push(raster);
        continue;
      }
      const source = typeof block.source === 'string' ? block.source : '';
      let raster = await diagramExportPng(source);
      if (raster.length < 40 && typeof block.id === 'string') {
        raster = (await pngFromEditor(block.id)) ?? '';
      }
      if (raster.length < 40) {
        raster = await diagramExportPng();
      }
      firstFramePngs.push(raster);
      images.push(raster);
      continue;
    }
    if (block.type === 'drawing') {
      const png = typeof block.id === 'string' ? await pngFromEditor(block.id) : null;
      firstFramePngs.push(png ?? '');
      images.push(png ?? '');
      continue;
    }
    if (block.type === 'canvas') {
      let raster = await canvasBlockExportPng(block);
      if (raster.length < 40 && typeof block.id === 'string') {
        raster = (await pngFromEditor(block.id)) ?? '';
      }
      firstFramePngs.push(raster);
      images.push(raster);
      continue;
    }
    if (IMAGE_TYPES.has(block.type)) {
      const drawn = block.type === 'image' ? await flattenedImagePng(block) : null;
      let png = drawn ?? (typeof block.id === 'string' ? await pngFromEditor(block.id) : null);
      let packaged = png ?? '';
      const sha256 = typeof block.sha256 === 'string' ? block.sha256 : null;
      if (sha256 !== null) {
        const stored = activeImageStore().get(sha256);
        if (stored !== undefined) {
          const image = block.type === 'image' ? (block as unknown as ImageBlock) : null;
          if (
            drawn === null
            && image !== null
            && !imageNeedsRaster(image)
            && stored.type === 'gif'
          ) {
            packaged = bytesToBase64(stored.bytes);
          }
          if ((png === null || png.length === 0) && drawn === null) {
            if (image !== null) {
              png = await rasterizeStoredImageBlock(image, stored);
            } else if (block.type === 'signature') {
              png = bytesToBase64(stored.bytes);
              if (stored.type !== 'gif' && stored.type !== 'png') {
                try {
                  png = await rasterizeStoredImageBlock(
                    { sha256, width: 2, rotation: 0, flipHorizontal: false, flipVertical: false } as ImageBlock,
                    stored,
                  );
                } catch {
                  // Keep raw bytes when rasterization fails.
                }
              }
            }
          }
          if ((packaged === '' || packaged === png) && drawn === null && stored.type === 'gif') {
            packaged = bytesToBase64(stored.bytes);
          }
        }
      }
      firstFramePngs.push(png ?? '');
      images.push(drawn ?? packaged);
    }
  }
  return { mathml, formulaPngs, firstFramePngs, images };
}