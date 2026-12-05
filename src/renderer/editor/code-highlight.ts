export type CodeTokenKind = 'keyword' | 'string' | 'comment' | 'number';

export interface CodeToken {
  from: number;
  to: number;
  kind: CodeTokenKind;
}

const C_LIKE = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'default', 'do', 'else',
  'export', 'extends', 'false', 'for', 'function', 'if', 'import', 'in', 'interface',
  'let', 'new', 'null', 'of', 'private', 'protected', 'public', 'return', 'static',
  'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'var',
  'void', 'while', 'async', 'await', 'yield',
]);

const PYTHON = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def',
  'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global', 'if',
  'import', 'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass', 'raise',
  'return', 'True', 'try', 'while', 'with', 'yield',
]);

const SQL = new Set([
  'and', 'as', 'asc', 'by', 'create', 'delete', 'desc', 'from', 'group', 'inner',
  'insert', 'into', 'join', 'left', 'limit', 'not', 'null', 'on', 'or', 'order',
  'outer', 'right', 'select', 'set', 'table', 'update', 'values', 'where',
]);

const SHELL = new Set([
  'case', 'do', 'done', 'echo', 'elif', 'else', 'esac', 'exit', 'fi', 'for',
  'function', 'if', 'in', 'return', 'then', 'while',
]);

const JSON_WORDS = new Set(['true', 'false', 'null']);

type CommentStyle = 'slash' | 'hash' | 'sql' | 'html' | 'css';

interface LanguageProfile {
  keywords: Set<string>;
  comments: CommentStyle;
}

function profile(language: string): LanguageProfile | null {
  switch (language) {
    case 'javascript':
    case 'typescript':
    case 'java':
    case 'c':
    case 'cpp':
    case 'go':
    case 'rust':
      return { keywords: C_LIKE, comments: 'slash' };
    case 'python':
      return { keywords: PYTHON, comments: 'hash' };
    case 'sql':
      return { keywords: SQL, comments: 'sql' };
    case 'shell':
      return { keywords: SHELL, comments: 'hash' };
    case 'json':
      return { keywords: JSON_WORDS, comments: 'slash' };
    case 'html':
      return { keywords: new Set(), comments: 'html' };
    case 'css':
      return { keywords: new Set(['important']), comments: 'css' };
    case 'markdown':
      return { keywords: new Set(), comments: 'hash' };
    default:
      return null;
  }
}

function pushWord(tokens: CodeToken[], keywords: Set<string>, word: string, from: number): void {
  if (keywords.has(word)) {
    tokens.push({ from, to: from + word.length, kind: 'keyword' });
  }
}

/** Token spans for a code block. Plain text and unknown languages stay uncolored. */
export function highlightCode(language: string, text: string): CodeToken[] {
  const lang = profile(language.trim().toLowerCase());
  if (lang === null || text.length === 0) {
    return [];
  }
  const tokens: CodeToken[] = [];
  const { keywords, comments } = lang;
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    if (comments === 'slash' && rest.startsWith('//')) {
      const end = text.indexOf('\n', index);
      const to = end < 0 ? text.length : end;
      tokens.push({ from: index, to, kind: 'comment' });
      index = to;
      continue;
    }
    if (comments === 'hash' && rest.startsWith('#')) {
      const end = text.indexOf('\n', index);
      const to = end < 0 ? text.length : end;
      tokens.push({ from: index, to, kind: 'comment' });
      index = to;
      continue;
    }
    if (comments === 'sql' && rest.startsWith('--')) {
      const end = text.indexOf('\n', index);
      const to = end < 0 ? text.length : end;
      tokens.push({ from: index, to, kind: 'comment' });
      index = to;
      continue;
    }
    if ((comments === 'slash' || comments === 'css' || comments === 'sql') && rest.startsWith('/*')) {
      const end = text.indexOf('*/', index + 2);
      const to = end < 0 ? text.length : end + 2;
      tokens.push({ from: index, to, kind: 'comment' });
      index = to;
      continue;
    }
    if (comments === 'html' && rest.startsWith('<!--')) {
      const end = text.indexOf('-->', index + 4);
      const to = end < 0 ? text.length : end + 3;
      tokens.push({ from: index, to, kind: 'comment' });
      index = to;
      continue;
    }
    const quote = text[index];
    if (quote === '"' || quote === "'" || quote === '`') {
      let cursor = index + 1;
      while (cursor < text.length) {
        if (text[cursor] === '\\') {
          cursor += 2;
          continue;
        }
        if (text[cursor] === quote) {
          cursor += 1;
          break;
        }
        if (quote !== '`' && text[cursor] === '\n') {
          break;
        }
        cursor += 1;
      }
      tokens.push({ from: index, to: cursor, kind: 'string' });
      index = cursor;
      continue;
    }
    if (comments === 'html' && quote === '<') {
      const close = text.indexOf('>', index + 1);
      const to = close < 0 ? Math.min(text.length, index + 1) : close + 1;
      tokens.push({ from: index, to, kind: 'keyword' });
      index = to;
      continue;
    }
    if ((quote ?? '').match(/[0-9]/) && (index === 0 || /[^A-Za-z0-9_]/.test(text[index - 1] ?? ''))) {
      let cursor = index + 1;
      while (cursor < text.length && /[0-9.]/.test(text[cursor] ?? '')) {
        cursor += 1;
      }
      tokens.push({ from: index, to: cursor, kind: 'number' });
      index = cursor;
      continue;
    }
    if ((quote ?? '').match(/[A-Za-z_]/)) {
      let cursor = index + 1;
      while (cursor < text.length && /[A-Za-z0-9_]/.test(text[cursor] ?? '')) {
        cursor += 1;
      }
      pushWord(tokens, keywords, text.slice(index, cursor), index);
      index = cursor;
      continue;
    }
    index += 1;
  }
  return tokens;
}

export const CODE_LANGUAGE_OPTIONS: readonly { id: string; label: string }[] = [
  { id: '', label: 'Plain text' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'json', label: 'JSON' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'sql', label: 'SQL' },
  { id: 'shell', label: 'Shell' },
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'java', label: 'Java' },
  { id: 'go', label: 'Go' },
  { id: 'rust', label: 'Rust' },
  { id: 'markdown', label: 'Markdown' },
];
