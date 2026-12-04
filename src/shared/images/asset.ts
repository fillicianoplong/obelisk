import type { ManifestImage } from '../schema/types.js';

export type StoredImageType = ManifestImage['type'];

const STORED_SHA256 = /^[0-9a-f]{64}$/;

/** A real stored image hash. An empty drop area or unsigned signature has none. */
export function isStoredSha256(value: string): boolean {
  return STORED_SHA256.test(value);
}

export interface StoredImageAsset {
  sha256: string;
  type: StoredImageType;
  bytes: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
  frames: number;
}

export interface IpcImageBytes {
  sha256: string;
  data: string;
}

export function manifestEntryFromAsset(asset: StoredImageAsset): ManifestImage {
  return {
    sha256: asset.sha256,
    type: asset.type,
    bytes: asset.bytes.byteLength,
    width: asset.pixelWidth,
    height: asset.pixelHeight,
    frames: asset.frames,
  };
}