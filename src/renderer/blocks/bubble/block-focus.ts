/** Shared classes for block chrome when selected or keyboard-focused. */
export const BLOCK_FOCUS_CLASS = 'block-focus';

export function syncBlockFocusRing(
  element: HTMLElement,
  options: { selected?: boolean; blockSelected?: boolean },
): void {
  const on = options.selected === true || options.blockSelected === true;
  element.classList.toggle(BLOCK_FOCUS_CLASS, on);
  if (options.selected === true) {
    element.classList.add('ProseMirror-selectednode');
  } else if (options.selected === false) {
    element.classList.remove('ProseMirror-selectednode');
  }
}

export function isElementNode(target: EventTarget | null): target is HTMLElement {
  if (typeof target !== 'object' || target === null) {
    return false;
  }
  const node = target as { nodeType?: number; closest?: (selector: string) => Element | null };
  return node.nodeType === 1 && typeof node.closest === 'function';
}

export function bubbleInteractionTarget(target: EventTarget | null): boolean {
  if (!isElementNode(target)) {
    return false;
  }
  return (
    target.closest('.bubble') !== null
    || target.closest('[data-global-toolbar-row]') !== null
    || target.closest('[data-region="menu-bar"]') !== null
    || target.closest('.overflow-menu') !== null
    || target.closest('.bubble-dropdown-menu') !== null
    || target.closest('.color-popover') !== null
    || target.closest('.drawing-popover') !== null
    || target.closest('.diagram-color-popover') !== null
  );
}
