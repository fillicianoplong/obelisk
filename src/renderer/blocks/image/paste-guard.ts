/** Drop duplicate clipboard image pastes right after Insert > Image picks a file. */
let suppressClipboardImageUntil = 0;

export function suppressClipboardImagePaste(durationMs = 2000): void {
  suppressClipboardImageUntil = Date.now() + durationMs;
}

export function clipboardImagePasteSuppressed(): boolean {
  return Date.now() < suppressClipboardImageUntil;
}