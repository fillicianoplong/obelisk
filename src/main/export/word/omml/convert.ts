import module from 'node:module';
import { cleanupOmml } from './cleanup.js';

type Mml2Omml = (mathml: string, options?: { disableDecode?: boolean }) => string;

declare const __filename: string;

const requireMml = module.createRequire(__filename);

let mml2ommlCached: Mml2Omml | null = null;

function mml2omml(): Mml2Omml {
  if (mml2ommlCached === null) {
    const loaded = requireMml('mathml2omml') as { mml2omml: Mml2Omml };
    mml2ommlCached = loaded.mml2omml;
  }
  return mml2ommlCached;
}

const MATH_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';

function needsDisableDecode(mathml: string): boolean {
  return mathml.includes('<mo><') || mathml.includes('<mi><') || mathml.includes('<mn><');
}

export function mathmlToOmml(mathml: string, display: boolean): string {
  const trimmed = mathml.trim();
  if (trimmed.length === 0) {
    throw new Error('empty MathML');
  }
  const warn = console.warn;
  console.warn = () => {};
  let omml: string;
  try {
    omml = needsDisableDecode(trimmed)
      ? mml2omml()(trimmed, { disableDecode: true })
      : mml2omml()(trimmed);
  } finally {
    console.warn = warn;
  }
  if (!omml.includes('m:oMath')) {
    throw new Error('mathml2omml did not return Office Math');
  }
  omml = cleanupOmml(omml);
  if (!display) {
    return omml;
  }
  if (omml.includes('m:oMathPara')) {
    return omml;
  }
  return `<m:oMathPara xmlns:m="${MATH_NS}">${omml}</m:oMathPara>`;
}