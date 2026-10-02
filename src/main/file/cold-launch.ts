let startOnce: (() => void) | null = null;
let started = false;

/** Register the one-shot cold-start path delivery started by file:launchWait. */
export function registerColdLaunchDelivery(start: () => void): void {
  startOnce = start;
}

export function beginColdLaunchDelivery(): void {
  if (started) {
    return;
  }
  started = true;
  startOnce?.();
}