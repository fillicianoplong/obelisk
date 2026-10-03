import './global-block-toolbar.css';

/** Host row for the active block’s docked {@link BubbleToolbar}. */
export function GlobalBlockToolbar() {
  return (
    <div
      className="block-toolbar"
      role="toolbar"
      aria-label="Block tools"
      data-global-toolbar-row
    />
  );
}