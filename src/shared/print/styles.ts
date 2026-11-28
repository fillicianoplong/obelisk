import { PRINT_COLORS, PRINT_CSS } from './colors.js';
import type { PageBox } from './pagination.js';
import { CSS_PX_PER_INCH } from './pagination.js';
import { PRINT_FOOTER_BAND_PX, PRINT_HEADER_BAND_PX } from './constants.js';

function cssIn(pixels: number): string {
  const inches = pixels / CSS_PX_PER_INCH;
  const rounded = Math.round(inches * 1000) / 1000;
  return `${rounded}in`;
}

export function printPageAtRule(pageBox: PageBox): string {
  const widthIn = pageBox.pageWidth / CSS_PX_PER_INCH;
  const heightIn = pageBox.pageHeight / CSS_PX_PER_INCH;
  const top = cssIn(pageBox.marginTop);
  const right = cssIn(pageBox.marginRight);
  const bottom = cssIn(pageBox.marginBottom);
  const left = cssIn(pageBox.marginLeft);
  return `@page { size: ${widthIn}in ${heightIn}in; margin: ${top} ${right} ${bottom} ${left}; }`;
}

export function printStyles(pageBox: PageBox, extraCss = ''): string {
  const contentHeight = pageBox.pageHeight - pageBox.marginTop - pageBox.marginBottom;
  return `${PRINT_CSS}
${printPageAtRule(pageBox)}
${extraCss}
.print-sheet {
  background: var(--print-paper);
  color: var(--print-text);
  font-family: "Liberation Serif", "Times New Roman", serif;
  font-size: 12pt;
  line-height: 1.5;
  margin: 0;
  padding: 0;
}
.print-page {
  background: var(--print-paper);
  box-sizing: border-box;
  break-after: page;
  display: flex;
  flex-direction: column;
  margin: 0;
  min-height: ${cssIn(contentHeight)};
  overflow: hidden;
  page-break-after: always;
  width: 100%;
}
.print-page-header {
  box-sizing: border-box;
  color: ${PRINT_COLORS.muted};
  flex: 0 0 auto;
  font-size: 10pt;
  line-height: 1.35;
  min-height: ${cssIn(PRINT_HEADER_BAND_PX)};
  overflow: hidden;
  padding: 0;
}
.print-page-footer {
  box-sizing: border-box;
  color: ${PRINT_COLORS.muted};
  flex: 0 0 auto;
  font-size: 10pt;
  line-height: 1.35;
  margin-top: auto;
  min-height: ${cssIn(PRINT_FOOTER_BAND_PX)};
  overflow: hidden;
  padding: 0;
  text-align: center;
}
.print-page-body {
  box-sizing: border-box;
  flex: 1 1 auto;
  margin: 0;
  min-height: 0;
  overflow: hidden;
  padding: 0;
  width: 100%;
}
.print-line-clip { margin: 0 0 0; }
.print-band { margin: 0; }
.print-band[data-align="center"] { text-align: center; }
.print-band[data-align="right"] { text-align: right; }
.print-band[data-align="justify"] { text-align: justify; }
.print-block { margin: 0 0 6pt; }
.print-flow-line, .print-flow-first { margin: 0; line-height: 1.5; }
.print-flow-end { margin: 0 0 6pt; }
.print-block[data-align="center"] { text-align: center; }
.print-block[data-align="right"] { text-align: right; }
.print-block[data-align="justify"] { text-align: justify; }
.print-heading { font-weight: 700; }
.print-heading.print-block { margin: 0 0 8pt; }
.print-table {
  border-collapse: collapse;
  border-spacing: 0;
  margin: 0 0 6pt;
  table-layout: fixed;
  width: 100%;
}
.print-table th,
.print-table td {
  border: 1px solid ${PRINT_COLORS.border} !important;
  padding: 6px 8px !important;
  vertical-align: top;
  word-break: break-word;
}
.print-table th {
  background: #EEF1F5 !important;
  font-weight: 700;
}
.print-code {
  background: ${PRINT_COLORS.codeBackground};
  font-family: Consolas, "Courier New", monospace;
  font-size: 10pt;
  padding: 6pt 8pt;
  white-space: pre-wrap;
}
.print-inline-code {
  background: ${PRINT_COLORS.codeBackground};
  font-family: Consolas, "Courier New", monospace;
  font-size: 10pt;
}
.print-divider { border: 0; border-top: 1px solid ${PRINT_COLORS.border}; margin: 8pt 0; }
.print-figure { margin: 8pt 0; text-align: center; }
.print-figure img { display: block; height: auto; margin: 0 auto; max-width: 100%; }
.print-formula-katex {
  margin: 12pt 0;
  text-align: center;
  width: 100%;
}
.print-formula-katex .katex-display {
  display: block;
  margin: 0.5em auto;
  text-align: center;
}
.print-formula-katex .katex {
  color: ${PRINT_COLORS.text};
  font-size: 1.21em;
}
.print-formula img { display: block; margin: 6pt auto; }
.print-diagram img,
.print-diagram svg { display: block; height: auto; margin: 0 auto; max-width: 100%; }
.print-list { margin: 0 0 6pt 1.25rem; padding: 0; }
.print-list li { margin: 2pt 0; }
.print-underline { text-decoration: underline; }
@media print {
  html, body { background: ${PRINT_COLORS.paper} !important; color: ${PRINT_COLORS.text} !important; }
  .print-page { break-after: page; page-break-after: always; }
}
`;
}