import type { EditorState } from 'prosemirror-state';
import { useEffect, useRef, useState } from 'react';

export const STATUS_COUNT_DEBOUNCE_MS = 250;

/**
 * Publishes status-bar document text on a debounce. The extractor runs only
 * inside the timer (or immediately on tab change), not on every render.
 */
export function useDebouncedStatusText(
  tabId: string,
  editor: EditorState | null,
  extract: (state: EditorState) => string,
): string {
  const [displayed, setDisplayed] = useState(() => (editor === null ? '' : extract(editor)));
  const tabRef = useRef(tabId);
  const extractRef = useRef(extract);
  extractRef.current = extract;

  useEffect(() => {
    if (editor === null) {
      setDisplayed('');
      return undefined;
    }
    if (tabRef.current !== tabId) {
      tabRef.current = tabId;
      setDisplayed(extractRef.current(editor));
      return undefined;
    }
    const handle = window.setTimeout(() => {
      setDisplayed(extractRef.current(editor));
    }, STATUS_COUNT_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(handle);
    };
  }, [tabId, editor]);

  return displayed;
}