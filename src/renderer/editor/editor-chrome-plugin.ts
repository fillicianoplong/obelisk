import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { bubbleInteractionTarget } from '../blocks/bubble/block-focus.js';
import { createViewFrameScheduler } from '../blocks/bubble/view-frame-scheduler.js';
import { editorViewLive } from './editor-view-live.js';
import {
  chromeStatesEqual,
  deriveEditorChromeState,
  emptyEditorChromeState,
  type EditorChromeState,
} from './editor-chrome-state.js';

export const editorChromePluginKey = new PluginKey<EditorChromeState>('editorChrome');

const skipDockGenerations = new WeakMap<EditorView, number>();

export function pauseEditorChromeToolbarDock(view: EditorView, generations = 1): void {
  skipDockGenerations.set(view, generations);
}

export function editorChromeState(view: EditorView): EditorChromeState {
  return editorChromePluginKey.getState(view.state) ?? emptyEditorChromeState();
}

export function preferredToolbarLabel(view: EditorView): string | null {
  return editorChromeState(view).activeToolbar;
}

export function tableToolbarSuppressedInChrome(view: EditorView): boolean {
  return editorChromeState(view).tableToolbarSuppressed;
}

function shouldSkipDockSync(view: EditorView): boolean {
  const pending = skipDockGenerations.get(view) ?? 0;
  if (pending > 0) {
    skipDockGenerations.set(view, pending - 1);
    return true;
  }
  return false;
}

function computeChrome(view: EditorView): EditorChromeState {
  return deriveEditorChromeState(view, {
    skipToolbarDockSync: shouldSkipDockSync(view),
  });
}

function publishChrome(view: EditorView, next: EditorChromeState): void {
  const current = editorChromePluginKey.getState(view.state) ?? emptyEditorChromeState();
  if (chromeStatesEqual(current, next)) {
    return;
  }
  view.dispatch(view.state.tr.setMeta(editorChromePluginKey, next));
}

export function refreshEditorChrome(view: EditorView): void {
  if (!editorViewLive(view)) {
    return;
  }
  publishChrome(view, computeChrome(view));
}

export function editorChromePlugin(): Plugin {
  return new Plugin({
    key: editorChromePluginKey,
    state: {
      init() {
        return emptyEditorChromeState();
      },
      apply(tr, value) {
        const meta = tr.getMeta(editorChromePluginKey);
        if (meta !== undefined) {
          return meta as EditorChromeState;
        }
        return value;
      },
    },
    view(view) {
      const doc = view.dom.ownerDocument;
      const frameScheduler = createViewFrameScheduler(doc);
      let runGeneration = 0;

      const run = () => {
        if (!editorViewLive(view)) {
          return;
        }
        refreshEditorChrome(view);
      };

      const scheduleRun = () => {
        if (!editorViewLive(view)) {
          return;
        }
        const generation = ++runGeneration;
        queueMicrotask(() => {
          if (generation !== runGeneration || !editorViewLive(view)) {
            return;
          }
          run();
        });
        frameScheduler.schedule(() => {
          if (generation !== runGeneration || !editorViewLive(view)) {
            return;
          }
          run();
        });
      };

      const afterInteraction = (event?: Event) => {
        if (event !== undefined && bubbleInteractionTarget(event.target)) {
          return;
        }
        if (event instanceof MouseEvent && event.button === 2) {
          pauseEditorChromeToolbarDock(view, 2);
          return;
        }
        scheduleRun();
      };

      doc.addEventListener('focusin', afterInteraction);
      doc.addEventListener('pointerup', afterInteraction, true);
      scheduleRun();

      return {
        update() {
          refreshEditorChrome(view);
        },
        destroy() {
          runGeneration += 1;
          frameScheduler.cancelAll();
          doc.removeEventListener('focusin', afterInteraction);
          doc.removeEventListener('pointerup', afterInteraction, true);
        },
      };
    },
  });
}