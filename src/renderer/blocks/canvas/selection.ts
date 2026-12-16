const selectedIds = new Map<string, readonly string[]>();

export function rememberCanvasSelection(blockId: string, ids: readonly string[]): void {
  selectedIds.set(blockId, [...ids]);
}

export function canvasObjectSelection(blockId: string): readonly string[] {
  return selectedIds.get(blockId) ?? [];
}
