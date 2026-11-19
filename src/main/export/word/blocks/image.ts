import { ImageRun, Paragraph, TextRun, type FileChild } from 'docx';
import type { JsonObject } from '../../../../shared/ipc/types.js';
import type { WordExportContext } from '../context.js';
import { rasterBytesForImageBlock } from '../context.js';
import { sniffRasterKind } from '../../markdown/sniff.js';
import { imagePixels } from '../png-layout.js';
import { sanitizeWordText } from '../text.js';
import { floatedBlockSpacing } from '../spacing.js';
import { paragraphOptions } from '../paragraph-style.js';

type WordImageType = 'png' | 'gif' | 'jpg' | 'bmp';

function wordImageType(data: Buffer): WordImageType {
  const kind = sniffRasterKind(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  if (kind === 'gif') {
    return 'gif';
  }
  if (kind === 'jpeg') {
    return 'jpg';
  }
  return 'png';
}

export function imageRaster(context: WordExportContext, block: JsonObject, sha256: string): Buffer | null {
  const fromAssets = rasterBytesForImageBlock(context, block);
  if (fromAssets !== null && fromAssets.length > 0) {
    return fromAssets;
  }
  return context.resolveImage(sha256);
}

export function mapRasterParagraph(
  data: Buffer,
  widthIn: number,
  description: string,
  layout?: { alignment?: ReturnType<typeof paragraphOptions>['alignment']; indent?: ReturnType<typeof paragraphOptions>['indent'] },
): FileChild[] {
  const { width, height } = imagePixels(data, widthIn);
  return [new Paragraph({
    spacing: floatedBlockSpacing(),
    alignment: layout?.alignment,
    indent: layout?.indent,
    children: [
      new ImageRun({
        type: wordImageType(data),
        data,
        transformation: { width, height },
        altText: {
          name: description.slice(0, 40) || 'image',
          description,
          title: description.slice(0, 40) || 'image',
        },
      }),
    ],
  })];
}

export function mapImageBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const alt = typeof block.alt === 'string' ? block.alt : '';
  const description = sanitizeWordText(alt);
  const sha256 = typeof block.sha256 === 'string' ? block.sha256 : '';
  const widthIn = typeof block.width === 'number' && Number.isFinite(block.width) && block.width > 0
    ? block.width
    : 2;
  const data = imageRaster(context, block, sha256);
  if (data === null || data.length === 0) {
    return [new Paragraph({ children: [new TextRun({ text: description || '[image]' })] })];
  }
  return mapRasterParagraph(data, widthIn, description, paragraphOptions(block));
}

/** @deprecated use mapRasterParagraph */
export const mapPngParagraph = mapRasterParagraph;