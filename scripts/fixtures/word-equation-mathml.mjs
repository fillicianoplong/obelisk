import katex from 'katex';
import { FORMULA_REFERENCE_SAMPLES } from '../../dist/shared/formula/samples.js';

/** KaTeX MathML for each SRS Equation reference sample (display). */
export function mathmlForLatex(latex, displayMode = true) {
  const html = katex.renderToString(latex, {
    throwOnError: true,
    trust: false,
    displayMode,
    maxSize: 50,
    maxExpand: 1000,
    macros: {},
    strict: (code) => (code === 'htmlExtension' ? 'error' : 'ignore'),
    output: 'mathml',
  });
  const start = html.indexOf('<math');
  const end = html.lastIndexOf('</math>');
  if (start < 0 || end < start) {
    throw new Error(`KaTeX did not return MathML for ${latex}`);
  }
  return html.slice(start, end + '</math>'.length);
}

export const EQUATION_REFERENCE_MATHML = Object.fromEntries(
  FORMULA_REFERENCE_SAMPLES.map((sample) => [sample.id, mathmlForLatex(sample.latex, true)]),
);

export const INLINE_X_SQUARED_MATHML = mathmlForLatex('x^2', false);

/** Deliberately malformed MathML for fallback tests. */
export const BROKEN_MATHML = '<notmath xmlns="http://www.w3.org/1998/Math/MathML"/>';