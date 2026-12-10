/** Usable structured-block width inside the page text column, in CSS pixels. */
export function structuredColumnWidthPx(host: HTMLElement, fallbackPx: number): number {
  const sheet = host.closest('.page-sheet, .pageless-sheet');
  if (!(sheet instanceof HTMLElement)) {
    return fallbackPx;
  }
  const style = sheet.ownerDocument.defaultView?.getComputedStyle(sheet);
  if (style === undefined) {
    return Math.max(1, sheet.clientWidth);
  }
  const pad = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
  const inner = sheet.clientWidth - (Number.isFinite(pad) ? pad : 0);
  return Math.max(1, inner > 0 ? inner : fallbackPx);
}