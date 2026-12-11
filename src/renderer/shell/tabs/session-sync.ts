import type { SessionSetRequest } from '../../../shared/ipc/types.js';
import { sessionSetRequest } from './save.js';
import type { PageTab } from './model.js';

const SESSION_SYNC_MS = 300;

export function buildSessionHandles(
  tabs: readonly PageTab[],
  activeId: string,
  viewScrollForTab?: (tabId: string) => { scrollTop: number; scrollLeft: number } | undefined,
): SessionSetRequest {
  return sessionSetRequest(tabs, activeId, viewScrollForTab);
}

export function createSessionSync() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastKey = '';

  function cancel(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  async function push(request: SessionSetRequest, immediate = false): Promise<void> {
    const key = JSON.stringify(request);
    if (!immediate && key === lastKey) {
      return;
    }
    lastKey = key;
    cancel();
    const send = async () => {
      try {
        await window.obelisk['session:set']({
          ...request,
          ...(immediate ? { flush: true } : {}),
        });
      } catch {
        // The shell shows a message when a close or save path needs the user to know.
      }
    };
    if (immediate) {
      await send();
      return;
    }
    await new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timer = null;
        void send().then(resolve, resolve);
      }, SESSION_SYNC_MS);
    });
  }

  return { push, cancel };
}