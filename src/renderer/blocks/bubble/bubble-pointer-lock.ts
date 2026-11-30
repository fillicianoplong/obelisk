/** Defer bubble layout while the user is pressing inside a bubble (keeps controls mounted through click). */
let presses = 0;
let pressInBubble = false;

export function bubbleLayoutPaused(): boolean {
  return presses > 0;
}

export function installBubblePointerLock(doc: Document): () => void {
  const onDown = (event: Event) => {
    if (!(event instanceof MouseEvent) && !(event instanceof PointerEvent)) {
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const target = event.target;
    const isElement = typeof target === 'object' && target !== null
      && (target as { nodeType?: number }).nodeType === 1
      && typeof (target as { closest?: unknown }).closest === 'function';
    if (!pressInBubble && isElement && (target as Element).closest('.bubble') !== null) {
      pressInBubble = true;
      presses += 1;
    }
  };
  const onUp = (event: Event) => {
    if (!(event instanceof MouseEvent) && !(event instanceof PointerEvent)) {
      return;
    }
    if (event.button !== 0) {
      return;
    }
    if (pressInBubble) {
      pressInBubble = false;
      if (presses > 0) {
        presses -= 1;
      }
    }
    if (presses === 0) {
      queueMicrotask(() => {
        for (const bubble of doc.querySelectorAll('.bubble')) {
          bubble.dispatchEvent(new Event('obelisk-bubble-layout', { bubbles: false }));
        }
      });
    }
  };
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', onUp, true);
  doc.addEventListener('mousedown', onDown, true);
  doc.addEventListener('mouseup', onUp, true);
  return () => {
    doc.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onUp, true);
    doc.removeEventListener('mousedown', onDown, true);
    doc.removeEventListener('mouseup', onUp, true);
    presses = 0;
    pressInBubble = false;
  };
}