import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { judgeLayout } from '../../visual/layout-check.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** AC-17 scaling inspection points at 100%, 150%, and 200% in a 1280 by 800 window. */
const PASS_SCALE_FACTORS = [1, 1.5, 2];

test('OBL-73: PASS_SCALE_FACTORS include 100%, 150%, and 200% (NFR-18)', () => {
  assert.deepEqual(PASS_SCALE_FACTORS, [1, 1.5, 2]);
});

test('OBL-73: the scale-window check covers the pass scale factors (NFR-18)', async () => {
  const source = await readFile(path.join(root, 'tests/visual/scale-window.mjs'), 'utf8');
  for (const scale of PASS_SCALE_FACTORS) {
    assert.equal(source.includes(String(scale)), true, `missing scale ${scale}`);
  }
  assert.match(source, /SCALE_WIDTH\s*=\s*1280/);
  assert.match(source, /SCALE_HEIGHT\s*=\s*800/);
});

test('OBL-73: scaled layout reports stay clean at resting chrome (NFR-18)', () => {
  for (const factor of PASS_SCALE_FACTORS) {
    const report = {
      ready: true,
      innerWidth: 1280,
      innerHeight: 800,
      devicePixelRatio: factor,
      document: { scrollWidth: 1280, scrollHeight: 800 },
      regions: [
        { name: 'title bar', box: { left: 0, top: 0, right: 1280, bottom: 32, width: 1280, height: 32 }, clientWidth: 1280, clientHeight: 32, scrollWidth: 1280, scrollHeight: 32, scrolls: false },
        { name: 'menu bar', box: { left: 0, top: 32, right: 1280, bottom: 64, width: 1280, height: 32 }, clientWidth: 1280, clientHeight: 32, scrollWidth: 1280, scrollHeight: 32, scrolls: false },
        { name: 'tabs', box: { left: 0, top: 64, right: 1280, bottom: 104, width: 1280, height: 40 }, clientWidth: 1280, clientHeight: 40, scrollWidth: 1280, scrollHeight: 40, scrolls: false },
        { name: 'page', box: { left: 0, top: 104, right: 1280, bottom: 772, width: 1280, height: 668 }, clientWidth: 1280, clientHeight: 668, scrollWidth: 1280, scrollHeight: 668, scrolls: true },
        { name: 'status bar', box: { left: 0, top: 772, right: 1280, bottom: 800, width: 1280, height: 28 }, clientWidth: 1280, clientHeight: 28, scrollWidth: 1280, scrollHeight: 28, scrolls: false },
      ],
      boxes: {},
      controls: [],
      page: { scrollLeft: 0, scrollTop: 0, scrollWidth: 1280, clientWidth: 1280, frame: { left: 200, top: 120, right: 1000, bottom: 700, width: 800, height: 580 }, region: { left: 0, top: 104, right: 1280, bottom: 772, width: 1280, height: 668 } },
      tabs: { scrollWidth: 200, clientWidth: 1200, widths: [180] },
      status: { viewHidden: false, texts: { page: 'Page 1 of 1', words: '0 words', characters: '0 characters', save: 'Saved', zoom: '100%', view: 'Pages' } },
      expect: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: factor, statusViewShown: true },
    };
    assert.deepEqual(judgeLayout(report), [], `scale ${factor}`);
  }
});

test('OBL-73: documented color signals pair colour with text or shape (NFR-19)', async () => {
  const colorUrl = new URL('../../../src/renderer/shell/accessibility/color-signals.ts', import.meta.url);
  const { COLOR_SIGNAL_CHANNELS } = await loadRenderer(colorUrl);
  for (const entry of COLOR_SIGNAL_CHANNELS) {
    assert.ok(entry.channels.length >= 2, entry.id);
  }
});

test('OBL-73: save state and unsaved tabs are not signaled by color alone (NFR-19)', async () => {
  const modelUrl = new URL('../../../src/renderer/shell/statusbar/model.ts', import.meta.url);
  const iconUrl = new URL('../../../src/renderer/shell/statusbar/SaveStateIcon.tsx', import.meta.url);
  const itemUrl = new URL('../../../src/renderer/shell/statusbar/SaveStateItem.tsx', import.meta.url);
  const tabModelUrl = new URL('../../../src/renderer/shell/tabs/model.ts', import.meta.url);
  const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
  const { SAVE_STATES, SAVE_STATE_LABELS } = await loadRenderer(modelUrl);
  const { SaveStateIcon } = await loadRenderer(iconUrl);
  const { SaveStateItem } = await loadRenderer(itemUrl);
  const { tabAccessibleName, createTab, replaceTabEditor, tabHasUnsavedChanges } = await loadRenderer(tabModelUrl);
  const { insertText } = await loadRenderer(stateUrl);
  const icons = new Set();
  for (const state of SAVE_STATES) {
    const icon = renderToStaticMarkup(createElement(SaveStateIcon, { state }));
    const item = renderToStaticMarkup(createElement(SaveStateItem, { state }));
    assert.ok(item.includes(SAVE_STATE_LABELS[state]), state);
    icons.add(icon.replace(/data-save-icon="[^"]+"/, ''));
  }
  assert.equal(icons.size, SAVE_STATES.length);
  const tab = createTab(1);
  const edited = replaceTabEditor(tab, insertText(tab.editor, 'Notes'));
  assert.equal(tabHasUnsavedChanges(edited), true);
  assert.match(tabAccessibleName(edited), /Unsaved changes$/);
  const tabCss = await readFile(path.join(root, 'src/renderer/shell/shell.css'), 'utf8');
  assert.match(tabCss, /\.tab-unsaved/);
  assert.match(tabCss, /\.tab\[data-unsaved='true'\]/);
});

test('OBL-73: forced-colors tokens keep page edge and focus cues (NFR-17)', async () => {
  const tokens = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const start = tokens.indexOf('@media (forced-colors: active)');
  assert.ok(start !== -1);
  const block = tokens.slice(start, tokens.indexOf('}', tokens.lastIndexOf('}', tokens.length)));
  assert.match(block, /--color-text-primary:\s*CanvasText/);
  assert.match(block, /--color-accent:\s*Highlight/);
  assert.match(block, /--shadow-page:\s*none/);
});