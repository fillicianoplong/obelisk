import { renderFormulaLatex } from '../../../shared/formula/render.js';

export const EQUATION_PLACEHOLDER = 'Equation';

export function paintFormulaPreview(preview: HTMLElement, latex: string, displayMode = true): void {
  preview.replaceChildren();
  preview.classList.remove('equation-error');
  if (latex.trim().length === 0) {
    preview.classList.add('equation-placeholder');
    const label = preview.ownerDocument.createElement('span');
    label.className = 'equation-placeholder-text';
    label.textContent = EQUATION_PLACEHOLDER;
    preview.append(label);
    return;
  }
  preview.classList.remove('equation-placeholder');
  const result = renderFormulaLatex(latex, displayMode);
  if (result.ok) {
    preview.insertAdjacentHTML('afterbegin', result.html);
    return;
  }
  preview.classList.add('equation-error');
  const message = preview.ownerDocument.createElement('span');
  message.className = 'equation-error-text';
  message.textContent = result.error ?? 'The equation could not be rendered.';
  preview.append(message);
}
