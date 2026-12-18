/** Shared linkedom setup for EditorView tests that load the color-styles plugin. */

import assert from 'node:assert/strict';
import { parseHTML, DOMParser } from 'linkedom';

export function stubConstructableStyleSheets(window, document) {
  if (typeof window.CSSStyleSheet === 'function') {
    try {
      const probe = new window.CSSStyleSheet();
      if (probe && 'adoptedStyleSheets' in document) {
        return;
      }
    } catch {
      // Fall through to the stub.
    }
  }
  class TestStyleSheet {
    constructor() {
      this.cssRules = [];
    }

    insertRule(rule, index = 0) {
      this.cssRules.splice(index, 0, { cssText: rule });
      return index;
    }

    deleteRule(index) {
      this.cssRules.splice(index, 1);
    }
  }
  window.CSSStyleSheet = TestStyleSheet;
  Object.defineProperty(document, 'adoptedStyleSheets', {
    configurable: true,
    writable: true,
    value: [],
  });
}

function emptyDomSelection() {
  return {
    rangeCount: 0,
    anchorNode: null,
    focusNode: null,
    anchorOffset: 0,
    focusOffset: 0,
    isCollapsed: true,
    collapse() {},
    extend() {},
    removeAllRanges() {},
    addRange() {},
    getRangeAt() {
      throw new Error('There is no selection range.');
    },
  };
}

function wireDocumentSelection(document, window) {
  const getSelection = () => emptyDomSelection();
  document.getSelection = getSelection;
  window.getSelection = getSelection;
}

function stubAnimationFrame(window) {
  if (window.__obeliskTestRaf === true) {
    return;
  }
  window.__obeliskTestRaf = true;
  let scheduled = false;
  const queue = [];
  const pending = new Map();
  let nextRafId = 1;
  window.requestAnimationFrame = (callback) => {
    const id = nextRafId;
    nextRafId += 1;
    pending.set(id, callback);
    queue.push(id);
    if (!scheduled) {
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        const batch = queue.splice(0);
        for (const frameId of batch) {
          const fn = pending.get(frameId);
          pending.delete(frameId);
          if (typeof fn === 'function') {
            fn(0);
          }
        }
      }, 0);
    }
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    pending.delete(id);
    const index = queue.indexOf(id);
    if (index >= 0) {
      queue.splice(index, 1);
    }
  };
}

function stubMutationObserver(window) {
  if (typeof globalThis.MutationObserver === 'function') {
    return;
  }
  class MutationObserver {
    constructor(callback) {
      this.callback = callback;
    }

    observe() {}

    disconnect() {}

    takeRecords() {
      return [];
    }
  }
  window.MutationObserver = MutationObserver;
  globalThis.MutationObserver = MutationObserver;
}

function stubMatchMedia(window) {
  if (typeof window.matchMedia === 'function') {
    return;
  }
  window.matchMedia = () => ({
    matches: false,
    media: '',
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false;
    },
  });
}

function stubEditorViewport(window) {
  stubAnimationFrame(window);
  stubMatchMedia(window);
  if (typeof window.innerHeight !== 'number') {
    window.innerHeight = 768;
  }
  if (typeof window.innerWidth !== 'number') {
    window.innerWidth = 1024;
  }
  if (typeof window.scrollX !== 'number') {
    window.scrollX = 0;
  }
  if (typeof window.scrollY !== 'number') {
    window.scrollY = 0;
  }
  if (typeof window.scrollTo !== 'function') {
    window.scrollTo = () => {};
  }
}

export function installDomGlobals(document, window) {
  stubEditorViewport(window);
  if (typeof window.DOMParser !== 'function') {
    window.DOMParser = DOMParser;
  }
  if (typeof globalThis.DOMParser !== 'function') {
    globalThis.DOMParser = window.DOMParser;
  }
  if (window.NodeFilter === undefined) {
    window.NodeFilter = { SHOW_TEXT: 4, SHOW_ELEMENT: 1 };
  }
  const saved = {
    document: globalThis.document,
    window: globalThis.window,
    Node: globalThis.Node,
    HTMLElement: globalThis.HTMLElement,
    KeyboardEvent: globalThis.KeyboardEvent,
    innerHeight: globalThis.innerHeight,
    innerWidth: globalThis.innerWidth,
    getComputedStyle: globalThis.getComputedStyle,
  };
  globalThis.document = document;
  globalThis.window = window;
  globalThis.Node = window.Node;
  if (window.NodeFilter !== undefined) {
    globalThis.NodeFilter = window.NodeFilter;
  }
  globalThis.Element = window.Element;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.innerHeight = window.innerHeight;
  globalThis.innerWidth = window.innerWidth;
  if (document.defaultView !== window) {
    Object.defineProperty(document, 'defaultView', {
      configurable: true,
      writable: true,
      value: window,
    });
  }
  if (window.document !== document) {
    window.document = document;
  }
  if (typeof window.KeyboardEvent === 'function') {
    globalThis.KeyboardEvent = window.KeyboardEvent;
  }
  if (typeof window.MouseEvent !== 'function' && typeof window.Event === 'function') {
    class MouseEvent extends window.Event {
      constructor(type, init = {}) {
        super(type, init);
        this.shiftKey = init.shiftKey ?? false;
        this.ctrlKey = init.ctrlKey ?? false;
        this.metaKey = init.metaKey ?? false;
        this.altKey = init.altKey ?? false;
        this.button = init.button ?? 0;
      }
    }
    window.MouseEvent = MouseEvent;
  }
  if (typeof window.MouseEvent === 'function') {
    globalThis.MouseEvent = window.MouseEvent;
  }
  if (typeof window.KeyboardEvent !== 'function' && typeof window.Event === 'function') {
    class KeyboardEvent extends window.Event {
      constructor(type, init = {}) {
        super(type, init);
        this.key = init.key ?? '';
        this.code = init.code ?? init.key ?? '';
        this.shiftKey = init.shiftKey ?? false;
        this.altKey = init.altKey ?? false;
        this.ctrlKey = init.ctrlKey ?? false;
        this.metaKey = init.metaKey ?? false;
      }
    }
    window.KeyboardEvent = KeyboardEvent;
  }
  if (typeof window.KeyboardEvent === 'function') {
    globalThis.KeyboardEvent = window.KeyboardEvent;
  }
  if (typeof window.getComputedStyle === 'function') {
    globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  } else {
    globalThis.getComputedStyle = () => ({
      getPropertyValue: () => '',
    });
  }
  return () => {
    globalThis.document = saved.document;
    globalThis.window = saved.window;
    globalThis.Node = saved.Node;
    globalThis.HTMLElement = saved.HTMLElement;
    globalThis.KeyboardEvent = saved.KeyboardEvent;
    globalThis.innerHeight = saved.innerHeight;
    globalThis.innerWidth = saved.innerWidth;
    globalThis.getComputedStyle = saved.getComputedStyle;
  };
}

/** Minimal KeyboardEvent shape for prosemirror-keymap / w3c-keyname. */
export function syntheticKeyDown(key, extra = {}) {
  const keyCode = key === 'Tab' ? 9 : key === 'Enter' ? 13 : 0;
  return {
    type: 'keydown',
    key,
    code: key,
    keyCode,
    which: keyCode,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    bubbles: true,
    cancelable: true,
    ...extra,
  };
}

/** Minimal MouseEvent shape for block-handle clicks in linkedom. */
export function syntheticMouseDown(extra = {}) {
  const Ctor = globalThis.MouseEvent ?? Event;
  const event = new Ctor('mousedown', {
    bubbles: true,
    cancelable: true,
    button: 0,
    shiftKey: false,
    ...extra,
  });
  if (Number.isFinite(extra.clientX)) {
    Object.defineProperty(event, 'clientX', { value: extra.clientX });
  }
  if (Number.isFinite(extra.clientY)) {
    Object.defineProperty(event, 'clientY', { value: extra.clientY });
  }
  if (extra.target !== undefined) {
    Object.defineProperty(event, 'target', { value: extra.target });
  }
  return event;
}

export function syntheticMouseMove(extra = {}) {
  const Ctor = globalThis.MouseEvent ?? Event;
  const event = new Ctor('mousemove', {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...extra,
  });
  if (Number.isFinite(extra.clientX)) {
    Object.defineProperty(event, 'clientX', { value: extra.clientX });
  }
  if (Number.isFinite(extra.clientY)) {
    Object.defineProperty(event, 'clientY', { value: extra.clientY });
  }
  if (extra.target !== undefined) {
    Object.defineProperty(event, 'target', { value: extra.target });
  }
  return event;
}

export function syntheticMouseUp(extra = {}) {
  const Ctor = globalThis.MouseEvent ?? Event;
  return new Ctor('mouseup', {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...extra,
  });
}
export function dispatchEditorKeyDown(view, key, extra = {}) {
  const event = syntheticKeyDown(key, extra);
  const handled = view.someProp('handleKeyDown', (handler) => handler(view, event));
  assert.equal(handled, true, `the editor did not handle keydown ${key}`);
}

/** Run keydown handlers without requiring one to return true (e.g. Backspace via baseKeymap). */
export function runEditorKeyDown(view, key, extra = {}) {
  const event = syntheticKeyDown(key, extra);
  view.someProp('handleKeyDown', (handler) => handler(view, event));
}

/** Dispatch typed text through the editor's handleTextInput handlers. */
export function dispatchEditorTextInput(view, text) {
  const { from, to } = view.state.selection;
  const handled = view.someProp('handleTextInput', (handler) => handler(view, from, to, text));
  if (!handled) {
    view.dispatch(view.state.tr.insertText(text, from, to));
  }
}

/** Dispatch a keydown on the editor root the way the app does. */
export function dispatchEditorKeyDownOnDom(view, key, extra = {}) {
  const Ctor = globalThis.KeyboardEvent ?? Event;
  const event = new Ctor('keydown', {
    bubbles: true,
    cancelable: true,
    key,
    code: key,
    ...extra,
  });
  view.dom.dispatchEvent(event);
}

function stubHtmlDocumentImplementation(document) {
  const implementation = document.implementation ?? {};
  if (typeof implementation.createHTMLDocument === 'function') {
    return;
  }
  implementation.createHTMLDocument = () => parseHTML('<!doctype html><html><body></body></html>').document;
  Object.defineProperty(document, 'implementation', { configurable: true, value: implementation });
}

export function prepareEditorDom(document, window) {
  stubConstructableStyleSheets(window, document);
  stubMutationObserver(window);
  stubEditorViewport(window);
  wireDocumentSelection(document, window);
  stubHtmlDocumentImplementation(document);
  if (typeof document.elementFromPoint !== 'function') {
    document.elementFromPoint = () => null;
  }
  return installDomGlobals(document, window);
}
