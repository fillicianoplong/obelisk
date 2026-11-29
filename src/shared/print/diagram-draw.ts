import { PRINT_COLORS } from './colors.js';

const BOX_W = 100;
const BOX_H = 80;
const BOX_A_X = 24;
const BOX_B_X = 196;
const BOX_Y = 20;
const CENTER_Y = BOX_Y + BOX_H / 2;
const ARROW_TAIL = BOX_A_X + BOX_W;
const ARROW_HEAD = BOX_B_X;

/** Same diagram as the editor foreign block and export raster. */
export function drawDemoFlowchart(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.fillStyle = PRINT_COLORS.paper;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = PRINT_COLORS.text;
  ctx.fillStyle = PRINT_COLORS.text;
  ctx.lineWidth = 2;
  ctx.strokeRect(BOX_A_X, BOX_Y, BOX_W, BOX_H);
  ctx.strokeRect(BOX_B_X, BOX_Y, BOX_W, BOX_H);
  ctx.beginPath();
  ctx.moveTo(ARROW_TAIL, CENTER_Y);
  ctx.lineTo(ARROW_HEAD, CENTER_Y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ARROW_HEAD, CENTER_Y);
  ctx.lineTo(ARROW_HEAD - 8, CENTER_Y - 6);
  ctx.lineTo(ARROW_HEAD - 8, CENTER_Y + 6);
  ctx.closePath();
  ctx.fill();
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Step A', BOX_A_X + BOX_W / 2, CENTER_Y);
  ctx.fillText('Step B', BOX_B_X + BOX_W / 2, CENTER_Y);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

/** Vector fallback when export did not rasterize the diagram (matches {@link drawDemoFlowchart}). */
export function demoFlowchartSvg(): string {
  const paper = PRINT_COLORS.paper;
  const ink = PRINT_COLORS.text;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120" width="320" height="120" role="img" aria-label="Diagram"><rect width="320" height="120" fill="${paper}"/><rect x="${BOX_A_X}" y="${BOX_Y}" width="${BOX_W}" height="${BOX_H}" fill="none" stroke="${ink}" stroke-width="2"/><rect x="${BOX_B_X}" y="${BOX_Y}" width="${BOX_W}" height="${BOX_H}" fill="none" stroke="${ink}" stroke-width="2"/><line x1="${ARROW_TAIL}" y1="${CENTER_Y}" x2="${ARROW_HEAD}" y2="${CENTER_Y}" stroke="${ink}" stroke-width="2"/><path d="M${ARROW_HEAD} ${CENTER_Y} L${ARROW_HEAD - 8} ${CENTER_Y - 6} L${ARROW_HEAD - 8} ${CENTER_Y + 6} Z" fill="${ink}"/><text x="${BOX_A_X + BOX_W / 2}" y="${CENTER_Y}" font-family="sans-serif" font-size="14" fill="${ink}" text-anchor="middle" dominant-baseline="middle">Step A</text><text x="${BOX_B_X + BOX_W / 2}" y="${CENTER_Y}" font-family="sans-serif" font-size="14" fill="${ink}" text-anchor="middle" dominant-baseline="middle">Step B</text></svg>`;
}