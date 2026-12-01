let deliveryChain: Promise<void> = Promise.resolve();

/** Queue cold-start and second-instance file opens so the shell can wait for them. */
export function scheduleLaunchDelivery(work: () => Promise<void>): void {
  deliveryChain = deliveryChain.then(work, work);
}

export function waitForLaunchDelivery(): Promise<void> {
  return deliveryChain;
}