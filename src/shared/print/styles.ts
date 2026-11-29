import { PRINT_COLORS, PRINT_CSS } from './colors.js';
import type { PageBox } from './pagination.js';
import { CSS_PX_PER_INCH } from './pagination.js';
import { PRINT_HEADER_BAND_PX } from './constants.js';

function cssIn(pixels: number): string {
  const inches = pixels / CSS_PX_PER_INCH;
  const rounded = Math.round(inches * 1000) / 1000;
  return `${rounded}in`;
}

function cssPx(pixels: number): string {
  return `${pixels}px`;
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

/** One physical Letter page per section: header/footer in margin bands, body clipped between margins. */
export function printStyles(pageBox: PageBox, extraCss = ''): string {
  const pageWidth = cssPx(pageBox.pageWidth);
  const pageHeight = cssPx(pageBox.pageHeight);
  const marginTop = cssPx(pageBox.marginTop);
  const marginRight = cssPx(pageBox.marginRight);
  const marginBottom = cssPx(pageBox.marginBottom);
  const marginLeft = cssPx(pageBox.marginLeft);
  const headerTop = cssPx(PRINT_HEADER_BAND_PX);
  const footerBottom = cssPx(PRINT_HEADER_BAND_PX);
  return `${PRINT_CSS}
${printPageAtRule(pageBox)}
${extraCss}
html, body, .print-sheet {
  background: ${PRINT_COLORS.paper} !important;
  margin: 0;
  padding: 0;
}
.print-sheet {
  color: var(--print-text);
  font-family: "Liberation Serif", "Times New Roman", serif;
  font-size: 12pt;
  line-height: 1.5;
}
.print-page {
  background: ${PRINT_COLORS.paper};
  box-sizing: border-box;
  break-after: page;
  height: ${pageHeight};
  margin: 0;
  overflow: hidden;
  page-break-after: always;
  position: relative;
  width: ${pageWidth};
}
.print-page-header {
  box-sizing: border-box;
  color: ${PRINT_COLORS.muted};
  font-size: 10pt;
  left: ${marginLeft};
  line-height: 1.35;
  overflow: hidden;
  position: absolute;
  right: ${marginRight};
  top: ${headerTop};
  width: auto;
  z-index: 2;
}
.print-page-footer {
  bottom: ${footerBottom};
  box-sizing: border-box;
  color: ${PRINT_COLORS.muted};
  font-size: 10pt;
  left: ${marginLeft};
  line-height: 1.35;
  overflow: hidden;
  position: absolute;
  right: ${marginRight};
  text-align: center;
  width: auto;
  z-index: 2;
}
.print-page-body {
  bottom: ${marginBottom};
  box-sizing: border-box;
  left: ${marginLeft};
  overflow: hidden;
  position: absolute;
  right: ${marginRight};
  top: ${marginTop};
  width: auto;
  z-index: 1;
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
  margin: 0 0 8pt;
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
.print-table + .print-figure,
.print-table + .print-formula,
.print-table + .print-diagram {
  margin-top: 8pt;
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
.print-figure,
.print-formula,
.print-diagram {
  margin: 6pt 0;
}
.print-figure { text-align: center; }
.print-figure img { display: block; height: auto; margin: 0 auto; max-width: 100%; }
.print-formula-katex {
  margin: 6pt 0;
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
.print-formula img { display: block; margin: 0 auto; }
.print-diagram img,
.print-diagram svg { display: block; height: auto; margin: 0 auto; max-width: 100%; }
.print-list { margin: 0 0 6pt 1.25rem; padding: 0; }
.print-list li { margin: 2pt 0; }
.print-underline { text-decoration: underline; }
@media print {
  @page { margin: 0 !important; size: ${cssIn(pageBox.pageWidth)} ${cssIn(pageBox.pageHeight)}; }
  html, body, .print-page, .print-sheet {
    background: ${PRINT_COLORS.paper} !important;
    color: ${PRINT_COLORS.text} !important;
  }
  .print-page { break-after: page; page-break-after: always; }
}
`;
}