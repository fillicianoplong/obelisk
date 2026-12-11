const START_FRAGMENT = '<!--StartFragment-->';
const END_FRAGMENT = '<!--EndFragment-->';

/** Wrap a body fragment the way Microsoft Word expects on the clipboard. */
export function wordClipboardHtml(fragment: string): string {
  const trimmed = fragment.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.includes(START_FRAGMENT)) {
    return trimmed;
  }
  const body = `${START_FRAGMENT}${fragment}${END_FRAGMENT}`;
  return `<?xml version="1.0" encoding="utf-8"?><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"></head><body>${body}</body></html>`;
}