import { PRINT_COLORS } from './colors.js';

/** Same diagram as the editor foreign block and export raster. */
export function drawDemoFlowchart(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.fillStyle = PRINT_COLORS.paper;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = PRINT_COLORS.text;
  ctx.fillStyle = PRINT_COLORS.text;
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 20, 120, 80);
  ctx.strokeRect(180, 40, 100, 50);
  ctx.beginPath();
  ctx.moveTo(148, 60);
  ctx.lineTo(172, 60);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(172, 60);
  ctx.lineTo(164, 54);
  ctx.lineTo(164, 66);
  ctx.closePath();
  ctx.fill();
  ctx.font = '14px sans-serif';
  ctx.fillText('Step A', 52, 66);
  ctx.fillText('Step B', 204, 72);
}

/** Vector fallback when export did not rasterize the diagram (matches {@link drawDemoFlowchart}). */
export function demoFlowchartSvg(): string {
  const paper = PRINT_COLORS.paper;
  const ink = PRINT_COLORS.text;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120" width="320" height="120" role="img" aria-label="Diagram"><rect width="320" height="120" fill="${paper}"/><rect x="24" y="20" width="120" height="80" fill="none" stroke="${ink}" stroke-width="2"/><rect x="180" y="40" width="100" height="50" fill="none" stroke="${ink}" stroke-width="2"/><line x1="148" y1="60" x2="172" y2="60" stroke="${ink}" stroke-width="2"/><path d="M172 60 L164 54 L164 66 Z" fill="${ink}"/><text x="52" y="66" font-family="sans-serif" font-size="14" fill="${ink}">Step A</text><text x="204" y="72" font-family="sans-serif" font-size="14" fill="${ink}">Step B</text></svg>`;
}