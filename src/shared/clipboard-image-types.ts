export const CLIPBOARD_IMAGE_TYPES = ['image/gif', 'image/webp', 'image/png', 'image/jpeg'] as const;

export function preferredClipboardImageType(types: readonly string[]): string | null {
  const lower = types.map((type) => type.toLowerCase());
  for (const type of CLIPBOARD_IMAGE_TYPES) {
    if (lower.includes(type)) {
      return type;
    }
  }
  const fallback = lower.find((type) => type.startsWith('image/'));
  return fallback ?? null;
}

export function preferredClipboardImageIndex(types: readonly string[]): number {
  const preferred = preferredClipboardImageType(types);
  if (preferred === null) {
    return -1;
  }
  return types.findIndex((type) => type.toLowerCase() === preferred);
}
