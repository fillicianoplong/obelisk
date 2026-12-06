export type CodeTokenKind =
  | 'keyword'
  | 'type'
  | 'string'
  | 'number'
  | 'comment'
  | 'preprocessor'
  | 'function'
  | 'punctuation'
  | 'property'
  | 'tag'
  | 'attribute';

export interface CodeToken {
  from: number;
  to: number;
  kind: CodeTokenKind;
}

function words(list: string): ReadonlySet<string> {
  return new Set(list.split(/\s+/).filter((word) => word.length > 0));
}

const EMPTY: ReadonlySet<string> = new Set();

const JS_KEYWORDS = words(`
  break case catch class const continue debugger default delete do else export extends
  false finally for from function if import in instanceof let new null of return static
  super switch this throw true try typeof undefined var void while with yield async await
  as get set enum implements interface namespace public private protected readonly
  abstract declare keyof satisfies is infer
`);
const JS_TYPES = words(`
  string number boolean any unknown never object symbol bigint Array Map Set Promise Record
  Partial Required Readonly Date Error RegExp Object String Number Boolean Function
  console window document Math JSON
`);
const TS_TYPES = JS_TYPES;

const C_KEYWORDS = words(`
  auto break case const continue default do else enum extern for goto if inline register
  restrict return sizeof static struct switch typedef union volatile while NULL true false
`);
const C_TYPES = words(`
  void char short int long float double signed unsigned bool size_t ssize_t ptrdiff_t
  int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t FILE wchar_t
`);

const CPP_KEYWORDS = words(`
  alignas alignof and and_eq asm auto bitand bitor break case catch class compl concept
  const consteval constexpr constinit const_cast continue co_await co_return co_yield
  decltype default delete do dynamic_cast else enum explicit export extern false final for
  friend goto if inline mutable namespace new noexcept not not_eq nullptr operator or
  or_eq override private protected public register reinterpret_cast requires return
  sizeof static static_assert static_cast struct switch template this thread_local throw
  true try typedef typeid typename union using virtual volatile while xor xor_eq NULL
`);
const CPP_TYPES = words(`
  void char char8_t char16_t char32_t wchar_t short int long float double signed unsigned
  bool size_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t
  std string wstring string_view vector map unordered_map set unordered_set list deque
  array pair tuple optional variant shared_ptr unique_ptr weak_ptr function thread mutex
  ostream istream iostream ifstream ofstream stringstream cin cout cerr
`);

const JAVA_KEYWORDS = words(`
  abstract assert break case catch class const continue default do else enum extends
  final finally for goto if implements import instanceof interface native new package
  private protected public return static strictfp super switch synchronized this throw
  throws transient try volatile while var record sealed permits yield true false null
`);
const JAVA_TYPES = words(`
  void boolean byte char short int long float double String Object Integer Long Double
  Float Boolean Character List Map Set ArrayList HashMap HashSet Optional System Math
`);

const GO_KEYWORDS = words(`
  break case chan const continue default defer else fallthrough for func go goto if import
  interface map package range return select struct switch type var true false nil iota
`);
const GO_TYPES = words(`
  bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune
  string uint uint8 uint16 uint32 uint64 uintptr any
`);

const RUST_KEYWORDS = words(`
  as async await break const continue crate dyn else enum extern false fn for if impl in
  let loop match mod move mut pub ref return self static struct super trait true type
  unsafe use where while macro_rules
`);
const RUST_TYPES = words(`
  i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec
  Option Result Box Self Some None Ok Err HashMap HashSet Rc Arc
`);

const PY_KEYWORDS = words(`
  and as assert async await break class continue def del elif else except False finally
  for from global if import in is lambda None nonlocal not or pass raise return True try
  while with yield self cls match case
`);
const PY_TYPES = words(`
  int str float bool list dict set tuple frozenset bytes bytearray object type complex
  range Exception ValueError TypeError KeyError
`);

const SQL_KEYWORDS = words(`
  add all alter and any as asc between by case check column constraint create cross
  database default delete desc distinct drop else end exists foreign from full group
  having if in index inner insert into is join key left like limit not null offset on or
  order outer primary references right select set table then truncate union unique update
  values view when where with
`);
const SQL_TYPES = words(`
  int integer bigint smallint tinyint decimal numeric float real double boolean bool date
  datetime timestamp time text varchar char blob json uuid serial
`);

const SHELL_KEYWORDS = words(`
  case do done elif else esac fi for function if in select then time until while
`);
const SHELL_COMMANDS = words(`
  alias cat cd chmod chown cp curl echo eval exec exit export git grep kill ln ls mkdir mv
  printf pwd read return rm sed set shift source sudo test touch trap unset wait which
`);

const JSON_KEYWORDS = words('true false null');

interface Profile {
  keywords: ReadonlySet<string>;
  types: ReadonlySet<string>;
  commands: ReadonlySet<string>;
  line: readonly string[];
  block: readonly [string, string] | null;
  quotes: string;
  tripleQuotes: boolean;
  preprocessor: boolean;
  shebang: boolean;
  annotations: boolean;
  pascalTypes: boolean;
  foldCase: boolean;
  lifetimes: boolean;
  variables: boolean;
  keyStrings: boolean;
  dollarIdents: boolean;
}

const BASE: Profile = {
  keywords: EMPTY,
  types: EMPTY,
  commands: EMPTY,
  line: ['//'],
  block: ['/*', '*/'],
  quotes: '"\'`',
  tripleQuotes: false,
  preprocessor: false,
  shebang: false,
  annotations: false,
  pascalTypes: false,
  foldCase: false,
  lifetimes: false,
  variables: false,
  keyStrings: false,
  dollarIdents: false,
};

type Language =
  | { kind: 'generic'; profile: Profile }
  | { kind: 'html' }
  | { kind: 'css' }
  | { kind: 'markdown' };

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  h: 'c',
  hpp: 'cpp',
  py: 'python',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  rs: 'rust',
  golang: 'go',
  md: 'markdown',
  htm: 'html',
  xml: 'html',
};

function languageFor(raw: string): Language | null {
  const name = raw.trim().toLowerCase();
  const id = LANGUAGE_ALIASES[name] ?? name;
  switch (id) {
    case 'javascript':
      return {
        kind: 'generic',
        profile: {
          ...BASE, keywords: JS_KEYWORDS, types: JS_TYPES, pascalTypes: true, dollarIdents: true,
        },
      };
    case 'typescript':
      return {
        kind: 'generic',
        profile: {
          ...BASE,
          keywords: JS_KEYWORDS,
          types: TS_TYPES,
          pascalTypes: true,
          dollarIdents: true,
          annotations: true,
        },
      };
    case 'c':
      return {
        kind: 'generic',
        profile: { ...BASE, keywords: C_KEYWORDS, types: C_TYPES, preprocessor: true },
      };
    case 'cpp':
      return {
        kind: 'generic',
        profile: {
          ...BASE, keywords: CPP_KEYWORDS, types: CPP_TYPES, preprocessor: true, pascalTypes: true,
        },
      };
    case 'java':
      return {
        kind: 'generic',
        profile: {
          ...BASE, keywords: JAVA_KEYWORDS, types: JAVA_TYPES, annotations: true, pascalTypes: true,
        },
      };
    case 'go':
      return {
        kind: 'generic',
        profile: { ...BASE, keywords: GO_KEYWORDS, types: GO_TYPES, pascalTypes: true, quotes: '"\'`' },
      };
    case 'rust':
      return {
        kind: 'generic',
        profile: {
          ...BASE, keywords: RUST_KEYWORDS, types: RUST_TYPES, pascalTypes: true, lifetimes: true,
          annotations: true, quotes: '"\'',
        },
      };
    case 'python':
      return {
        kind: 'generic',
        profile: {
          ...BASE,
          keywords: PY_KEYWORDS,
          types: PY_TYPES,
          line: ['#'],
          block: null,
          tripleQuotes: true,
          pascalTypes: true,
          annotations: true,
          quotes: '"\'',
        },
      };
    case 'sql':
      return {
        kind: 'generic',
        profile: {
          ...BASE,
          keywords: SQL_KEYWORDS,
          types: SQL_TYPES,
          line: ['--'],
          foldCase: true,
          quotes: '"\'`',
        },
      };
    case 'shell':
      return {
        kind: 'generic',
        profile: {
          ...BASE,
          keywords: SHELL_KEYWORDS,
          commands: SHELL_COMMANDS,
          line: ['#'],
          block: null,
          shebang: true,
          variables: true,
          quotes: '"\'`',
        },
      };
    case 'json':
      return {
        kind: 'generic',
        profile: {
          ...BASE, keywords: JSON_KEYWORDS, line: ['//'], keyStrings: true, quotes: '"',
        },
      };
    case 'html':
      return { kind: 'html' };
    case 'css':
      return { kind: 'css' };
    case 'markdown':
      return { kind: 'markdown' };
    default:
      return null;
  }
}

class TokenSink {
  readonly tokens: CodeToken[] = [];

  add(from: number, to: number, kind: CodeTokenKind): void {
    if (to <= from) {
      return;
    }
    const last = this.tokens[this.tokens.length - 1];
    if (kind === 'punctuation' && last !== undefined && last.kind === 'punctuation' && last.to === from) {
      last.to = to;
      return;
    }
    this.tokens.push({ from, to, kind });
  }
}

const NUMBER = /0[xX][0-9a-fA-F_']+[uUlL]*|0[bB][01_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?[uUlLfFdDnN]*/y;
const IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;
const IDENT_DOLLAR = /[A-Za-z_$][A-Za-z0-9_$]*/y;
const PASCAL = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;
const PUNCTUATION = /[{}()[\];,.:+\-*/%=<>!&|^~?\\]/;

function matchAt(re: RegExp, text: string, index: number): string | null {
  re.lastIndex = index;
  const hit = re.exec(text);
  return hit === null ? null : hit[0];
}

function lineEnd(text: string, index: number): number {
  const end = text.indexOf('\n', index);
  return end < 0 ? text.length : end;
}

function nextNonSpace(text: string, index: number): string {
  let cursor = index;
  while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t')) {
    cursor += 1;
  }
  return text.charAt(cursor);
}

function stringEnd(text: string, index: number, quote: string, multiline: boolean): number {
  let cursor = index + 1;
  while (cursor < text.length) {
    const ch = text.charAt(cursor);
    if (ch === '\\') {
      cursor += 2;
      continue;
    }
    if (ch === quote) {
      return cursor + 1;
    }
    if (!multiline && ch === '\n') {
      return cursor;
    }
    cursor += 1;
  }
  return text.length;
}

function onlySpaceBefore(text: string, index: number): boolean {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  return text.slice(start, index).trim().length === 0;
}

function scanGeneric(text: string, p: Profile): CodeToken[] {
  const sink = new TokenSink();
  const ident = p.dollarIdents ? IDENT_DOLLAR : IDENT;
  let index = 0;
  if (p.shebang && text.startsWith('#!')) {
    const to = lineEnd(text, 0);
    sink.add(0, to, 'preprocessor');
    index = to;
  }
  while (index < text.length) {
    const ch = text.charAt(index);
    const line = p.line.find((opener) => text.startsWith(opener, index));
    if (line !== undefined) {
      const to = lineEnd(text, index);
      sink.add(index, to, 'comment');
      index = to;
      continue;
    }
    if (p.block !== null && text.startsWith(p.block[0], index)) {
      const close = text.indexOf(p.block[1], index + p.block[0].length);
      const to = close < 0 ? text.length : close + p.block[1].length;
      sink.add(index, to, 'comment');
      index = to;
      continue;
    }
    if (p.preprocessor && ch === '#' && onlySpaceBefore(text, index)) {
      const directive = matchAt(/#[ \t]*[A-Za-z_]+/y, text, index);
      if (directive !== null) {
        sink.add(index, index + directive.length, 'preprocessor');
        index += directive.length;
        if (/^#[ \t]*(?:include|import)$/.test(directive)) {
          const path = matchAt(/[ \t]*<[^>\n]*>/y, text, index);
          if (path !== null) {
            const lead = path.length - path.trimStart().length;
            sink.add(index + lead, index + path.length, 'string');
            index += path.length;
          }
        }
        continue;
      }
    }
    if (p.variables && ch === '$') {
      const variable = matchAt(/\$(?:\{[^}\n]*\}|[A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])/y, text, index);
      if (variable !== null) {
        sink.add(index, index + variable.length, 'property');
        index += variable.length;
        continue;
      }
    }
    if (p.annotations && ch === '@') {
      const name = matchAt(/@[A-Za-z_][A-Za-z0-9_.]*/y, text, index);
      if (name !== null) {
        sink.add(index, index + name.length, 'preprocessor');
        index += name.length;
        continue;
      }
    }
    if (p.lifetimes && ch === '\'') {
      const lifetime = matchAt(/'[A-Za-z_]\w*(?!['\w])/y, text, index);
      if (lifetime !== null) {
        sink.add(index, index + lifetime.length, 'type');
        index += lifetime.length;
        continue;
      }
    }
    if (p.quotes.includes(ch)) {
      const triple = ch.repeat(3);
      let to: number;
      if (p.tripleQuotes && text.startsWith(triple, index)) {
        const close = text.indexOf(triple, index + 3);
        to = close < 0 ? text.length : close + 3;
      } else {
        to = stringEnd(text, index, ch, ch === '`');
      }
      const isKey = p.keyStrings && nextNonSpace(text, to) === ':';
      sink.add(index, to, isKey ? 'property' : 'string');
      index = to;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      const number = matchAt(NUMBER, text, index);
      if (number !== null) {
        sink.add(index, index + number.length, 'number');
        index += number.length;
        continue;
      }
    }
    if (/[A-Za-z_$]/.test(ch) && (ch !== '$' || p.dollarIdents)) {
      const word = matchAt(ident, text, index);
      if (word !== null) {
        const key = p.foldCase ? word.toLowerCase() : word;
        let kind: CodeTokenKind | null = null;
        if (p.keywords.has(key)) {
          kind = 'keyword';
        } else if (p.types.has(key)) {
          kind = 'type';
        } else if (p.commands.has(word)) {
          kind = 'function';
        } else if (p.pascalTypes && PASCAL.test(word)) {
          kind = 'type';
        } else if (nextNonSpace(text, index + word.length) === '(') {
          kind = 'function';
        }
        if (kind !== null) {
          sink.add(index, index + word.length, kind);
        }
        index += word.length;
        continue;
      }
    }
    if (PUNCTUATION.test(ch)) {
      sink.add(index, index + 1, 'punctuation');
    }
    index += 1;
  }
  return sink.tokens;
}

function scanHtml(text: string): CodeToken[] {
  const sink = new TokenSink();
  let index = 0;
  while (index < text.length) {
    if (text.startsWith('<!--', index)) {
      const close = text.indexOf('-->', index + 4);
      const to = close < 0 ? text.length : close + 3;
      sink.add(index, to, 'comment');
      index = to;
      continue;
    }
    if (text.startsWith('<!', index)) {
      const close = text.indexOf('>', index);
      const to = close < 0 ? text.length : close + 1;
      sink.add(index, to, 'preprocessor');
      index = to;
      continue;
    }
    const open = matchAt(/<\/?(?=[A-Za-z])/y, text, index);
    if (open === null) {
      index += 1;
      continue;
    }
    sink.add(index, index + open.length, 'punctuation');
    index += open.length;
    const name = matchAt(/[A-Za-z][A-Za-z0-9:-]*/y, text, index);
    if (name !== null) {
      sink.add(index, index + name.length, 'tag');
      index += name.length;
    }
    while (index < text.length) {
      const ch = text.charAt(index);
      if (ch === '>' || text.startsWith('/>', index)) {
        const width = ch === '>' ? 1 : 2;
        sink.add(index, index + width, 'punctuation');
        index += width;
        break;
      }
      if (ch === '<') {
        break;
      }
      if (ch === '=') {
        sink.add(index, index + 1, 'punctuation');
        index += 1;
        continue;
      }
      if (ch === '"' || ch === '\'') {
        const to = stringEnd(text, index, ch, true);
        sink.add(index, to, 'string');
        index = to;
        continue;
      }
      const attribute = matchAt(/[^\s=<>/"']+/y, text, index);
      if (attribute !== null) {
        sink.add(index, index + attribute.length, 'attribute');
        index += attribute.length;
        continue;
      }
      index += 1;
    }
  }
  return sink.tokens;
}

function scanCss(text: string): CodeToken[] {
  const sink = new TokenSink();
  let depth = 0;
  let inValue = false;
  let index = 0;
  while (index < text.length) {
    const ch = text.charAt(index);
    if (text.startsWith('/*', index)) {
      const close = text.indexOf('*/', index + 2);
      const to = close < 0 ? text.length : close + 2;
      sink.add(index, to, 'comment');
      index = to;
      continue;
    }
    if (ch === '"' || ch === '\'') {
      const to = stringEnd(text, index, ch, false);
      sink.add(index, to, 'string');
      index = to;
      continue;
    }
    if (ch === '{') {
      depth += 1;
      inValue = false;
      sink.add(index, index + 1, 'punctuation');
      index += 1;
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      inValue = false;
      sink.add(index, index + 1, 'punctuation');
      index += 1;
      continue;
    }
    if (ch === ';') {
      inValue = false;
      sink.add(index, index + 1, 'punctuation');
      index += 1;
      continue;
    }
    if (ch === '@') {
      const at = matchAt(/@[A-Za-z-]+/y, text, index);
      if (at !== null) {
        sink.add(index, index + at.length, 'keyword');
        index += at.length;
        continue;
      }
    }
    if (ch === '#') {
      const hex = inValue ? matchAt(/#[0-9a-fA-F]{3,8}\b/y, text, index) : null;
      if (hex !== null) {
        sink.add(index, index + hex.length, 'number');
        index += hex.length;
        continue;
      }
      const id = matchAt(/#[A-Za-z_-][\w-]*/y, text, index);
      if (id !== null) {
        sink.add(index, index + id.length, inValue ? 'number' : 'type');
        index += id.length;
        continue;
      }
    }
    if (ch === '.' && !inValue && depth === 0) {
      const cls = matchAt(/\.[A-Za-z_-][\w-]*/y, text, index);
      if (cls !== null) {
        sink.add(index, index + cls.length, 'type');
        index += cls.length;
        continue;
      }
    }
    if (ch === ':' && depth === 0) {
      const pseudo = matchAt(/::?[A-Za-z-]+/y, text, index);
      if (pseudo !== null) {
        sink.add(index, index + pseudo.length, 'keyword');
        index += pseudo.length;
        continue;
      }
    }
    if (ch === ':' && depth > 0 && !inValue) {
      inValue = true;
      sink.add(index, index + 1, 'punctuation');
      index += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ((ch === '.' || ch === '-') && /\d/.test(text.charAt(index + 1)))) {
      const number = matchAt(/-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:%|[A-Za-z]+)?/y, text, index);
      if (number !== null) {
        sink.add(index, index + number.length, 'number');
        index += number.length;
        continue;
      }
    }
    if (/[A-Za-z_-]/.test(ch)) {
      const word = matchAt(/-{0,2}[A-Za-z_][\w-]*/y, text, index);
      if (word !== null) {
        const after = nextNonSpace(text, index + word.length);
        let kind: CodeTokenKind | null = null;
        if (inValue) {
          if (after === '(') {
            kind = 'function';
          } else if (text.charAt(index - 1) === '!') {
            kind = 'keyword';
          }
        } else if (depth > 0) {
          kind = after === ':' ? 'property' : 'tag';
        } else {
          kind = 'tag';
        }
        if (kind !== null) {
          sink.add(index, index + word.length, kind);
        }
        index += word.length;
        continue;
      }
    }
    if (PUNCTUATION.test(ch)) {
      sink.add(index, index + 1, 'punctuation');
    }
    index += 1;
  }
  return sink.tokens;
}

const MD_INLINE = /`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]*\]\([^)\n]*\)/g;

function scanMarkdownInline(sink: TokenSink, text: string, from: number, to: number): void {
  const slice = text.slice(from, to);
  MD_INLINE.lastIndex = 0;
  let hit = MD_INLINE.exec(slice);
  while (hit !== null) {
    const start = from + hit.index;
    const value = hit[0];
    if (value.startsWith('`')) {
      sink.add(start, start + value.length, 'string');
    } else if (value.startsWith('**')) {
      sink.add(start, start + value.length, 'type');
    } else {
      const split = value.indexOf('](');
      sink.add(start, start + 1, 'punctuation');
      sink.add(start + 1, start + split, 'function');
      sink.add(start + split, start + split + 2, 'punctuation');
      sink.add(start + split + 2, start + value.length - 1, 'string');
      sink.add(start + value.length - 1, start + value.length, 'punctuation');
    }
    hit = MD_INLINE.exec(slice);
  }
}

function scanMarkdown(text: string): CodeToken[] {
  const sink = new TokenSink();
  let index = 0;
  let fence: string | null = null;
  while (index <= text.length) {
    const end = lineEnd(text, index);
    const line = text.slice(index, end);
    const fenceMark = /^\s*(```|~~~)/.exec(line);
    if (fenceMark !== null) {
      const mark = fenceMark[1] ?? '```';
      if (fence === null) {
        fence = mark;
      } else if (fence === mark) {
        fence = null;
      }
      sink.add(index, end, 'comment');
    } else if (fence !== null) {
      sink.add(index, end, 'string');
    } else if (/^#{1,6}\s/.test(line)) {
      sink.add(index, end, 'keyword');
    } else {
      const marker = /^\s*(?:[-*+]|\d+[.)]|>)\s/.exec(line);
      let inlineFrom = index;
      if (marker !== null) {
        const lead = marker[0].length - marker[0].trimStart().length;
        sink.add(index + lead, index + marker[0].length - 1, 'punctuation');
        inlineFrom = index + marker[0].length;
      }
      scanMarkdownInline(sink, text, inlineFrom, end);
    }
    index = end + 1;
  }
  return sink.tokens;
}

/** Token spans for a code block. Plain text and unknown languages stay uncolored. */
export function highlightCode(language: string, text: string): CodeToken[] {
  const lang = languageFor(language);
  if (lang === null || text.length === 0) {
    return [];
  }
  switch (lang.kind) {
    case 'html':
      return scanHtml(text);
    case 'css':
      return scanCss(text);
    case 'markdown':
      return scanMarkdown(text);
    default:
      return scanGeneric(text, lang.profile);
  }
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
