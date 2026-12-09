export interface ViewFrameScheduler {
  schedule(fn: () => void): void;
  cancelAll(): void;
}

export function createViewFrameScheduler(doc: Document): ViewFrameScheduler {
  let alive = true;
  const animationFrameIds = new Set<number>();
  const timeoutIds = new Set<ReturnType<typeof setTimeout>>();

  const cancelAll = (): void => {
    alive = false;
    const win = doc.defaultView;
    for (const id of animationFrameIds) {
      win?.cancelAnimationFrame(id);
    }
    animationFrameIds.clear();
    for (const id of timeoutIds) {
      clearTimeout(id);
    }
    timeoutIds.clear();
  };

  const schedule = (fn: () => void): void => {
    if (!alive) {
      return;
    }
    const win = doc.defaultView;
    if (win !== null && typeof win.requestAnimationFrame === 'function') {
      const id = win.requestAnimationFrame(() => {
        animationFrameIds.delete(id);
        if (!alive) {
          return;
        }
        fn();
      });
      animationFrameIds.add(id);
      return;
    }
    const id = setTimeout(() => {
      timeoutIds.delete(id);
      if (!alive) {
        return;
      }
      fn();
    }, 0);
    timeoutIds.add(id);
  };

  return { schedule, cancelAll };
}