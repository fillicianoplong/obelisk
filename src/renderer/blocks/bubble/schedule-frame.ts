export function scheduleFrame(doc: Document, fn: () => void): void {
  const win = doc.defaultView;
  if (win !== null && typeof win.requestAnimationFrame === 'function') {
    win.requestAnimationFrame(fn);
    return;
  }
  setTimeout(fn, 0);
}