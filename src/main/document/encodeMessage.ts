import { encodeObk } from '../codec/encode/index.js';
import type { SourceImage } from '../codec/encode/index.js';
import { encodeFailureUserMessage } from '../../shared/document/encode-failure-message.js';
import { buildManifestForSave, documentWithoutUnavailableCanvasImages } from '../../shared/manifest/build.js';
import type { StoredImageAsset } from '../../shared/images/asset.js';
import type { Document } from '../../shared/schema/index.js';
import { ipcError, type IpcErrorResult } from '../../shared/ipc/errors.js';
import type { DocumentMessage, IpcImagePayload } from '../../shared/ipc/types.js';

function storedAssetsFromIpc(images: readonly IpcImagePayload[]): StoredImageAsset[] {
  const assets: StoredImageAsset[] = [];
  for (const image of images) {
    const bytes = Buffer.from(image.data, 'base64');
    assets.push({
      sha256: image.sha256,
      type: image.type,
      bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      pixelWidth: image.pixelWidth,
      pixelHeight: image.pixelHeight,
      frames: image.frames,
    });
  }
  return assets;
}

function sourceImagesFromIpc(images: readonly IpcImagePayload[]): SourceImage[] {
  return images.map((image) => {
    const bytes = Buffer.from(image.data, 'base64');
    return {
      sha256: image.sha256,
      bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    };
  });
}

export async function encodeDocumentMessage(
  document: DocumentMessage,
  images: readonly IpcImagePayload[],
  writer: string,
): Promise<{ ok: true; bytes: Buffer } | IpcErrorResult> {
  const assets = storedAssetsFromIpc(images);
  const available = new Set(assets.filter((asset) => asset.bytes.byteLength > 0).map((asset) => asset.sha256));
  const ready = documentWithoutUnavailableCanvasImages(document, available);
  const manifest = buildManifestForSave(ready as unknown as Document, writer, assets);
  const used = new Set(manifest.images.map((image) => image.sha256));
  const payload = images.filter((image) => used.has(image.sha256));
  let encoded;
  try {
    encoded = await encodeObk(ready, manifest, sourceImagesFromIpc(payload));
  } catch {
    return ipcError('ENCODE_FAILED', 'This document could not be saved. The document data could not be written.');
  }
  if (!encoded.ok) {
    return ipcError('ENCODE_FAILED', encodeFailureUserMessage(encoded, ready));
  }
  return { ok: true, bytes: encoded.bytes };
}