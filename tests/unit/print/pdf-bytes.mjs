import zlib from 'node:zlib';

/** Count PDF pages without pdfinfo (works on Windows). */
export function countPdfPages(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  return (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
}

function decodePdfLiteral(raw) {
  let inner = raw.slice(1, -1);
  let out = '';
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index];
    if (char !== '\\') {
      out += char;
      continue;
    }
    index += 1;
    if (index >= inner.length) {
      break;
    }
    const next = inner[index];
    if (next === 'n') {
      out += '\n';
    } else if (next === 'r') {
      out += '\r';
    } else if (next === 't') {
      out += '\t';
    } else if (next === 'b') {
      out += '\b';
    } else if (next === 'f') {
      out += '\f';
    } else if (next >= '0' && next <= '7') {
      let octal = next;
      for (let digit = 0; digit < 2; digit += 1) {
        const peek = inner[index + 1];
        if (peek === undefined || peek < '0' || peek > '7') {
          break;
        }
        index += 1;
        octal += peek;
      }
      out += String.fromCharCode(Number.parseInt(octal, 8) & 0xff);
    } else {
      out += next;
    }
  }
  return out;
}

function hexToBytes(hex) {
  const clean = hex.replace(/\s/g, '');
  if (clean.length === 0) {
    return Buffer.alloc(0);
  }
  const padded = clean.length % 2 === 0 ? clean : `0${clean}`;
  return Buffer.from(padded, 'hex');
}

function decodeUtf16Be(bytes) {
  if (bytes.length === 0) {
    return '';
  }
  return new TextDecoder('utf-16be').decode(bytes);
}

function bytesToAscii(bytes) {
  let printable = 0;
  let out = '';
  for (const byte of bytes) {
    if (byte === 10 || byte === 13 || (byte >= 32 && byte <= 126)) {
      printable += 1;
      out += String.fromCharCode(byte);
    }
  }
  return printable >= Math.max(1, Math.floor(bytes.length * 0.6)) ? out : '';
}

function parseToUnicodeMaps(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const from = Number.parseInt(pair[1], 16);
      const toBytes = hexToBytes(pair[2]);
      const decoded = decodeUtf16Be(toBytes);
      if (decoded.length > 0) {
        map.set(from, decoded);
      }
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const range of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      let start = Number.parseInt(range[1], 16);
      const end = Number.parseInt(range[2], 16);
      let unicode = Number.parseInt(range[3], 16);
      while (start <= end) {
        map.set(start, String.fromCodePoint(unicode));
        start += 1;
        unicode += 1;
      }
    }
  }
  return map;
}

function decodePdfHexString(hex, cidMap) {
  const bytes = hexToBytes(hex);
  const ascii = bytesToAscii(bytes);
  if (ascii.length > 0) {
    return ascii;
  }
  if (cidMap.size === 0) {
    return bytes.toString('latin1');
  }
  let out = '';
  if (bytes.length % 2 === 0) {
    for (let index = 0; index < bytes.length; index += 2) {
      const code = (bytes[index] << 8) | bytes[index + 1];
      out += cidMap.get(code) ?? '';
    }
    return out;
  }
  for (const byte of bytes) {
    out += cidMap.get(byte) ?? '';
  }
  return out;
}

function collectTextFromSegment(segment, cidMap) {
  const parts = [];
  for (const match of segment.matchAll(/\((?:\\.|[^\\)])*\)/g)) {
    parts.push(decodePdfLiteral(match[0]));
  }
  for (const match of segment.matchAll(/<([0-9A-Fa-f\s]+)>/g)) {
    parts.push(decodePdfHexString(match[1], cidMap));
  }
  return parts;
}

function inflateFlateStreams(pdfLatin) {
  const inflated = [];
  for (const match of pdfLatin.matchAll(/(\d+ \d+ obj[\s\S]*?)endobj/g)) {
    const body = match[1];
    if (!/\/Filter\s*(\/FlateDecode|\[\s*\/FlateDecode)/.test(body)) {
      continue;
    }
    const streamMatch = /stream\r?\n([\s\S]*?)\r?\nendstream/.exec(body);
    if (streamMatch === null) {
      continue;
    }
    try {
      inflated.push(zlib.inflateSync(Buffer.from(streamMatch[1], 'latin1')).toString('latin1'));
    } catch {
      // skip malformed streams
    }
  }
  return inflated;
}

/**
 * Best-effort text extraction from PDF string literals, FlateDecode streams,
 * and ToUnicode CMap mappings (Chromium printToPDF output).
 */
export function extractPdfText(bytes) {
  const pdfLatin = Buffer.from(bytes).toString('latin1');
  const inflated = inflateFlateStreams(pdfLatin);
  const combined = [pdfLatin, ...inflated].join('\n');
  const cidMap = parseToUnicodeMaps(combined);
  const parts = collectTextFromSegment(pdfLatin, cidMap);
  for (const segment of inflated) {
    parts.push(...collectTextFromSegment(segment, cidMap));
  }
  return parts.join(' ');
}