/** Keyboard-only steps for UC-02 and UC-05 (AC-16, NFR-15). */

export interface UseCaseKeyboardStep {
  useCase: 'UC-02' | 'UC-05';
  step: string;
  keys: readonly string[];
}

export const USE_CASE_KEYBOARD_STEPS: readonly UseCaseKeyboardStep[] = [
  {
    useCase: 'UC-02',
    step: 'Choose File > New',
    keys: ['Ctrl+N', 'Alt+F, N'],
  },
  {
    useCase: 'UC-02',
    step: 'Type in the document',
    keys: ['F6 to the page region'],
  },
  {
    useCase: 'UC-02',
    step: 'Save the document',
    keys: ['Ctrl+S'],
  },
  {
    useCase: 'UC-05',
    step: 'Print the document',
    keys: ['Ctrl+P'],
  },
  {
    useCase: 'UC-05',
    step: 'Export to Word',
    keys: ['Ctrl+Shift+E', 'Alt+F, E'],
  },
  {
    useCase: 'UC-05',
    step: 'Export to Markdown',
    keys: ['Ctrl+Shift+E', 'Alt+F, E'],
  },
];

export function stepsForUseCase(useCase: UseCaseKeyboardStep['useCase']): readonly UseCaseKeyboardStep[] {
  return USE_CASE_KEYBOARD_STEPS.filter((entry) => entry.useCase === useCase);
}