import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatCoverageReport,
  formatNfr23GateReport,
  nfr23CoverageGate,
  parseLcov,
} from './coverage-report.mjs';
import { ensureElectronBinary } from './electron-binary.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const coverageDir = path.join(root, 'coverage');
const lcovPath = path.join(coverageDir, 'lcov.info');

// Node integration tests. Electron launch files stay in electronTestFiles.
const nodeIntegrationFiles = [
  path.join('tests', 'integration', 'file', 'kill-during-save.test.mjs'),
  path.join('tests', 'integration', 'file', 'activation.test.mjs'),
  path.join('tests', 'integration', 'file', 'open.test.mjs'),
  path.join('tests', 'integration', 'file', 'save.test.mjs'),
  path.join('tests', 'integration', 'file', 'paragraph-spacing.test.mjs'),
  path.join('tests', 'integration', 'export', 'run.test.mjs'),
  path.join('tests', 'integration', 'export', 'word.test.mjs'),
  path.join('tests', 'integration', 'hostile.test.mjs'),
  path.join('tests', 'integration', 'print', 'pdf-pagetext.test.mjs'),
  path.join('tests', 'integration', 'print', 'pdf-mixed-blocks.test.mjs'),
  path.join('tests', 'integration', 'print', 'pdf-all-blocks.test.mjs'),
];

const electronTestFiles = [
  path.join('tests', 'integration', 'codec', 'archive-utility.test.mjs'),
  path.join('tests', 'integration', 'file', 'explorer-open.test.mjs'),
  path.join('tests', 'integration', 'smoke', 'opens-window.test.mjs'),
  path.join('tests', 'integration', 'security', 'window-baseline.test.mjs'),
  path.join('tests', 'integration', 'security', 'csp-surfaces.test.mjs'),
  path.join('tests', 'integration', 'security', 'print-window.test.mjs'),
  path.join('tests', 'integration', 'shell', 'window-shell.test.mjs'),
  path.join('tests', 'integration', 'shell', 'theme-window.test.mjs'),
  path.join('tests', 'integration', 'shell', 'page-focus.test.mjs'),
  path.join('tests', 'integration', 'shell', 'page-sheet.test.mjs'),
  path.join('tests', 'integration', 'shell', 'pages-view.test.mjs'),
  path.join('tests', 'integration', 'shell', 'page-setup.test.mjs'),
  path.join('tests', 'integration', 'shell', 'pageless-width.test.mjs'),
  path.join('tests', 'integration', 'shell', 'view-mode.test.mjs'),
  path.join('tests', 'integration', 'shell', 'header-footer.test.mjs'),
  path.join('tests', 'integration', 'shell', 'header-footer-focus.test.mjs'),
  path.join('tests', 'integration', 'shell', 'mla-template.test.mjs'),
  path.join('tests', 'integration', 'shell', 'page-band-regressions.test.mjs'),
  path.join('tests', 'integration', 'shell', 'zoom.test.mjs'),
  path.join('tests', 'integration', 'shell', 'region-cycle.test.mjs'),
  path.join('tests', 'integration', 'shell', 'tab-strip.test.mjs'),
  path.join('tests', 'integration', 'shell', 'tab-drag.test.mjs'),
  path.join('tests', 'integration', 'shell', 'start-page.test.mjs'),
  path.join('tests', 'integration', 'shell', 'tab-edge.test.mjs'),
  path.join('tests', 'integration', 'shell', 'dark-tab-flat.test.mjs'),
  path.join('tests', 'integration', 'shell', 'shell-frame.test.mjs'),
  path.join('tests', 'integration', 'shell', 'shortcuts-dialog-layout.test.mjs'),
  path.join('tests', 'integration', 'shell', 'menu-keys.test.mjs'),
  path.join('tests', 'integration', 'shell', 'menu-items.test.mjs'),
  path.join('tests', 'integration', 'shell', 'font-dialog.test.mjs'),
  path.join('tests', 'integration', 'shell', 'modal-dismiss.test.mjs'),
  path.join('tests', 'integration', 'shell', 'dialog-drag.test.mjs'),
  path.join('tests', 'integration', 'shell', 'context-menu.test.mjs'),
  path.join('tests', 'integration', 'editor', 'block-menus.test.mjs'),
  path.join('tests', 'integration', 'editor', 'drawing-toolbar-layout.test.mjs'),
  path.join('tests', 'integration', 'editor', 'block-handle-keyboard.test.mjs'),
  path.join('tests', 'integration', 'editor', 'block-clipboard.test.mjs'),
  path.join('tests', 'integration', 'editor', 'empty-block-hint.test.mjs'),
  path.join('tests', 'integration', 'editor', 'word-count-table.test.mjs'),
  path.join('tests', 'integration', 'editor', 'table-bubble.test.mjs'),
  path.join('tests', 'integration', 'editor', 'table-selection-menus.test.mjs'),
  path.join('tests', 'integration', 'editor', 'jira-owner-verify.test.mjs'),
  path.join('tests', 'integration', 'editor', 'jira-retest-columns-345.test.mjs'),
  path.join('tests', 'integration', 'editor', 'owner-hand-ui.test.mjs'),
  path.join('tests', 'integration', 'editor', 'toolbars-v2.test.mjs'),
  path.join('tests', 'integration', 'editor', 'toolbars-v3.test.mjs'),
  path.join('tests', 'integration', 'editor', 'link-bubble.test.mjs'),
  path.join('tests', 'integration', 'editor', 'link-selection.test.mjs'),
  path.join('tests', 'integration', 'editor', 'block-gap-caret.test.mjs'),
  path.join('tests', 'integration', 'editor', 'manual-block-regressions.test.mjs'),
  path.join('tests', 'integration', 'editor', 'owner-block-editor-bugs.test.mjs'),
  path.join('tests', 'integration', 'editor', 'double-click-word.test.mjs'),
  path.join('tests', 'integration', 'shell', 'find-escape.test.mjs'),
  path.join('tests', 'integration', 'editor', 'tab-editor.test.mjs'),
  path.join('tests', 'integration', 'editor', 'page-click.test.mjs'),
  path.join('tests', 'integration', 'editor', 'outside-page-context-menu.test.mjs'),
  path.join('tests', 'integration', 'editor', 'editor-chrome-toolbar.test.mjs'),
  path.join('tests', 'integration', 'editor', 'canvas-toolbar-mode.test.mjs'),
  path.join('tests', 'integration', 'editor', 'canvas-scene.test.mjs'),
  path.join('tests', 'integration', 'editor', 'canvas-real-insert.test.mjs'),
  path.join('tests', 'integration', 'editor', 'image-bytes-visible.test.mjs'),
  path.join('tests', 'integration', 'editor', 'word-paste-page-break.test.mjs'),
  path.join('tests', 'integration', 'editor', 'text-blocks.test.mjs'),
  path.join('tests', 'integration', 'editor', 'image-insert.test.mjs'),
  path.join('tests', 'integration', 'editor', 'image-tools.test.mjs'),
  path.join('tests', 'integration', 'editor', 'image-drawing.test.mjs'),
  path.join('tests', 'integration', 'editor', 'format-colors.test.mjs'),
  path.join('tests', 'integration', 'editor', 'paragraph-indent.test.mjs'),
  path.join('tests', 'integration', 'editor', 'tab-indent-delta.test.mjs'),
  path.join('tests', 'integration', 'editor', 'default-space-after.test.mjs'),
  path.join('tests', 'integration', 'editor', 'paragraph-format-cdp.test.mjs'),
  path.join('tests', 'integration', 'editor', 'spellcheck.test.mjs'),
  path.join('tests', 'integration', 'editor', 'find-replace.test.mjs'),
  path.join('tests', 'integration', 'editor', 'text-as-markup.test.mjs'),
  path.join('tests', 'integration', 'editor', 'equation-blocks.test.mjs'),
  path.join('tests', 'integration', 'editor', 'formula-hostile.test.mjs'),
  path.join('tests', 'integration', 'editor', 'diagram-blocks.test.mjs'),
  path.join('tests', 'integration', 'editor', 'diagram-shape-edit.test.mjs'),
  path.join('tests', 'integration', 'editor', 'columns-page-break.test.mjs'),
  path.join('tests', 'integration', 'editor', 'columns-guides-single-page.test.mjs'),
  path.join('tests', 'integration', 'editor', 'columns-typing.test.mjs'),
  path.join('tests', 'integration', 'editor', 'numbered-list-click-caret.test.mjs'),
  path.join('tests', 'integration', 'editor', 'list-hanging-indent-electron.test.mjs'),
  path.join('tests', 'integration', 'editor', 'page-bottom-enter-pagination.test.mjs'),
  path.join('tests', 'integration', 'editor', 'caret-typing.test.mjs'),
  path.join('tests', 'integration', 'editor', 'body-caret-visible.test.mjs'),
  path.join('tests', 'integration', 'editor', 'separate-block-types.test.mjs'),
  path.join('tests', 'integration', 'packaging', 'writes-app-data.test.mjs'),
];

function exitCode(result) {
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

function run(args) {
  return spawnSync(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
  });
}

function collectTestFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTestFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.mjs')) {
      files.push(path.relative(root, full));
    }
  }
  return files.sort();
}

function expandTestArgs(args) {
  const files = [];
  for (const arg of args) {
    const resolved = path.resolve(root, arg);
    let stats;
    try {
      stats = statSync(resolved);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        files.push(path.relative(root, resolved));
        continue;
      }
      throw error;
    }
    if (stats.isDirectory()) {
      files.push(...collectTestFiles(resolved));
      continue;
    }
    files.push(path.relative(root, resolved));
  }
  return [...new Set(files)].sort();
}

function readLcov(file) {
  try {
    const text = readFileSync(file, 'utf8');
    return text.endsWith('\n') ? text : `${text}\n`;
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return '';
    }
    throw error;
  }
}

const licenseCheck = run([path.join('scripts', 'check-licenses.mjs')]);
const licenseCode = exitCode(licenseCheck);
if (licenseCode !== 0) {
  process.exit(licenseCode);
}

const build = run([path.join('scripts', 'build.mjs')]);
const buildCode = exitCode(build);
if (buildCode !== 0) {
  process.exit(buildCode);
}

let electronBinaryPath;
try {
  electronBinaryPath = ensureElectronBinary(root);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
console.log(`Electron binary: ${electronBinaryPath}`);

mkdirSync(coverageDir, { recursive: true });

// NFR-23 buckets fail the run when under 80%; see nfr23CoverageGate below.
// Do not pass --test-coverage-lines; that flag fails the process globally.
const coverageArgs = [
  '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
  '--enable-source-maps',
  '--test',
  '--experimental-test-coverage',
  '--test-reporter=lcov',
  '--test-reporter=spec',
  '--test-coverage-exclude=**/node_modules/**',
  '--test-coverage-exclude=**/tests/**',
  '--test-coverage-exclude=**/*test.mjs',
  '--test-coverage-exclude=**/scripts/**',
  '--test-coverage-exclude=**/coverage/**',
  '--test-coverage-exclude=**/docs/**',
  '--test-coverage-exclude=**/dist/renderer/**',
  // Node's coverage tree can store a leaf named "file" under its temp output.
  // Do not exclude src/main/file; that is the atomic save module (NFR-23).
  '--test-coverage-exclude=**/.tmp-coverage-file/**',
  '--test-coverage-exclude=**/eslint.config.mjs',
  '--test-coverage-exclude=**/vite.config.mts',
  '--test-coverage-exclude=**/vite.preload.config.mts',
];

function runTests(lcovFile, args) {
  return run([
    ...coverageArgs,
    `--test-reporter-destination=${lcovFile}`,
    '--test-reporter-destination=stdout',
    ...args,
  ]);
}

const extra = expandTestArgs(process.argv.slice(2));
let testCode;
let lcovText;

if (extra.length > 0) {
  const extraLcov = path.join(coverageDir, 'lcov.extra.info');
  const testFiles = expandTestArgs(extra);
  if (testFiles.length === 0) {
    console.error('No test files matched the given paths.');
    process.exit(1);
  }
  testCode = exitCode(runTests(extraLcov, ['--test-concurrency=1', ...testFiles]));
  lcovText = readLcov(extraLcov);
} else {
  const electronLcov = path.join(coverageDir, 'lcov.electron.info');
  const unitLcov = path.join(coverageDir, 'lcov.unit.info');
  const unitFiles = collectTestFiles(path.join(root, 'tests', 'unit'));
  if (unitFiles.length === 0) {
    console.error('No unit tests were found.');
    process.exit(1);
  }
  // One Electron launch file at a time. A parallel pair used to extract and
  // spawn the same binary together.
  console.log('\n--- Electron integration tests ---\n');
  const electronCode = exitCode(
    runTests(electronLcov, ['--test-concurrency=1', ...electronTestFiles]),
  );
  console.log('\n--- Unit and Node integration tests ---\n');
  const unitCode = exitCode(
    runTests(unitLcov, ['--test-concurrency=1', ...unitFiles, ...nodeIntegrationFiles]),
  );
  testCode = electronCode !== 0 ? electronCode : unitCode;
  lcovText = `${readLcov(electronLcov)}${readLcov(unitLcov)}`;
}

writeFileSync(lcovPath, lcovText);

let report = '';
try {
  report = formatCoverageReport(parseLcov(lcovText), {
    root,
    includePrefix: 'src/',
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(testCode === 0 ? 1 : testCode);
}

process.stdout.write(`\n${report}`);
const gate = nfr23CoverageGate(parseLcov(lcovText), { root });
const gateReport = formatNfr23GateReport(gate.buckets);
process.stdout.write(`\n${gateReport}`);
if (testCode !== 0) {
  process.exit(testCode);
}
if (!report.includes('module') || report.includes('No modules were measured.')) {
  console.error('The coverage report did not list any modules.');
  process.exit(1);
}
if (!gate.ok) {
  for (const bucket of gate.failures) {
    console.error(
      `NFR-23 coverage gate failed for ${bucket.label}: ${bucket.linesHit}/${bucket.linesFound} lines covered.`,
    );
  }
  process.exit(1);
}
