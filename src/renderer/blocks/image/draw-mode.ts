let activeBlockId: string | null = null;

const listeners = new Set<() => void>();

export function imageDrawModeBlockId(): string | null {
  return activeBlockId;
}

export function setImageDrawMode(blockId: string | null): void {
  activeBlockId = blockId;
  if (typeof document !== 'undefined') {
    if (blockId === null || blockId.length === 0) {
      delete document.documentElement.dataset.obeliskImageDrawBlock;
    } else {
      document.documentElement.dataset.obeliskImageDrawBlock = blockId;
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeImageDrawMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}