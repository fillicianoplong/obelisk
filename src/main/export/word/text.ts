const REPLACEMENT = '\uFFFD';

function isXmlIllegalControl(code: number): boolean {
  return (
    (code >= 0x00 && code <= 0x08)
    || code === 0x0b
    || code === 0x0c
    || (code >= 0x0e && code <= 0x1f)
    || code === 0x7f
  );
}

function replaceUnpairedSurrogates(text: string): string {
  let out = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += text[index] + text[index + 1];
        index += 1;
      } else {
        out += REPLACEMENT;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      out += REPLACEMENT;
      continue;
    }
    out += text[index];
  }
  return out;
}

/** Strips XML 1.0-illegal controls and fixes unpaired surrogates before Word export (H-26). */
export function sanitizeWordText(text: string): string {
  let cleaned = '';
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (isXmlIllegalControl(code)) {
      continue;
    }
    cleaned += text[index];
  }
  return replaceUnpairedSurrogates(cleaned);
}