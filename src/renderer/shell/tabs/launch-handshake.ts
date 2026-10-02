/** One launch wait per app load so StrictMode remounts do not race delivery. */
let handshake: Promise<unknown> | undefined;

export function waitForFileLaunchDelivery(): Promise<void> {
  handshake ??= window.obelisk['file:launchWait']();
  return handshake.then(() => undefined);
}