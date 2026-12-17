import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const highlightUrl = new URL('../../../src/renderer/editor/code-highlight.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('javascript highlighting marks keywords, strings, and comments', async () => {
  const { highlightCode } = await loadRenderer(highlightUrl);
  const text = 'const name = "ada"; // hi';
  const tokens = highlightCode('javascript', text);
  const kinds = Object.fromEntries(tokens.map((token) => [text.slice(token.from, token.to), token.kind]));
  assert.equal(kinds.const, 'keyword');
  assert.equal(kinds['"ada"'], 'string');
  assert.equal(kinds['// hi'], 'comment');
  assert.equal(highlightCode('', text).length, 0);
});

function kindsOf(highlightCode, language, text) {
  return highlightCode(language, text).map((token) => [text.slice(token.from, token.to), token.kind]);
}

test('C++ gets preprocessor, types, functions, strings, numbers, and punctuation', async () => {
  const { highlightCode } = await loadRenderer(highlightUrl);
  const text = '#include <iostream>\nint main() {\n  std::cout << "Hello, world!" << 0; // done\n  return 0;\n}';
  const tokens = kindsOf(highlightCode, 'cpp', text);
  const has = (word, kind) => assert.ok(tokens.some(([w, k]) => w === word && k === kind), `${word} is ${kind}`);
  has('#include', 'preprocessor');
  has('<iostream>', 'string');
  has('int', 'type');
  has('main', 'function');
  has('std', 'type');
  has('"Hello, world!"', 'string');
  has('0', 'number');
  has('return', 'keyword');
  has('// done', 'comment');
  assert.ok(tokens.some(([, kind]) => kind === 'punctuation'));
  const kinds = new Set(tokens.map(([, kind]) => kind));
  assert.ok(kinds.size >= 7, `C++ sample uses ${kinds.size} token kinds`);
});

test('the chosen language changes the colors', async () => {
  const { highlightCode } = await loadRenderer(highlightUrl);
  const text = '#include <x>\nstd::string name = ; // note';
  const cpp = JSON.stringify(highlightCode('cpp', text));
  assert.notEqual(cpp, JSON.stringify(highlightCode('python', text)));
  assert.notEqual(cpp, JSON.stringify(highlightCode('css', text)));
  assert.equal(highlightCode('', text).length, 0);
  assert.equal(highlightCode('nonsense', text).length, 0);
});

test('Python, Java, Go, Rust, SQL, and shell color their own keywords and types', async () => {
  const { highlightCode } = await loadRenderer(highlightUrl);
  const expectKind = (language, text, word, kind) => {
    const hit = kindsOf(highlightCode, language, text).find(([w]) => w === word);
    assert.equal(hit?.[1], kind, `${language}: ${word}`);
  };
  expectKind('python', 'def run(x):\n    return None  # note', 'def', 'keyword');
  expectKind('python', 'def run(x):\n    return None  # note', 'run', 'function');
  expectKind('python', 'def run(x):\n    return None  # note', '# note', 'comment');
  expectKind('java', '@Override\npublic String name() { return "a"; }', '@Override', 'preprocessor');
  expectKind('java', '@Override\npublic String name() { return "a"; }', 'String', 'type');
  expectKind('go', 'func main() { var n int = 3 }', 'int', 'type');
  expectKind('rust', "fn show<'a>(s: &'a str) -> i32 { 1 }", "'a", 'type');
  expectKind('rust', 'fn show() -> i32 { 1 }', 'fn', 'keyword');
  expectKind('sql', 'SELECT name FROM users WHERE id = 7 -- c', 'SELECT', 'keyword');
  expectKind('sql', 'SELECT name FROM users WHERE id = 7 -- c', '7', 'number');
  expectKind('shell', '#!/bin/sh\necho "$HOME" && ls', '#!/bin/sh', 'preprocessor');
  expectKind('shell', '#!/bin/sh\necho "$HOME" && ls', 'echo', 'function');
  expectKind('typescript', 'const n: number = 1', 'number', 'type');
});

test('JSON, HTML, CSS, and Markdown get structure colors', async () => {
  const { highlightCode } = await loadRenderer(highlightUrl);
  const kind = (language, text, word) => kindsOf(highlightCode, language, text).find(([w]) => w === word)?.[1];
  assert.equal(kind('json', '{"a": [1, true, "b"]}', '"a"'), 'property');
  assert.equal(kind('json', '{"a": [1, true, "b"]}', '"b"'), 'string');
  assert.equal(kind('json', '{"a": [1, true, "b"]}', 'true'), 'keyword');
  assert.equal(kind('html', '<a href="x">hi</a>', 'a'), 'tag');
  assert.equal(kind('html', '<a href="x">hi</a>', 'href'), 'attribute');
  assert.equal(kind('html', '<a href="x">hi</a>', '"x"'), 'string');
  const css = '.card { color: #fff; margin: 4px; background: rgb(0, 0, 0) !important; }';
  assert.equal(kind('css', css, '.card'), 'type');
  assert.equal(kind('css', css, 'color'), 'property');
  assert.equal(kind('css', css, '#fff'), 'number');
  assert.equal(kind('css', css, '4px'), 'number');
  assert.equal(kind('css', css, 'rgb'), 'function');
  assert.equal(kind('css', css, 'important'), 'keyword');
  const md = '# Title\n- item with `code` and [link](http://x)';
  assert.equal(kind('markdown', md, '# Title'), 'keyword');
  assert.equal(kind('markdown', md, '`code`'), 'string');
  assert.equal(kind('markdown', md, 'link'), 'function');
});

test('tokens never overlap and stay in range', async () => {
  const { highlightCode, CODE_LANGUAGE_OPTIONS } = await loadRenderer(highlightUrl);
  const text = '#include <a>\nint f(char *s) { /* c */ return s[0] + 1.5e3; }\n"unterminated';
  for (const option of CODE_LANGUAGE_OPTIONS) {
    let last = 0;
    for (const token of highlightCode(option.id, text)) {
      assert.ok(token.from >= last, `${option.id} overlaps`);
      assert.ok(token.to > token.from && token.to <= text.length, `${option.id} range`);
      last = token.to;
    }
  }
});

test('choosing a language stores it and paints token classes', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'code', id: id(4), text: 'const n = 1;', language: 'javascript' }],
  }));
  const view = new EditorView(host, { state });
  try {
    assert.equal(view.state.doc.child(0).attrs.language, 'javascript');
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 2)));
    assert.ok(view.dom.querySelector('.code-token-keyword'), 'keyword token is painted');
    const keyword = view.dom.querySelector('.code-token-keyword');
    assert.equal(keyword.textContent, 'const');
  } finally {
    view.destroy();
    restore();
  }
});

test('code highlight plugin walks nested code blocks with descendants', async () => {
  const pluginPath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../src/renderer/editor/code-highlight-plugin.ts',
  );
  const source = await readFile(pluginPath, 'utf8');
  assert.match(source, /state\.doc\.descendants/);
});
