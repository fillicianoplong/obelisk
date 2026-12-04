import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { loadRenderer } from './load-renderer.mjs';

const commandsUrl = new URL('../../../src/renderer/editor/link/commands.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const schemaUrl = new URL('../../../src/renderer/editor/schema.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);
const shortcutsUrl = new URL('../../../src/renderer/shell/shortcuts.ts', import.meta.url);
const applyUrl = new URL('../../../src/renderer/shell/menus/apply.ts', import.meta.url);
const contextUrl = new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url);
const targetUrl = new URL('../../../src/renderer/shell/contextmenu/target.ts', import.meta.url);

const BLOCK = '00000000-0000-4000-8000-000000000003';

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraphFields() {
  return {
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
  };
}

function documentWith(content) {
  return {
    view: 'pageless',
    page: {
      paper: 'letter',
      orientation: 'portrait',
      margins: { top: 1, right: 1, bottom: 1, left: 1 },
    },
    header: { id: id(1), ...paragraphFields(), content: [] },
    footer: { id: id(2), ...paragraphFields(), content: [] },
    blocks: [{
      type: 'paragraph',
      id: BLOCK,
      ...paragraphFields(),
      content,
    }],
  };
}

function applyCommand(state, command) {
  let next = null;
  const ok = command(state, (tr) => {
    next = state.apply(tr);
  });
  return ok && next !== null ? next : null;
}

test('Ctrl+K maps to the link command', async () => {
  const { linkShellShortcut } = await loadRenderer(shortcutsUrl);
  const key = { altKey: false, ctrlKey: true, metaKey: false, shiftKey: false, repeat: false };
  assert.equal(linkShellShortcut({ ...key, key: 'k' }), 'insert-link');
  assert.equal(linkShellShortcut({ ...key, key: 'K' }), 'insert-link');
  assert.equal(linkShellShortcut({ ...key, key: 'k', shiftKey: true }), null);
});

test('a link mark round-trips and does not expose an href', async () => {
  const { editorSchema } = await loadRenderer(schemaUrl);
  const { editorDocFromDocument, documentFromEditorDoc } = await loadRenderer(mappingUrl);
  const base = documentWith([{ type: 'link', address: 'https://example.com/docs', text: 'Notes' }]);
  const doc = editorDocFromDocument(base);
  const text = doc.firstChild.firstChild;
  assert.equal(text.text, 'Notes');
  assert.equal(text.marks[0].type.name, 'link');
  assert.equal(text.marks[0].attrs.address, 'https://example.com/docs');
  const built = documentFromEditorDoc(base, doc, () => id(9));
  assert.equal(
    JSON.stringify(built.document.blocks[0].content),
    JSON.stringify(base.blocks[0].content),
  );

  const dom = editorSchema.marks.link.spec.toDOM(text.marks[0]);
  assert.equal(dom[0], 'a');
  assert.equal(dom[1].class, 'editor-link');
  assert.equal(dom[1]['data-link'], 'true');
  assert.equal(dom[1]['data-href'], 'https://example.com/docs');
  assert.equal(Object.hasOwn(dom[1], 'href'), false);

  const refused = editorSchema.marks.link.spec.toDOM(
    editorSchema.marks.link.create({ address: 'javascript:alert(1)' }),
  );
  assert.equal(refused[0], 'span');
  assert.equal(Object.hasOwn(refused[1], 'href'), false);
});

test('file, javascript, and network-path links are not marks when loaded', async () => {
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  for (const address of ['javascript:alert(1)', 'file:///C:/Windows', '\\\\server\\share', '//server/share']) {
    const doc = editorDocFromDocument(documentWith([{ type: 'link', address, text: 'Bad' }]));
    const text = doc.firstChild.firstChild;
    assert.equal(text.text, 'Bad', address);
    assert.equal(text.marks.length, 0, address);
  }
});

test('the link dialog command stores an allowed address and refuses the others', async () => {
  const { applyLinkCommand, linkAround, removeLinkCommand } = await loadRenderer(commandsUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  let state = createTabEditorState();
  state = insertText(state, 'Hello');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 6)));
  const linked = applyCommand(state, applyLinkCommand('Hello', 'https://example.com/docs'));
  assert.ok(linked);
  const mark = linked.doc.firstChild.firstChild.marks[0];
  assert.equal(mark.type.name, 'link');
  assert.equal(mark.attrs.address, 'https://example.com/docs');
  const inside = linked.apply(linked.tr.setSelection(TextSelection.create(linked.doc, 3)));
  assert.equal(linkAround(inside).address, 'https://example.com/docs');
  assert.equal(linkAround(inside).text, 'Hello');

  for (const address of ['javascript:alert(1)', 'file:///C:/Windows', '\\\\server\\share']) {
    assert.equal(applyCommand(state, applyLinkCommand('Hello', address)), null, address);
  }

  const cleared = applyCommand(inside, removeLinkCommand());
  assert.ok(cleared);
  assert.equal(cleared.doc.textContent, 'Hello');
  assert.equal(cleared.doc.firstChild.firstChild.marks.length, 0);
});

test('Insert Link and Open link follow the selection', async () => {
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const { applyLinkCommand } = await loadRenderer(commandsUrl);
  const { liveMenus, liveMenuEntries } = await loadRenderer(applyUrl);
  const { composeContextMenu } = await loadRenderer(contextUrl);
  const { resolveMenuKind } = await loadRenderer(targetUrl);
  let state = createTabEditorState();
  state = insertText(state, 'Hello');
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 6)));
  assert.equal(editorMenuCommand('insert-link')(state), true);
  const menus = liveMenus({
    documentTab: true,
    selectionEmpty: false,
    editorState: state,
  });
  const insert = menus.find((menu) => menu.id === 'insert');
  const linkItem = insert.entries.find((entry) => entry.id === 'insert-link');
  assert.equal(linkItem.enabled, true);

  const linked = applyCommand(state, applyLinkCommand('Hello', 'https://example.com/docs'));
  const inside = linked.apply(linked.tr.setSelection(TextSelection.create(linked.doc, 3)));
  assert.equal(resolveMenuKind(inside, 'paragraph', null, true), 'link');
  const entries = liveMenuEntries(composeContextMenu('link'), {
    documentTab: true,
    selectionEmpty: true,
    editorState: inside,
  });
  const findEntry = (rows, id) => {
    for (const entry of rows) {
      if (entry.id === id) {
        return entry;
      }
      if (entry.submenu) {
        const nested = findEntry(entry.submenu, id);
        if (nested) {
          return nested;
        }
      }
    }
    return undefined;
  };
  const open = findEntry(entries, 'link-open');
  assert.equal(open.label, 'Open link');
  assert.equal(open.enabled, true);
  assert.equal(open.command, 'link-open');

  const plain = createTabEditorState();
  const plainEntries = liveMenuEntries(composeContextMenu('link'), {
    documentTab: true,
    selectionEmpty: true,
    editorState: plain,
  });
  assert.equal(findEntry(plainEntries, 'link-open').enabled, false);
  assert.equal(resolveMenuKind(plain, 'paragraph', null, true), 'block');
});

const bubbleUrl = new URL('../../../src/renderer/editor/link/link-bubble-plugin.ts', import.meta.url);
const clickUrl = new URL('../../../src/renderer/editor/link/open-on-click.ts', import.meta.url);

function linkTarget(address = 'https://example.com/docs') {
  const anchor = {
    nodeType: 1,
    getAttribute: (name) => (name === 'data-href' ? address : null),
    closest: (selector) => (selector.includes('a.editor-link') ? anchor : null),
  };
  const text = { nodeType: 3, parentElement: anchor };
  return { anchor, text };
}

function click(target, extra = {}) {
  return { target, button: 0, detail: 1, shiftKey: false, altKey: false, ...extra };
}

test('a plain click on a link shows the bubble, and Ctrl+click goes straight to Open link', async () => {
  const { linkClickAction } = await loadRenderer(clickUrl);
  const { text } = linkTarget();
  assert.deepEqual(linkClickAction(click(text), true), { kind: 'bubble', address: 'https://example.com/docs' });
  assert.deepEqual(linkClickAction(click(text, { ctrlKey: true }), true), { kind: 'open', address: 'https://example.com/docs' });
  assert.deepEqual(
    linkClickAction(click(text, { ctrlKey: true }), false),
    { kind: 'open', address: 'https://example.com/docs' },
    'Ctrl+click opens even when the click selected the block',
  );
  assert.deepEqual(linkClickAction(click(text, { metaKey: true }), true), { kind: 'open', address: 'https://example.com/docs' });
});

test('a drag, a double click, Shift or Alt on a link shows no bubble and opens nothing', async () => {
  const { linkClickAction } = await loadRenderer(clickUrl);
  const { text } = linkTarget();
  assert.equal(linkClickAction(click(text), false), null, 'a drag leaves a selection');
  assert.equal(linkClickAction(click(text, { detail: 2 }), true), null);
  assert.equal(linkClickAction(click(text, { shiftKey: true }), true), null);
  assert.equal(linkClickAction(click(text, { altKey: true }), true), null);
  assert.equal(linkClickAction(click(text, { ctrlKey: true, detail: 2 }), true), null);
  assert.equal(linkClickAction(click(linkTarget('javascript:alert(1)').text), true), null);
});

test('the link bubble shortens long addresses in the middle', async () => {
  const { shortLinkAddress } = await loadRenderer(bubbleUrl);
  assert.equal(shortLinkAddress('https://example.com/docs'), 'example.com/docs');
  assert.equal(
    shortLinkAddress('https://docs.blender.org/manual/en/latest/getting_started/installing/windows.html'),
    'docs.blender.org/…/windows.html',
  );
  assert.equal(shortLinkAddress('mailto:someone@example.com'), 'someone@example.com');
  const long = shortLinkAddress(`https://example.com/${'a'.repeat(80)}`);
  assert.ok(long.length <= 32);
  assert.match(long, /…/);
  assert.equal(shortLinkAddress('http://example.com/a'), 'http://example.com/a', 'http:// stays so it is not mistaken for https');
});

test('a drag, a double click, Shift, Alt, or another button on a link does not open it', async () => {
  const { linkClickAddress } = await loadRenderer(clickUrl);
  const { text } = linkTarget();
  assert.equal(linkClickAddress(click(text), false), null, 'a drag leaves a selection');
  assert.equal(linkClickAddress(click(text, { detail: 2 }), true), null);
  assert.equal(linkClickAddress(click(text, { shiftKey: true }), true), null);
  assert.equal(linkClickAddress(click(text, { altKey: true }), true), null);
  assert.equal(linkClickAddress(click(text, { button: 2 }), true), null);
});

test('a click off a link, or on a refused address, opens nothing', async () => {
  const { linkClickAddress } = await loadRenderer(clickUrl);
  const plain = { nodeType: 3, parentElement: { nodeType: 1, closest: () => null, getAttribute: () => null } };
  assert.equal(linkClickAddress(click(plain), true), null);
  assert.equal(linkClickAddress(click(linkTarget('javascript:alert(1)').text), true), null);
  assert.equal(linkClickAddress(click(linkTarget('file:///C:/Windows/win.ini').text), true), null);
  assert.equal(linkClickAddress(click(null), true), null);
});
