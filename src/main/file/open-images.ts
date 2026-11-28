const BYTES = new Map<string, Map<string, Uint8Array>>();

function bucket(handle: string): Map<string, Uint8Array> {
  let map = BYTES.get(handle);
  if (map === undefined) {
    map = new Map();
    BYTES.set(handle, map);
  }
  return map;
}

export function rememberOpenImages(handle: string, images: readonly { sha256: string; bytes: Uint8Array }[]): void {
  const map = bucket(handle);
  for (const image of images) {
    map.set(image.sha256, image.bytes);
  }
}

export function openImageBytes(handle: string, sha256: string): Uint8Array | null {
  return BYTES.get(handle)?.get(sha256) ?? null;
}

export function forgetOpenImages(handle: string): void {
  BYTES.delete(handle);
}