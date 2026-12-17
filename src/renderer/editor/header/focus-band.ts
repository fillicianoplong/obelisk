/** Keep keyboard focus on the header band after Insert/View header commands. */

export function scheduleHeaderBandFocus(): void {
  const win = typeof window === 'undefined' ? null : window;
  if (win === null) {
    return;
  }
  const focus = (): boolean => {
    const header = document.querySelector<HTMLElement>('[data-header-editor="true"]');
    if (header === null) {
      return false;
    }
    const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
    const active = document.activeElement;
    if (
      page !== null
      && active instanceof HTMLElement
      && active !== header
      && !header.contains(active)
      && (active === page || page.contains(active))
    ) {
      active.blur();
    }
    header.focus({ preventScroll: true });
    return document.activeElement === header || header.contains(document.activeElement);
  };
  if (focus()) {
    return;
  }
  win.queueMicrotask(focus);
  win.setTimeout(focus, 0);
  win.setTimeout(focus, 50);
  win.setTimeout(focus, 120);
  win.requestAnimationFrame(() => {
    focus();
    win.requestAnimationFrame(focus);
  });
}