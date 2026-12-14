const selectedIds = new Map<string, readonly string[]>();

export function rememberCanvasSelection(blockId: string, ids: readonly string[]): void {
  selectedIds.set(blockId, [...ids]);
}

export function canvasObjectSelection(blockId: string): readonly string[] {
  return selectedIds.get(blockId) ?? [];
}

let armedCanvasBlockId: string | null = null;

/** The canvas whose Image or Signature button was just used, if the selection has moved. */
export function armCanvasForInsert(blockId: string): void {
  armedCanvasBlockId = blockId;
}

export function peekArmedCanvas(): string | null {
  return armedCanvasBlockId;
}

export function clearArmedCanvas(): void {
  armedCanvasBlockId = null;
}
