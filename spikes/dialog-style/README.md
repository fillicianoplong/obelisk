# Dialog style exploration (spike)

Static HTML mockups for three alternative visual directions for the **Font** and **Page setup** dialogs. App source under `src/` is unchanged.

## Directions

| Folder | Name |
|--------|------|
| `accent-rail/` | **Accent Rail** |
| `soft-panels/` | **Soft Panels** |
| `gutter-ledger/` | **Gutter Ledger** |

## Render PNGs

```bash
node spikes/dialog-style/write-mockups.mjs --png
```

Mockups mirror the Font dialog control set on commit `b4a9e71` (`font-dialog-context-menu`): family, style, size lists, font color, underline style, highlight, effects checkboxes, preview, Set As Default, Cancel, and OK.

Produces `1280×800` PNGs under each direction’s `png/` folder (light and dark, Font and Page setup).

## References

- Design tokens: `src/renderer/styles/tokens.css` (Slate)
- Current dialogs: `origin/font-dialog-context-menu` (Font), `main` (Page setup)