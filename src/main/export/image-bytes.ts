import { nativeImage } from 'electron';

/** Embed-ready PNG bytes from packaged image file bytes (PNG, JPEG, GIF, WebP). */
export function packagedImageAsPng(bytes: Buffer): Buffer | null {
  if (bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47) {
    return bytes;
  }
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) {
    return null;
  }
  const png = image.toPNG();
  return png.byteLength > 0 ? png : null;
}