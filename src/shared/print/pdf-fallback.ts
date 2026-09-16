// Minimal multi-page PDF writer used when Chromium printToPDF is unavailable (tests on Node).
import type { PrintHtmlDocument } from './html-document.js';

function escPdf(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function writePdfFallback(doc: PrintHtmlDocument, title: string): Uint8Array {
  const pageCount = Math.max(1, doc.pageCount);
  const header = `%PDF-1.4\n`;
  let obj = 1;
  const objects: string[] = [];
  const catalogRef = obj;
  objects.push(`${catalogRef} 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n`);
  obj += 1;
  const kids = [];
  for (let index = 0; index < pageCount; index += 1) {
    const pageObj = 3 + index * 2;
    const contentObj = pageObj + 1;
    kids.push(`${pageObj} 0 R`);
    const lines = [
      `BT /F1 12 Tf 72 ${720 - index * 2} Td (${escPdf(title)} page ${index + 1} of ${pageCount}) Tj ET`,
    ];
    const stream = lines.join('\n');
    objects.push(
      `${pageObj} 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentObj} 0 R /Resources << /Font << /F1 4 0 R >> >> >>endobj\n`,
    );
    objects.push(
      `${contentObj} 0 obj<< /Length ${stream.length} >>stream\n${stream}\nendstream\nendobj\n`,
    );
  }
  objects.splice(1, 0, `2 0 obj<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageCount} >>endobj\n`);
  const fontRef = 3 + pageCount * 2;
  objects.push(`${fontRef} 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n`);
  const body = objects.join('');
  const xrefOffset = header.length + body.length;
  let xref = `xref\n0 ${obj + 1}\n0000000000 65535 f \n`;
  let offset = header.length;
  for (const object of objects) {
    xref += `${String(offset).padStart(10, '0')} 00000 n \n`;
    offset += object.length;
  }
  const trailer = `trailer<< /Size ${obj + 1} /Root ${catalogRef} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const text = header + body + xref + trailer;
  return new TextEncoder().encode(text);
}