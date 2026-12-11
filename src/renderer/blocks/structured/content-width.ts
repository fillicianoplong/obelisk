/** Usable structured-block width inside the page text column, in CSS pixels. */
export function structuredColumnWidthPx(host: HTMLElement, fallbackPx: number): number {
  const sheet = host.closest('.page-sheet, .pageless-sheet');
  if (!(sheet instanceof HTMLElement)) {
    return fallbackPx;
  }
  const view = sheet.ownerDocument.defaultView;
  const style = view !== null && typeof view.getComputedStyle === 'function'
    ? view.getComputedStyle(sheet)
    : undefined;
  if (style === undefined) {
    return Math.max(1, sheet.clientWidth);
  }
  const pad = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
  const inner = sheet.clientWidth - (Number.isFinite(pad) ? pad : 0);
  return Math.max(1, inner > 0 ? inner : fallbackPx);
}