/** Count PDF pages without pdfinfo (works on Windows). */
export function countPdfPages(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  return (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

/**
 * Best-effort text extraction from uncompressed PDF string literals.
 * Enough to assert exported table row markers such as ROW0.
 */
export function extractPdfText(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  const parts = [];
  for (const match of text.matchAll(/\(([^\\)]*)\)/g)) {
    parts.push(match[1] ?? '');
  }
  return parts.join(' ');
}