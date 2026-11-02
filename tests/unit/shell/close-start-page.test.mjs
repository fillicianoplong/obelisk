import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const closeUrl = new URL('../../../src/renderer/shell/tabs/close.ts', import.meta.url);
const launchUrl = new URL('../../../src/renderer/shell/tabs/launch.ts', import.meta.url);
const openedUrl = new URL('../../../src/renderer/shell/tabs/opened.ts', import.meta.url);
function openedFile(name = 'Field notes.obk') {
  return {
    status: 'ok',
    handle: 'file-1',
    name,
    document: {
      view: 'pages',
      page: { paper: 'letter' },
      header: { id: 'h' },
      footer: { id: 'f' },
      blocks: [{ type: 'paragraph', id: 'p', content: [{ type: 'text', text: 'Field notes' }] }],
    },
    images: [],
    stat: { size: 40, modifiedMs: 1 },
  };
}

test('appliedTabClose clears tabs and active id when the last tab closes', async () => {
  const { appliedTabClose } = await loadRenderer(closeUrl);
  const tabs = [{ id: 'only', unsaved: false }];
  assert.deepEqual(appliedTabClose(tabs, 'only', 'only', { force: true }), {
    remaining: [],
    activeId: '',
  });
});

test('appliedTabClose keeps siblings and picks the next active tab', async () => {
  const { appliedTabClose } = await loadRenderer(closeUrl);
  const tabs = [
    { id: 'notes', unsaved: false },
    { id: 'lab', unsaved: false },
  ];
  assert.deepEqual(appliedTabClose(tabs, 'notes', 'notes', { force: true }), {
    remaining: [{ id: 'lab', unsaved: false }],
    activeId: 'lab',
  });
});

test('appliedTabClose forwards prompt and missing results', async () => {
  const { appliedTabClose } = await loadRenderer(closeUrl);
  const tabs = [{ id: 'notes', unsaved: true }];
  assert.deepEqual(appliedTabClose(tabs, 'notes', 'notes'), {
    action: 'prompt',
    prompt: { tabId: 'notes' },
    activeId: null,
  });
  assert.deepEqual(appliedTabClose(tabs, 'missing', 'notes'), { action: 'missing' });
});

test('opening a document from the start page replaces an empty tab list', async () => {
  const { applyOpenResult } = await loadRenderer(openedUrl);
  const { startupTabsAfterLaunch } = await loadRenderer(launchUrl);
  const empty = startupTabsAfterLaunch([]);
  assert.equal(empty.tabs.length, 0);
  assert.equal(empty.activeId, '');

  const opened = applyOpenResult(empty.tabs, empty.activeId, openedFile());
  assert.equal(opened.tabs.length, 1);
  assert.equal(opened.activeId, 'file-1');
  assert.equal(opened.tabs[0].title, 'Field notes.obk');
});