# Performance pass (OBL-74)

Targets are defined in `src/shared/performance/budgets.ts` (NFR-01 through NFR-04).

Headless checks live in `tests/unit/performance/obel-74-performance-pass.test.mjs`. Integration timing covers launch (`tests/integration/shell/window-shell.test.mjs`), typing in long documents (`tests/integration/shell/pages-view.test.mjs`), and spike S-09 fifty-page Word export on the reference machine.

When a timed step misses its budget, `recordPerformanceDefect` logs the gap and trace.