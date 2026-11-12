import type { ImageBlock } from '../../../shared/schema/types.js';
import { isStoredSha256 } from '../../../shared/images/asset.js';
import type { StoredImageAsset } from './assets.js';

/** Payload fields that affect how the bitmap is shown (not ink strokes). */
export function imageDisplayKey(image: ImageBlock, asset: StoredImageAsset | undefined): string {
  const placeholder = !isStoredSha256(image.sha256);
  const assetType = asset?.type ?? '';
  const assetFrames = asset?.frames ?? 0;
  const drawingJson = image.drawing !== undefined ? JSON.stringify(image.drawing) : '';
  return [
    placeholder ? 'empty' : image.sha256,
    assetType,
    String(assetFrames),
    String(image.width),
    String(image.rotation ?? 0),
    image.flipHorizontal ? '1' : '0',
    image.flipVertical ? '1' : '0',
    image.align ?? 'left',
    image.alt,
    drawingJson,
    image.drawingHidden === true ? '1' : '0',
    JSON.stringify(image.indents ?? null),
  ].join('\0');
}