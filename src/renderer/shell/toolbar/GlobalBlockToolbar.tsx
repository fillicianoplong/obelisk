import { runActiveEditorMenuCommand } from '../run-editor-menu.js';
import './global-block-toolbar.css';

interface ToolSpec {
  id: string;
  label: string;
  title: string;
}

const TEXT_TOOLS: readonly ToolSpec[] = [
  { id: 'format-font-dialog', label: 'Font', title: 'Font' },
  { id: 'format-bold', label: 'B', title: 'Bold' },
  { id: 'format-italic', label: 'I', title: 'Italic' },
  { id: 'format-underline', label: 'U', title: 'Underline' },
  { id: 'format-text-color', label: 'A', title: 'Text color' },
  { id: 'format-highlight', label: '◧', title: 'Highlight' },
  { id: 'format-align-left', label: '⎸', title: 'Align left' },
  { id: 'format-align-center', label: '⎹', title: 'Align center' },
  { id: 'format-align-right', label: '⎺', title: 'Align right' },
  { id: 'format-align-justify', label: '≡', title: 'Justify' },
  { id: 'format-bulleted-list', label: '•', title: 'Bulleted list' },
  { id: 'format-numbered-list', label: '1.', title: 'Numbered list' },
  { id: 'insert-checklist', label: '☑', title: 'Checklist' },
];

function runTool(command: string): void {
  runActiveEditorMenuCommand(command);
}

export function GlobalBlockToolbar() {
  return (
    <div className="block-toolbar" role="toolbar" aria-label="Document formatting">
      <div className="block-toolbar-side block-toolbar-side--left" data-global-toolbar-left>
        {TEXT_TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            className="block-toolbar-btn"
            title={tool.title}
            aria-label={tool.title}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => runTool(tool.id)}
          >
            {tool.label}
          </button>
        ))}
      </div>
      <div className="block-toolbar-side block-toolbar-side--right" data-global-toolbar-right />
    </div>
  );
}