import type { EditorState } from 'prosemirror-state';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { editorUpdatesAreSynchronous } from '../editor/flush.js';
import { setSpellcheckEnabled } from '../editor/spellcheck-mode.js';
import type { BandEdit } from '../editor/header/PageBands.js';
import { pageSetupFromUnknown, type PageSetupValue } from './page-setup/model.js';
import { holdAnchorForZoom, holdCaretAnchor } from '../editor/layout/paginate-plugin.js';
import { editorText } from '../editor/state.js';
import { rememberCorrect } from '../editor/spell/client.js';
import { spellingSuggestionAt, spellingWordToAdd, startSpellContextListener } from './spellcheck/context.js';
import type {
  ExportFormat,
  FileOpenResult,
  FileSaveAsResult,
  FileSaveResult,
  FileStat,
} from '../../shared/ipc/types.js';
import { FocusCycle } from './focus/FocusCycle.js';
import { STATUS_BAR_LABEL } from './focus/regions.js';
import { ContextMenu } from './contextmenu/ContextMenu.js';
import { MenuBar } from './menus/MenuBar.js';
import { PageArea } from './PageArea.js';
import { emptyTabViewScroll, type TabViewScroll } from './tabs/view-scroll.js';
import { runActiveEditorMenuCommand } from './run-editor-menu.js';
import { noteLiveSelection } from './menus/live-editor.js';
import { commitPageKeyboardFocus, suppressPageFocusRing } from './page-focus.js';
import { LinkDialog } from './link/LinkDialog.js';
import { ImageAltDialog, type ImageAltDraft } from './image-alt/ImageAltDialog.js';
import { DateTimeDialog } from './date-time/DateTimeDialog.js';
import { PageSetupDialog } from './page-setup/PageSetupDialog.js';
import { ParagraphDialog, paragraphDialogApplyOptions } from './paragraph/ParagraphDialog.js';
import { paragraphDialogInitial, paragraphDialogValueToFormat } from './paragraph/model.js';
import { ExportDialog } from './export/ExportDialog.js';
import { prepareExportAssets } from './export/assets.js';
import { buildPrintHtmlDocument } from '../../shared/print/html-document.js';
import { ShortcutsDialog } from './shortcuts/ShortcutsDialog.js';
import { exportFormatFromCommand } from './export/model.js';
import { EDITOR_SHELL_COMMAND, type EditorShellCommandDetail } from '../editor/editor-command-event.js';
import type { LinkDraft } from '../editor/link/commands.js';
import type { DateTimeDraft } from '../editor/date-time/commands.js';
import type { DateChipFormat } from '../../shared/date-time/format.js';
import { editShellShortcut, formatFontShellShortcut, linkShellShortcut, shellShortcut } from './shortcuts.js';
import { FontDialog } from './font/FontDialog.js';
import type { FontDialogSession, FontDialogValue } from '../editor/font-dialog.js';
import {
  applyWheelSteps,
  consumeZoomWheel,
  zoomCommandResult,
  zoomFromSaved,
  zoomShortcut,
  type ZoomCommand,
  type ZoomPreset,
} from '../../shared/zoom.js';
import { FindBar } from './find/FindBar.js';
import { StatusBar } from './statusbar/StatusBar.js';
import { ClosePrompt } from './tabs/ClosePrompt.js';
import { appliedTabClose, closeTab, firstUnsavedTabId } from './tabs/close.js';
import type { ClosePromptChoice } from './tabs/close.js';
import { PAGE_LABEL, statusViewLabel } from './statusbar/model.js';
import { useDebouncedStatusText } from './statusbar/use-debounced-text.js';
import {
  ABOUT_TAB_ID,
  SETTINGS_TAB_ID,
  createMlaTab,
  createAboutTab,
  createSettingsTab,
  isShellTab,
  createTab,
  documentPagelessWidth,
  documentView,
  rememberDocumentView,
  tabHasUnsavedChanges,
  withBand,
  withDocumentView,
  withPagelessWidth,
  withDefaultParagraphFormat,
  withPageSetup,
} from './tabs/model.js';
import type { PageTab } from './tabs/model.js';
import { applyOpenResult, applyRecoveredOpen } from './tabs/opened.js';
import { waitForFileLaunchDelivery } from './tabs/launch-handshake.js';
import { startupTabsAfterLaunch } from './tabs/launch.js';
import { SaveConflict } from './tabs/SaveConflict.js';
import {
  EXISTS_MESSAGE,
  applySavedTab,
  documentForTab,
  markSaveFailed,
  markSaveIdle,
  markSaving,
  noteEditorChange,
  saveAsRequest,
  saveRequest,
  sessionSetRequest,
  tabSaveState,
} from './tabs/save.js';
import { createSessionSync } from './tabs/session-sync.js';
import type { ConflictChoice } from './tabs/save.js';
import { TabStrip } from './tabs/TabStrip.js';
import { GlobalBlockToolbar } from './toolbar/GlobalBlockToolbar.js';
import { BandToolbar } from './toolbar/BandToolbar.js';
import type { PageFieldFormat } from '../editor/header/page-field.js';
import { ReducedMotionSync } from './theme/ReducedMotionSync.js';
import { StartPage } from './start/StartPage.js';
import './start/start.css';
import { ThemeSync } from './theme/ThemeSync.js';
import { TitleBar } from './TitleBar.js';
import { createAutosaveClock } from '../autosave/clock.js';
import { firstLineFromEditor } from '../autosave/first-line.js';
import { autosaveEligible, recoveryEligible } from '../autosave/eligibility.js';
import { pauseAutosave } from '../autosave/model.js';
import { createAutosaveScheduler } from '../autosave/scheduler.js';
import { AUTOSAVE_DELAY_MS, RECOVERY_DELAY_MS } from '../autosave/constants.js';
import { syncTabAutosave } from '../autosave/sync.js';
import { dropRecoveryCopy } from './recovery/drop.js';
import { RecoveryPrompt, type RecoveryEntryState } from './recovery/RecoveryPrompt.js';
import { imagesForTab } from '../blocks/image/assets.js';
import './shell.css';
import './find/find-bar.css';
import './recovery/recovery-dialog.css';
import './page-setup/page-setup.css';
import './paragraph/paragraph.css';
import './preferences/preferences.css';
import './export/export-dialog.css';
import './image-alt/picture-dialog.css';
import './font/font-dialog.css';
import './date-time/date-time-dialog.css';
import '../blocks/signature/signature-dialog.css';
import { SignatureDialog, type SignatureDialogMode } from '../blocks/signature/SignatureDialog.js';
import { ImageInsertDialog } from './image/ImageInsertDialog.js';
import './shortcuts/shortcuts-dialog.css';

type SaveWaitResult = 'saved' | 'cancelled' | 'failed' | 'conflict';

function editorPageCommands(): {
  linkDraft?: () => LinkDraft | null;
  linkAddress?: () => string | null;
  applyLink?: (text: string, address: string) => boolean;
  imageAltDraft?: () => ImageAltDraft | null;
  applyImageAlt?: (alt: string) => boolean;
  fontDialogDraft?: () => FontDialogSession | null;
  applyFontDialog?: (value: FontDialogValue, selectionRange: { from: number; to: number } | null) => boolean;
  dateTimeDraft?: () => DateTimeDraft | null;
  dateTimeFormatDraft?: () => DateTimeDraft | null;
  applyDateTime?: (dateTime: string, format: DateChipFormat, mode: DateTimeDraft['mode']) => boolean;
  insertSignaturePng?: (bytes: Uint8Array, replace?: boolean) => Promise<boolean>;
  insertImageFromBytes?: (bytes: Uint8Array) => Promise<boolean>;
  signatureLabelsDraft?: () => { labels: string[]; line: boolean } | null;
  applySignatureLabels?: (labels: string[], line: boolean) => boolean;
} | null {
  const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
  if (page === null) {
    return null;
  }
  const commands = (page as HTMLElement & {
    editorCommands?: {
      linkDraft?: () => LinkDraft | null;
      linkAddress?: () => string | null;
      applyLink?: (text: string, address: string) => boolean;
      imageAltDraft?: () => ImageAltDraft | null;
      applyImageAlt?: (alt: string) => boolean;
      fontDialogDraft?: () => FontDialogSession | null;
      applyFontDialog?: (value: FontDialogValue, selectionRange: { from: number; to: number } | null) => boolean;
      dateTimeDraft?: () => DateTimeDraft | null;
      dateTimeFormatDraft?: () => DateTimeDraft | null;
      applyDateTime?: (dateTime: string, format: DateChipFormat, mode: DateTimeDraft['mode']) => boolean;
      insertSignaturePng?: (bytes: Uint8Array, replace?: boolean) => Promise<boolean>;
      insertImageFromBytes?: (bytes: Uint8Array) => Promise<boolean>;
      signatureLabelsDraft?: () => { labels: string[]; line: boolean } | null;
      applySignatureLabels?: (labels: string[], line: boolean) => boolean;
    };
  }).editorCommands;
  return commands ?? null;
}

export function Shell() {
  const [tabs, setTabs] = useState<PageTab[]>([]);
  const [activeId, setActiveId] = useState('');
  const [shellReady, setShellReady] = useState(false);
  const [closePromptId, setClosePromptId] = useState<string | null>(null);
  const [openMessage, setOpenMessage] = useState<string | null>(null);
  const [recoveryEntries, setRecoveryEntries] = useState<RecoveryEntryState[] | null>(null);
  const recoveryEntriesRef = useRef(recoveryEntries);
  recoveryEntriesRef.current = recoveryEntries;
  const sessionRestoredDraftsRef = useRef(new Set<string>());
  const [conflict, setConflict] = useState<{ tabId: string; stat: FileStat } | null>(null);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [linkDialog, setLinkDialog] = useState<LinkDraft | null>(null);
  const [signatureDialog, setSignatureDialog] = useState<SignatureDialogMode | null>(null);
  const [signatureDialogTab, setSignatureDialogTab] = useState<'draw' | 'type' | 'image' | 'saved'>('draw');
  const linkDialogRef = useRef(linkDialog);
  linkDialogRef.current = linkDialog;
  const [imageInsertOpen, setImageInsertOpen] = useState(false);
  const imageInsertOpenRef = useRef(imageInsertOpen);
  imageInsertOpenRef.current = imageInsertOpen;
  const [imageAltDialog, setImageAltDialog] = useState<ImageAltDraft | null>(null);
  const imageAltDialogRef = useRef(imageAltDialog);
  imageAltDialogRef.current = imageAltDialog;
  const [dateTimeDialog, setDateTimeDialog] = useState<DateTimeDraft | null>(null);
  const dateTimeDialogRef = useRef(dateTimeDialog);
  dateTimeDialogRef.current = dateTimeDialog;
  const [pageSetupOpen, setPageSetupOpen] = useState(false);
  const [paragraphDialogOpen, setParagraphDialogOpen] = useState(false);
  const [paragraphDialogEditor, setParagraphDialogEditor] = useState<EditorState | null>(null);
  const [paragraphDialogShowScope, setParagraphDialogShowScope] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const exportDialogOpenRef = useRef(exportDialogOpen);
  exportDialogOpenRef.current = exportDialogOpen;
  const [fontDialogDraft, setFontDialogDraft] = useState<FontDialogSession | null>(null);
  const fontDialogOpenRef = useRef(fontDialogDraft);
  fontDialogOpenRef.current = fontDialogDraft;
  const [shortcutsDialogOpen, setShortcutsDialogOpen] = useState(false);
  const [bandEdit, setBandEdit] = useState<BandEdit | null>(null);
  const [bandSelection, setBandSelection] = useState<BandEdit | null>(null);
  const bandEditRef = useRef(bandEdit);
  bandEditRef.current = bandEdit;
  const bandSelectionRef = useRef(bandSelection);
  bandSelectionRef.current = bandSelection;
  const pageSetupOpenRef = useRef(pageSetupOpen);
  pageSetupOpenRef.current = pageSetupOpen;
  const paragraphDialogOpenRef = useRef(paragraphDialogOpen);
  paragraphDialogOpenRef.current = paragraphDialogOpen;
  const paragraphDialogBlockRangeRef = useRef<{ from: number; to: number } | null>(null);
  const paragraphDialogBlockIndicesRef = useRef<number[] | null>(null);
  const [spellingOn, setSpellingOn] = useState(true);
  const [showPageEdges, setShowPageEdges] = useState(true);
  const [zoom, setZoom] = useState<ZoomPreset>(() => zoomFromSaved(window.obeliskZoom));
  const [pageLabel, setPageLabel] = useState(PAGE_LABEL);
  const nextNumber = useRef(1);
  const opening = useRef(false);
  const saving = useRef(false);
  const conflictRef = useRef<{ tabId: string; stat: FileStat } | null>(null);
  const quittingRef = useRef(false);
  const allowUnloadRef = useRef(false);
  const sessionSync = useRef(createSessionSync());
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const tabViewScrollRef = useRef(new Map<string, TabViewScroll>());
  const recoveryScheduler = useRef(
    createAutosaveScheduler({
      clock: createAutosaveClock(),
      delayMs: RECOVERY_DELAY_MS,
      onFire: (tabId, revision) => {
        const tab = tabsRef.current.find((item) => item.id === tabId);
        if (!tab || tab.revision !== revision || isShellTab(tab) || !recoveryEligible(tab)) {
          return;
        }
        const after = () => {
          const latest = tabsRef.current.find((item) => item.id === tabId);
          if (latest) {
            syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, latest);
          }
        };
        void putRecoveryRef.current(tabId, revision).finally(after);
      },
    }),
  );
  const autosaveScheduler = useRef(
    createAutosaveScheduler({
      clock: createAutosaveClock(),
      delayMs: AUTOSAVE_DELAY_MS,
      onFire: (tabId, revision) => {
        const tab = tabsRef.current.find((item) => item.id === tabId);
        if (!tab || tab.revision !== revision || isShellTab(tab) || !autosaveEligible(tab)) {
          return;
        }
        const after = () => {
          const latest = tabsRef.current.find((item) => item.id === tabId);
          if (latest) {
            syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, latest);
          }
        };
        void saveTabNowRef.current(tabId, 'save').finally(after);
      },
    }),
  );
  const saveTabNowRef = useRef<
    (tabId: string, kind: 'save' | 'save-as', overwriteStat?: FileStat | null) => Promise<SaveWaitResult>
  >(async () => 'failed');
  const putRecoveryRef = useRef<(tabId: string, revision: number) => Promise<void>>(async () => {});

  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0];
  const documentPageCount = useMemo(() => {
    if (activeTab === undefined || isShellTab(activeTab)) {
      return undefined;
    }
    const { document } = documentForTab(activeTab);
    return buildPrintHtmlDocument(document, {
      mathml: [],
      formulaPngs: [],
      firstFramePngs: [],
      images: [],
    }).pageCount;
  }, [activeTab]);
  const statusDocumentText = useDebouncedStatusText(
    activeTab?.id ?? '',
    activeTab !== undefined && !isShellTab(activeTab) ? activeTab.editor : null,
    editorText,
  );
  const closePromptTab = closePromptId === null ? undefined : tabs.find((tab) => tab.id === closePromptId);

  const addTab = useCallback(() => {
    const number = nextNumber.current;
    nextNumber.current += 1;
    const tab = createTab(number);
    tabViewScrollRef.current.set(tab.id, emptyTabViewScroll());
    const current = tabsRef.current;
    tabsRef.current = [...current, tab];
    activeIdRef.current = tab.id;
    setTabs([...current, tab]);
    setActiveId(tab.id);
  }, []);

  const reorderTabsById = useCallback((orderedIds: readonly string[]) => {
    setTabs((current) => {
      const byId = new Map(current.map((tab) => [tab.id, tab]));
      const next = orderedIds.flatMap((id) => {
        const tab = byId.get(id);
        return tab === undefined ? [] : [tab];
      });
      if (next.length !== current.length) {
        return current;
      }
      tabsRef.current = next;
      return next;
    });
  }, []);

  const applyOpen = useCallback((result: FileOpenResult) => {
    const applied = applyOpenResult(tabsRef.current, activeIdRef.current, result);
    tabsRef.current = applied.tabs;
    activeIdRef.current = applied.activeId;
    setTabs(applied.tabs);
    setActiveId(applied.activeId);
    setOpenMessage(applied.message);
  }, []);

  const openRecent = useCallback((id: string) => {
    void (async () => {
      let result: FileOpenResult | { status: 'notFound' };
      try {
        result = await window.obelisk['recents:open']({ id });
      } catch {
        setOpenMessage('This file could not be opened.');
        return;
      }
      if (result.status === 'notFound') {
        setOpenMessage('That recent file is no longer available.');
        return;
      }
      applyOpen(result);
    })();
  }, [applyOpen]);

  const addMlaTab = useCallback(() => {
    const number = nextNumber.current;
    nextNumber.current += 1;
    const tab = createMlaTab(number);
    setTabs((current) => [...current, tab]);
    setActiveId(tab.id);
  }, []);

  const selectTab = useCallback((tabId: string) => {
    setBandEdit(null);
    setBandSelection(null);
    setActiveId(tabId);
  }, []);

  const handleTabViewScroll = useCallback((tabId: string, scroll: TabViewScroll) => {
    tabViewScrollRef.current.set(tabId, scroll);
  }, []);

  const putTab = useCallback((next: PageTab) => {
    const current = tabsRef.current.map((tab) => (tab.id === next.id ? next : tab));
    tabsRef.current = current;
    setTabs(current);
  }, []);

  const putRecovery = useCallback(
    async (tabId: string, revision: number) => {
      const tab = tabsRef.current.find((item) => item.id === tabId);
      if (!tab || tab.revision !== revision || !recoveryEligible(tab)) {
        return;
      }
      const built = documentForTab(tab);
      try {
        const result = await window.obelisk['recovery:put']({
          recoveryId: tab.recoveryId ?? null,
          document: built.document,
          firstLine: firstLineFromEditor(tab.editor),
          images: imagesForTab(tab.id),
        });
        if (result.status !== 'ok') {
          return;
        }
        const latest = tabsRef.current.find((item) => item.id === tabId);
        if (!latest || latest.revision !== revision) {
          return;
        }
        putTab({ ...latest, recoveryId: result.recoveryId });
      } catch {
        // The next edit schedules another recovery copy.
      }
    },
    [putTab],
  );
  putRecoveryRef.current = putRecovery;

  const saveTabNow = useCallback(
    async (tabId: string, kind: 'save' | 'save-as', overwriteStat: FileStat | null = null): Promise<SaveWaitResult> => {
      if (saving.current || conflictRef.current !== null) {
        return 'failed';
      }
      const tab = tabsRef.current.find((item) => item.id === tabId);
      if (!tab || isShellTab(tab)) {
        return 'failed';
      }
      saving.current = true;
      suppressPageFocusRing();
      const savingTab = markSaving(tab);
      const built = documentForTab(savingTab);
      putTab(savingTab);
      try {
        let result: FileSaveResult | FileSaveAsResult;
        if (kind === 'save' && savingTab.handle) {
          const request = saveRequest(
            savingTab,
            built.document,
            overwriteStat ?? savingTab.stat,
            overwriteStat !== null,
          );
          if (!request) {
            putTab(markSaveFailed(tabsRef.current.find((item) => item.id === savingTab.id) ?? savingTab));
            setOpenMessage('The save failed, so it was not saved.');
            return 'failed';
          }
          result = await window.obelisk['file:save'](request);
        } else {
          result = await window.obelisk['file:saveAs'](saveAsRequest(savingTab, built.document));
        }
        const current = tabsRef.current.find((item) => item.id === savingTab.id) ?? savingTab;
        if (result.status === 'ok') {
          const next = applySavedTab(current, {
            revision: result.revision,
            stat: result.stat,
            document: built.document,
            blockIds: built.blockIds,
            handle: 'handle' in result ? result.handle : current.handle,
            name: 'name' in result ? result.name : undefined,
          });
          const cleared = { ...next, recoveryId: undefined };
          putTab(cleared);
          if (current.recoveryId) {
            await dropRecoveryCopy(current.recoveryId);
          }
          syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, cleared);
          if (cleared.handle !== savingTab.handle) {
            const session = sessionSetRequest(tabsRef.current, activeIdRef.current);
            try {
              const response = await window.obelisk['session:set'](session);
              if (response.status !== 'ok') {
                setOpenMessage(response.status === 'error' ? response.message : 'The tab could not be updated.');
              }
            } catch {
              setOpenMessage('The tab could not be updated.');
            }
          }
          return 'saved';
        }
        if (result.status === 'cancelled') {
          const idle = markSaveIdle(current);
          putTab(idle);
          syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, idle);
          return 'cancelled';
        }
        if (result.status === 'conflict') {
          putTab(markSaveIdle(current));
          const prompt = { tabId: current.id, stat: result.stat };
          conflictRef.current = prompt;
          setConflict(prompt);
          autosaveScheduler.current.cancel(current.id);
          return 'conflict';
        }
        const failed = markSaveFailed(current);
        putTab(failed);
        syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, failed);
        setOpenMessage(result.status === 'exists' ? EXISTS_MESSAGE : result.message);
        return 'failed';
      } catch {
        const current = tabsRef.current.find((item) => item.id === savingTab.id);
        if (current) {
          const failed = markSaveFailed(current);
          putTab(failed);
          syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, failed);
        }
        setOpenMessage('The save failed, so it was not saved.');
        return 'failed';
      } finally {
        saving.current = false;
        suppressPageFocusRing();
      }
    },
    [putTab],
  );
  saveTabNowRef.current = saveTabNow;

  const runSave = useCallback(
    (kind: 'save' | 'save-as', overwriteStat: FileStat | null = null, tabId?: string) => {
      const id = tabId ?? activeIdRef.current;
      void saveTabNow(id, kind, overwriteStat);
    },
    [saveTabNow],
  );

  const finishQuit = useCallback(() => {
    void (async () => {
      await sessionSync.current.push(sessionSetRequest(tabsRef.current, activeIdRef.current), true);
      quittingRef.current = false;
      allowUnloadRef.current = true;
      window.close();
    })();
  }, []);

  const continueQuitIfNeeded = useCallback(() => {
    if (!quittingRef.current) {
      return;
    }
    const targets = tabsRef.current.map((tab) => ({ id: tab.id, unsaved: tabHasUnsavedChanges(tab) }));
    const next = firstUnsavedTabId(targets, activeIdRef.current);
    if (next !== null) {
      setClosePromptId(next);
      return;
    }
    finishQuit();
  }, [finishQuit]);

  const applyCloseTab = useCallback(
    async (tabId: string) => {
      const existing = tabsRef.current;
      if (!existing.some((tab) => tab.id === tabId)) {
        return;
      }
      const currentActive = activeIdRef.current;
      const targets = existing.map((tab) => ({ id: tab.id, unsaved: tabHasUnsavedChanges(tab) }));
      const outcome = appliedTabClose(targets, tabId, currentActive, { force: true });
      if ('action' in outcome) {
        return;
      }
      const closing = existing.find((tab) => tab.id === tabId);
      const remaining = existing.filter((tab) => tab.id !== tabId);
      autosaveScheduler.current.cancel(tabId);
      if (closing?.recoveryId) {
        await dropRecoveryCopy(closing.recoveryId);
      }
      if (closing?.handle) {
        const handles = remaining.flatMap((tab) => (tab.handle ? [tab.handle] : []));
        const nextActiveId = remaining.length === 0 ? null : outcome.activeId;
        const active = nextActiveId === null ? undefined : remaining.find((tab) => tab.id === nextActiveId);
        let released = false;
        try {
          const response = await window.obelisk['session:set']({
            handles,
            activeHandle: active?.handle ?? null,
          });
          released = response.status === 'ok';
          if (!released) {
            setOpenMessage(response.status === 'error' ? response.message : 'The tab could not be closed.');
          }
        } catch {
          setOpenMessage('The tab could not be closed.');
        }
        if (!released || !tabsRef.current.some((tab) => tab.id === tabId)) {
          quittingRef.current = false;
          return;
        }
      }
      if (remaining.length === 0) {
        if (quittingRef.current) {
          finishQuit();
          return;
        }
        sessionSync.current.cancel();
        await sessionSync.current.push({ handles: [], activeHandle: null }, true);
        nextNumber.current = 1;
        tabsRef.current = [];
        activeIdRef.current = '';
        setTabs([]);
        setActiveId('');
        continueQuitIfNeeded();
        return;
      }
      tabsRef.current = remaining;
      activeIdRef.current = outcome.activeId;
      setTabs([...remaining]);
      setActiveId(outcome.activeId);
      continueQuitIfNeeded();
    },
    [continueQuitIfNeeded, finishQuit],
  );

  const closeTabById = useCallback((tabId: string) => {
    const existing = tabsRef.current;
    if (!existing.some((tab) => tab.id === tabId)) {
      return;
    }
    const currentActive = activeIdRef.current;
    const targets = existing.map((tab) => ({ id: tab.id, unsaved: tabHasUnsavedChanges(tab) }));
    const result = closeTab(targets, tabId, currentActive);
    if (result.action === 'missing') {
      return;
    }
    if (result.action === 'prompt') {
      quittingRef.current = false;
      setClosePromptId(result.prompt.tabId);
      return;
    }
    void applyCloseTab(tabId);
  }, [applyCloseTab]);

  const chooseClosePrompt = useCallback(
    (choice: ClosePromptChoice) => {
      const tabId = closePromptId;
      if (tabId === null) {
        return;
      }
      if (choice === 'cancel') {
        setClosePromptId(null);
        quittingRef.current = false;
        return;
      }
      void (async () => {
        if (choice === 'save') {
          const outcome = await saveTabNow(tabId, 'save');
          if (outcome !== 'saved') {
            if (outcome === 'conflict') {
              setClosePromptId(null);
              quittingRef.current = false;
            }
            return;
          }
        } else {
          const tab = tabsRef.current.find((item) => item.id === tabId);
          if (tab?.recoveryId) {
            await dropRecoveryCopy(tab.recoveryId);
          }
        }
        setClosePromptId(null);
        await applyCloseTab(tabId);
      })();
    },
    [applyCloseTab, closePromptId, saveTabNow],
  );

  const requestExit = useCallback(() => {
    const targets = tabsRef.current.map((tab) => ({ id: tab.id, unsaved: tabHasUnsavedChanges(tab) }));
    const next = firstUnsavedTabId(targets, activeIdRef.current);
    if (next !== null) {
      quittingRef.current = true;
      setClosePromptId(next);
      return;
    }
    finishQuit();
  }, [finishQuit]);

  useLayoutEffect(() => {
    const launchResults: FileOpenResult[] = [];
    let launchFinished = false;
    let cancelled = false;

    const subscriptionId = window.obelisk['file:activated'].subscribe((result) => {
      if (!launchFinished) {
        launchResults.push(result);
        return;
      }
      applyOpen(result);
    });

  void (async () => {
    try {
      await waitForFileLaunchDelivery();
    } catch {
      // When launch paths fail, the shell still opens with whatever activated earlier.
    }
    if (cancelled) {
      return;
    }
    const startupMeta = startupTabsAfterLaunch(launchResults);
    let tabs = startupMeta.tabs;
    let activeId = startupMeta.activeId;
    let message = startupMeta.message;
  try {
      const plan = await window.obelisk['session:launchPlan']();
      const stashSessionScroll = (tabList: readonly PageTab[]) => {
        if (plan.status !== 'ok') {
          return;
        }
        for (const tab of tabList) {
          if (tab.handle !== undefined && plan.viewScrollByHandle[tab.handle] !== undefined) {
            tabViewScrollRef.current.set(tab.id, plan.viewScrollByHandle[tab.handle]);
          } else if (tab.recoveryId !== undefined && plan.viewScrollByRecoveryId[tab.recoveryId] !== undefined) {
            tabViewScrollRef.current.set(tab.id, plan.viewScrollByRecoveryId[tab.recoveryId]);
          }
        }
      };
      if (plan.status === 'ok' && plan.drafts.length > 0) {
        const restored = new Set<string>();
        for (const draft of plan.drafts) {
          const restoredResult = await window.obelisk['recovery:restore']({ recoveryId: draft.recoveryId });
          if (restoredResult.status === 'ok') {
            const applied = applyRecoveredOpen(tabs, activeId, restoredResult);
            tabs = applied.tabs;
            activeId = applied.activeId;
            if (applied.message !== null) {
              message = applied.message;
            }
            restored.add(draft.recoveryId);
          }
        }
        sessionRestoredDraftsRef.current = restored;
        if (plan.activeDraftId !== null) {
          const activeTab = tabs.find((tab) => tab.recoveryId === plan.activeDraftId);
          if (activeTab !== undefined) {
            activeId = activeTab.id;
          }
        }
      }
      if (plan.status === 'ok' && plan.activePath !== null && tabs.length > 0) {
        const activeName = plan.activePath.split(/[/\\]/).pop();
        if (activeName !== undefined) {
          const activeTab = tabs.find((tab) => tab.title === activeName);
          if (activeTab !== undefined) {
            activeId = activeTab.id;
          }
        }
      }
      stashSessionScroll(tabs);
    } catch {
      // Launch still continues with saved tabs only.
    }
    tabsRef.current = tabs;
    activeIdRef.current = activeId;
    nextNumber.current = startupMeta.nextUntitledNumber;
    setTabs(tabs);
    setActiveId(activeId);
    setOpenMessage(message);
    launchFinished = true;
    setShellReady(true);
    document.documentElement.dataset.shellCommands = 'ready';
  })();

    return () => {
      cancelled = true;
      window.obelisk['file:activated'].unsubscribe(subscriptionId);
      delete document.documentElement.dataset.shellCommands;
    };
  }, [applyOpen]);

  useEffect(() => {
    if (!shellReady) {
      return;
    }
    void (async () => {
      try {
        const result = await window.obelisk['recovery:list']();
        if (result.status === 'ok' && result.entries.length > 0) {
          const restored = sessionRestoredDraftsRef.current;
          const entries = result.entries.filter((entry) => !restored.has(entry.id));
          setRecoveryEntries(entries.length > 0 ? entries : null);
        }
      } catch {
        // Recovery copies stay on disk and can be offered on a later launch.
      }
    })();
  }, [shellReady]);

  const dismissRecoveryPrompt = useCallback(() => {
    setRecoveryEntries(null);
  }, []);

  const applyRestoredRecovery = useCallback((result: FileOpenResult) => {
    if (result.status !== 'ok') {
      return false;
    }
    const applied = applyRecoveredOpen(tabsRef.current, activeIdRef.current, result);
    tabsRef.current = applied.tabs;
    activeIdRef.current = applied.activeId;
    setTabs(applied.tabs);
    setActiveId(applied.activeId);
    if (applied.message) {
      setOpenMessage(applied.message);
    }
    return true;
  }, []);

  const chooseRecovery = useCallback(
    (recoveryId: string, choice: 'restore' | 'discard') => {
      void (async () => {
        if (choice === 'discard') {
          await dropRecoveryCopy(recoveryId);
          setRecoveryEntries((current) => {
            if (current === null) {
              return null;
            }
            const remaining = current.filter((entry) => entry.id !== recoveryId);
            return remaining.length === 0 ? null : remaining;
          });
          return;
        }
        let result: FileOpenResult;
        try {
          result = await window.obelisk['recovery:restore']({ recoveryId });
        } catch {
          setRecoveryEntries((current) =>
            current?.map((entry) => (entry.id === recoveryId ? { ...entry, damaged: true } : entry)) ?? null,
          );
          return;
        }
        if (result.status !== 'ok' || !applyRestoredRecovery(result)) {
          setRecoveryEntries((current) =>
            current?.map((entry) => (entry.id === recoveryId ? { ...entry, damaged: true } : entry)) ?? null,
          );
          return;
        }
        setRecoveryEntries((current) => {
          if (current === null) {
            return null;
          }
          const remaining = current.filter((entry) => entry.id !== recoveryId);
          return remaining.length === 0 ? null : remaining;
        });
      })();
    },
    [applyRestoredRecovery],
  );

  const discardAllRecovery = useCallback(() => {
    void (async () => {
      const current = recoveryEntriesRef.current;
      if (current === null) {
        return;
      }
      await Promise.all(current.map((entry) => dropRecoveryCopy(entry.id)));
      setRecoveryEntries(null);
    })();
  }, []);

  const restoreAllRecovery = useCallback(() => {
    void (async () => {
      const current = recoveryEntriesRef.current;
      if (current === null) {
        return;
      }
      const damagedIds = new Set(
        current.filter((entry) => entry.damaged === true).map((entry) => entry.id),
      );
      for (const entry of current) {
        if (entry.damaged === true) {
          continue;
        }
        let result: FileOpenResult;
        try {
          result = await window.obelisk['recovery:restore']({ recoveryId: entry.id });
        } catch {
          damagedIds.add(entry.id);
          continue;
        }
        if (!applyRestoredRecovery(result)) {
          damagedIds.add(entry.id);
        }
      }
      setRecoveryEntries(() => {
        const remaining = current
          .filter((entry) => damagedIds.has(entry.id))
          .map((entry) => ({ ...entry, damaged: true as const }));
        return remaining.length === 0 ? null : remaining;
      });
    })();
  }, [applyRestoredRecovery]);

  const openDocument = useCallback(() => {
    if (opening.current) {
      return;
    }
    opening.current = true;
    suppressPageFocusRing();
    void (async () => {
      let result: FileOpenResult;
      try {
        result = await window.obelisk['file:open']();
      } catch {
        setOpenMessage('This file could not be opened.');
        return;
      } finally {
        opening.current = false;
        suppressPageFocusRing();
      }
      applyOpen(result);
    })();
  }, [applyOpen]);

  const chooseConflict = useCallback(
    (choice: ConflictChoice) => {
      const prompt = conflictRef.current;
      conflictRef.current = null;
      setConflict(null);
      if (!prompt) {
        return;
      }
      if (choice === 'cancel') {
        const tab = tabsRef.current.find((item) => item.id === prompt.tabId);
        if (tab) {
          const paused = pauseAutosave(tab);
          putTab(paused);
          autosaveScheduler.current.cancel(paused.id);
        }
        return;
      }
      if (choice === 'overwrite') {
        runSave('save', prompt.stat, prompt.tabId);
        return;
      }
      runSave('save-as', null, prompt.tabId);
    },
    [putTab, runSave],
  );

  const openFindBar = useCallback((replace: boolean) => {
    if (activeTab === undefined || isShellTab(activeTab)) {
      return;
    }
    const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
    const commands = (page as HTMLElement & {
      editorCommands?: {
        findOpen?: (options: { showReplace?: boolean }) => void;
        findSnapshot?: () => { open: boolean };
      };
    } | null)?.editorCommands;
    if (commands?.findOpen === undefined) {
      return;
    }
    commands.findOpen({ showReplace: replace });
    setFindBarOpen(true);
  }, [activeTab]);

  const openSettings = useCallback(() => {
    setTabs((current) => {
      if (current.some((tab) => tab.id === SETTINGS_TAB_ID)) {
        return current;
      }
      return [...current, createSettingsTab()];
    });
    setActiveId(SETTINGS_TAB_ID);
  }, []);

  const openAbout = useCallback(() => {
    setTabs((current) => {
      if (current.some((tab) => tab.id === ABOUT_TAB_ID)) {
        return current;
      }
      return [...current, createAboutTab()];
    });
    setActiveId(ABOUT_TAB_ID);
  }, []);

  useEffect(() => {
    startSpellContextListener();
    let current = true;
    void Promise.all([
      window.obelisk['prefs:get']({ key: 'spelling' }),
      window.obelisk['prefs:get']({ key: 'showPageEdges' }),
    ]).then(([spelling, edges]) => {
      if (!current) {
        return;
      }
      if (spelling.status === 'ok' && spelling.key === 'spelling') {
        setSpellingOn(spelling.value);
        setSpellcheckEnabled(spelling.value);
      }
      if (edges.status === 'ok' && edges.key === 'showPageEdges') {
        setShowPageEdges(edges.value);
      }
    }).catch(() => {
      // Spell check stays on when settings cannot be read.
    });
    return () => {
      current = false;
    };
  }, []);

  const spellingOnRef = useRef(spellingOn);
  spellingOnRef.current = spellingOn;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const wheelAccum = useRef(0);

  const applyZoom = useCallback((next: ZoomPreset) => {
    const resolved = zoomFromSaved(next);
    if (resolved === zoomRef.current) {
      return;
    }
    holdAnchorForZoom();
    zoomRef.current = resolved;
    setZoom(resolved);
    void window.obelisk['prefs:set']({ key: 'zoom', value: resolved }).catch(() => {
      // The page keeps the chosen zoom when the preference file cannot be written.
    });
  }, []);

  const runZoomCommand = useCallback((command: ZoomCommand) => {
    applyZoom(zoomCommandResult(zoomRef.current, command));
  }, [applyZoom]);

  const runPrint = useCallback(async () => {
    const tab = tabsRef.current.find((item) => item.id === activeIdRef.current);
    if (tab === undefined || isShellTab(tab)) {
      return;
    }
    const built = documentForTab(tab);
    try {
      const assets = await prepareExportAssets(built.document);
      const result = await window.obelisk['print:run']({
        document: built.document,
        assets,
      });
      if (result.status === 'error') {
        setOpenMessage(result.message);
      }
    } catch {
      setOpenMessage('Printing failed.');
    }
  }, []);

  const runExport = useCallback(async (format: ExportFormat) => {
    const tab = tabsRef.current.find((item) => item.id === activeIdRef.current);
    if (tab === undefined || isShellTab(tab)) {
      return;
    }
    setExportDialogOpen(false);
    const built = documentForTab(tab);
    try {
      const assets = await prepareExportAssets(built.document);
      const result = await window.obelisk['export:run']({
        format,
        handle: tab.handle ?? null,
        document: built.document,
        assets,
      });
      if (result.status === 'error' || result.status === 'timeout') {
        setOpenMessage(result.message);
      }
    } catch {
      setOpenMessage('The export failed.');
    }
  }, []);

  const toggleSpelling = useCallback(() => {
    const next = !spellingOnRef.current;
    setSpellingOn(next);
    if (!next) {
      setSpellcheckEnabled(false);
    }
    void window.obelisk['prefs:set']({ key: 'spelling', value: next }).then(() => {
      if (next) {
        setSpellcheckEnabled(true);
      }
    }).catch(() => {
      setSpellcheckEnabled(next);
    });
  }, []);

  const onMenuCommand = useCallback(
    (command: string) => {
      if (command === 'new') {
        addTab();
        return;
      }
      if (command === 'new-mla') {
        addMlaTab();
        return;
      }
      if (command === 'open') {
        openDocument();
        return;
      }
      if (command === 'close-tab') {
        closeTabById(activeIdRef.current);
        return;
      }
      if (command === 'exit') {
        requestExit();
        return;
      }
      if (command === 'settings') {
        openSettings();
        return;
      }
      if (command === 'about') {
        openAbout();
        return;
      }
      if (command === 'shortcuts') {
        setShortcutsDialogOpen(true);
        return;
      }
      if (command === 'save') {
        runSave('save');
        return;
      }
      if (command === 'save-as') {
        runSave('save-as');
        return;
      }
      if (command === 'format-font-dialog') {
        if (
          linkDialogRef.current !== null
          || pageSetupOpenRef.current
          || exportDialogOpenRef.current
          || fontDialogOpenRef.current !== null
          || imageAltDialogRef.current !== null
        ) {
          return;
        }
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active)) {
          return;
        }
        const draft = editorPageCommands()?.fontDialogDraft?.() ?? null;
        if (draft !== null) {
          setFontDialogDraft(draft);
        }
        return;
      }
      if (command === 'print') {
        void runPrint();
        return;
      }
      if (command === 'export') {
        if (
          linkDialogRef.current === null
          && !pageSetupOpenRef.current
          && fontDialogOpenRef.current === null
          && imageAltDialogRef.current === null
          && dateTimeDialogRef.current === null
        ) {
          const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
          if (active !== undefined && !isShellTab(active)) {
            setExportDialogOpen(true);
          }
        }
        return;
      }
      const exportFormat = exportFormatFromCommand(command);
      if (exportFormat !== null) {
        void runExport(exportFormat);
        return;
      }
      if (command === 'edit-find') {
        openFindBar(false);
        return;
      }
      if (command === 'edit-replace') {
        openFindBar(true);
        return;
      }
      if (command === 'insert-link' || command === 'link-edit') {
        if (
          pageSetupOpenRef.current
          || imageAltDialogRef.current !== null
          || fontDialogOpenRef.current !== null
          || dateTimeDialogRef.current !== null
        ) {
          return;
        }
        const draft = editorPageCommands()?.linkDraft?.() ?? null;
        setLinkDialog(draft);
        return;
      }
      if (command === 'format-picture' || command === 'image-alt-text') {
        if (linkDialogRef.current !== null || pageSetupOpenRef.current || fontDialogOpenRef.current !== null
          || dateTimeDialogRef.current !== null) {
          return;
        }
        const draft = editorPageCommands()?.imageAltDraft?.() ?? null;
        if (draft !== null) {
          setImageAltDialog(draft);
        }
        return;
      }
      if (command === 'insert-date-time' || command === 'date-time-edit') {
        if (pageSetupOpenRef.current || linkDialogRef.current !== null
          || imageAltDialogRef.current !== null || fontDialogOpenRef.current !== null) {
          return;
        }
        const draft = editorPageCommands()?.dateTimeDraft?.() ?? null;
        setDateTimeDialog(draft);
        return;
      }
      if (command === 'date-time-format') {
        if (pageSetupOpenRef.current || linkDialogRef.current !== null
          || imageAltDialogRef.current !== null || fontDialogOpenRef.current !== null) {
          return;
        }
        const draft = editorPageCommands()?.dateTimeFormatDraft?.() ?? null;
        setDateTimeDialog(draft);
        return;
      }
      if (command === 'insert-signature' || command === 'signature-change') {
        if (linkDialogRef.current !== null || pageSetupOpenRef.current || fontDialogOpenRef.current !== null
          || imageAltDialogRef.current !== null || dateTimeDialogRef.current !== null) {
          return;
        }
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active)) {
          return;
        }
        setSignatureDialogTab('draw');
        setSignatureDialog(command === 'insert-signature' ? 'insert' : 'change');
        return;
      }
      if (command === 'signature-saved') {
        if (linkDialogRef.current !== null || pageSetupOpenRef.current || fontDialogOpenRef.current !== null
          || imageAltDialogRef.current !== null || dateTimeDialogRef.current !== null) {
          return;
        }
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active)) {
          return;
        }
        setSignatureDialogTab('saved');
        setSignatureDialog('change');
        return;
      }
      if (command === 'signature-edit-labels') {
        if (linkDialogRef.current !== null || pageSetupOpenRef.current || fontDialogOpenRef.current !== null
          || imageAltDialogRef.current !== null || dateTimeDialogRef.current !== null) {
          return;
        }
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active)) {
          return;
        }
        setSignatureDialog('labels');
        return;
      }
      if (command === 'format-header') {
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active) || documentView(active) === 'pageless') {
          return;
        }
        const page = document.querySelector<HTMLElement>('[data-region="page-editor"]') as HTMLElement & {
          editorCommands?: { pageSnapshot?: () => { page: number } };
        } | null;
        const caretPage = page?.editorCommands?.pageSnapshot?.().page ?? 1;
        const next = { part: 'header' as const, page: caretPage };
        setBandSelection(next);
        setBandEdit(next);
        return;
      }
      if (
        command === 'insert-page-count'
        || command === 'insert-page-number-decimal'
        || command === 'insert-page-number-roman'
        || command === 'insert-page-number-page-of-n'
      ) {
        if (bandEditRef.current === null) {
          return;
        }
        runActiveEditorMenuCommand(command);
        return;
      }
      if (command === 'format-page-setup') {
        if (
          linkDialogRef.current !== null
          || fontDialogOpenRef.current !== null
          || imageAltDialogRef.current !== null
          || dateTimeDialogRef.current !== null
          || paragraphDialogOpenRef.current
        ) {
          return;
        }
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active !== undefined && !isShellTab(active) && documentView(active) !== 'pageless') {
          setPageSetupOpen(true);
        }
        return;
      }
      if (command === 'format-paragraph') {
        if (
          linkDialogRef.current !== null
          || pageSetupOpenRef.current
          || fontDialogOpenRef.current !== null
          || imageAltDialogRef.current !== null
          || dateTimeDialogRef.current !== null
        ) {
          return;
        }
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active !== undefined && !isShellTab(active)) {
          const page = document.querySelector<HTMLElement & {
            editorCommands?: {
              selectedBlockCount?: () => number;
              selectedBlockRange?: () => { from: number; to: number } | null;
              selectedBlockIndices?: () => number[];
              holdBlockSelectionForParagraphDialog?: () => void;
              proseMirrorState?: () => EditorState;
            };
          }>('[data-region="page-editor"]');
          const selectedBlocks = page?.editorCommands?.selectedBlockCount?.() ?? 0;
          paragraphDialogBlockIndicesRef.current = selectedBlocks > 1
            ? page?.editorCommands?.selectedBlockIndices?.() ?? null
            : null;
          paragraphDialogBlockRangeRef.current = selectedBlocks > 1
            ? page?.editorCommands?.selectedBlockRange?.() ?? null
            : null;
          if (selectedBlocks > 1) {
            page?.editorCommands?.holdBlockSelectionForParagraphDialog?.();
          }
          setParagraphDialogShowScope(selectedBlocks > 1);
          setParagraphDialogEditor(page?.editorCommands?.proseMirrorState?.() ?? active.editor);
          setParagraphDialogOpen(true);
        }
        return;
      }
      if (command === 'link-open') {
        const address = editorPageCommands()?.linkAddress?.() ?? null;
        if (address !== null) {
          void window.obelisk['link:open']({ address }).catch(() => {
            // A refused or cancelled open leaves the document unchanged.
          });
        }
        return;
      }
      if (command === 'tools-spelling') {
        toggleSpelling();
        return;
      }
      if (command === 'view-zoom-in' || command === 'view-zoom-out' || command === 'view-zoom-100') {
        runZoomCommand(command);
        return;
      }
      if (command === 'spell-add') {
        const word = spellingWordToAdd();
        if (word !== null) {
          void window.obelisk['spell:add']({ word }).then((result) => {
            if (result.status === 'ok') {
              rememberCorrect(word);
            }
          }).catch(() => {
            // A failed add leaves the underline.
          });
        }
        return;
      }
      if (command.startsWith('spell-replace:')) {
        const index = Number(command.slice('spell-replace:'.length));
        const picked = spellingSuggestionAt(index);
        const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
        const commands = page as HTMLElement & {
          editorCommands?: { replaceSpelling?: (word: string, suggestion: string) => void };
        } | null;
        if (picked !== null && commands?.editorCommands?.replaceSpelling !== undefined) {
          commands.editorCommands.replaceSpelling(picked.word, picked.suggestion);
        }
        return;
      }
      if (command === 'view-pages' || command === 'view-pageless') {
        setBandEdit(null);
        setBandSelection(null);
        const nextView = command === 'view-pageless' ? 'pageless' : 'pages';
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active) || documentView(active) === nextView) {
          return;
        }
        rememberDocumentView(nextView);
        void window.obelisk['prefs:set']({ key: 'view', value: nextView }).catch(() => {
          // The page keeps the chosen view when the preference file cannot be written.
        });
        const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
        const editorView = (page as HTMLElement & { editorView?: { coordsAtPos: (pos: number) => { top: number }; state: { selection: { head: number } } } } | null)?.editorView;
        if (editorView !== undefined) {
          try {
            holdCaretAnchor(editorView.coordsAtPos(editorView.state.selection.head).top);
          } catch {
            // Keep the current scroll when the caret cannot be measured.
          }
        }
        setTabs((current) => {
          const next = current.map((tab) => {
            if (tab.id !== active.id) {
              return tab;
            }
            const updated = withDocumentView(tab, nextView);
            if (updated !== tab) {
              syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, updated);
            }
            return updated;
          });
          tabsRef.current = next;
          return next;
        });
        const refocusPage = () => {
          const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
          if (page !== null) {
            commitPageKeyboardFocus(page);
          }
        };
        queueMicrotask(refocusPage);
        window.requestAnimationFrame(refocusPage);
        return;
      }
      if (command.startsWith('view-pageless-width-')) {
        const nextWidth = command.slice('view-pageless-width-'.length);
        if (nextWidth !== 'narrow' && nextWidth !== 'medium' && nextWidth !== 'wide') {
          return;
        }
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active) || documentView(active) !== 'pageless') {
          return;
        }
        if (documentPagelessWidth(active) === nextWidth) {
          return;
        }
        setTabs((current) => {
          const next = current.map((tab) => {
            if (tab.id !== active.id) {
              return tab;
            }
            const updated = withPagelessWidth(tab, nextWidth);
            if (updated !== tab) {
              syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, updated);
            }
            return updated;
          });
          tabsRef.current = next;
          return next;
        });
        return;
      }
      if (command.startsWith('format-font-') || command.startsWith('format-size-')) {
        noteLiveSelection();
      }
      if (runActiveEditorMenuCommand(command)) {
        return;
      }
    },
    [addMlaTab, addTab, closeTabById, openAbout, openDocument, openFindBar, openSettings, requestExit, runExport, runSave, runZoomCommand, toggleSpelling],
  );

  const menuContext = useMemo(() => {
    const documentTab = activeTab !== undefined && !isShellTab(activeTab);
    const editorState = documentTab ? activeTab.editor : null;
    const selectionEmpty = editorState?.selection.empty ?? true;
    return {
      documentTab,
      selectionEmpty,
      editorState: editorState ?? null,
      spelling: spellingOn,
      documentView: documentTab ? documentView(activeTab) : 'pages',
      pagelessWidth: documentTab ? documentPagelessWidth(activeTab) : 'medium',
      zoom,
      bandEditing: documentTab && documentView(activeTab) === 'pages' && bandEdit !== null,
      bandSelected: documentTab && documentView(activeTab) === 'pages' && (bandEdit !== null || bandSelection !== null),
    };
  }, [activeTab, spellingOn, zoom, bandEdit, bandSelection]);

  const updateEditor = useCallback((tabId: string, editor: EditorState) => {
    const apply = () => {
      setTabs((current) => {
        const next = current.map((tab) => {
          if (tab.id !== tabId) {
            return tab;
          }
          const updated = noteEditorChange(tab, editor);
          syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, updated);
          return updated;
        });
        tabsRef.current = next;
        return next;
      });
    };
    if (editorUpdatesAreSynchronous()) {
      flushSync(apply);
    } else {
      apply();
    }
  }, []);

  useLayoutEffect(() => {
    if (activeTab === undefined || isShellTab(activeTab)) {
      setFindBarOpen(false);
      return;
    }
    queueMicrotask(() => {
      const page = document.querySelector<HTMLElement>('[data-region="page-editor"]');
      const snap = (page as HTMLElement & {
        editorCommands?: { findSnapshot?: () => { open: boolean } };
      } | null)?.editorCommands?.findSnapshot?.();
      if (snap !== undefined) {
        setFindBarOpen(snap.open);
      }
    });
  }, [activeTab?.id, activeTab?.kind]);

  useEffect(() => {
    return () => {
      autosaveScheduler.current.cancelAll();
      recoveryScheduler.current.cancelAll();
      sessionSync.current.cancel();
    };
  }, []);

  useEffect(() => {
    if (!shellReady) {
      return;
    }
    void sessionSync.current.push(sessionSetRequest(tabs, activeId, (tabId) => tabViewScrollRef.current.get(tabId)));
  }, [tabs, activeId, shellReady]);

  useEffect(() => {
    function captureLiveScroll() {
      const active = activeIdRef.current;
      const region = document.querySelector(`#panel-${active} .page-region`);
      if (active.length > 0 && region instanceof HTMLElement) {
        tabViewScrollRef.current.set(active, {
          scrollTop: region.scrollTop,
          scrollLeft: region.scrollLeft,
        });
      }
    }
    function flushSession() {
      sessionSync.current.cancel();
      captureLiveScroll();
      const request = sessionSetRequest(
        tabsRef.current,
        activeIdRef.current,
        (tabId) => tabViewScrollRef.current.get(tabId),
      );
      const sync = window.obelisk?.['session:setSync'];
      if (typeof sync === 'function') {
        sync({ ...request, flush: true });
      }
      void window.obelisk['session:set']({ ...request, flush: true });
    }
    function onPageHide() {
      flushSession();
    }
    window.addEventListener('pagehide', onPageHide);
    function onVisibilityHidden() {
      if (document.visibilityState === 'hidden') {
        flushSession();
      }
    }
    document.addEventListener('visibilitychange', onVisibilityHidden);
    (window as Window & { __obeliskFlushSession?: () => boolean }).__obeliskFlushSession = () => {
      flushSession();
      return true;
    };
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityHidden);
      delete (window as Window & { __obeliskFlushSession?: () => boolean }).__obeliskFlushSession;
    };
  }, []);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (allowUnloadRef.current) {
        return;
      }
      const targets = tabsRef.current.map((tab) => ({ id: tab.id, unsaved: tabHasUnsavedChanges(tab) }));
      if (firstUnsavedTabId(targets, activeIdRef.current) === null) {
        return;
      }
      event.preventDefault();
      event.returnValue = '';
      if (!quittingRef.current) {
        requestExit();
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [requestExit]);

  useLayoutEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const zoomCommand = zoomShortcut(event);
      if (zoomCommand !== null) {
        event.preventDefault();
        runZoomCommand(zoomCommand);
        return;
      }
      const editCommand = editShellShortcut(event);
      if (editCommand !== null) {
        event.preventDefault();
        onMenuCommand(editCommand);
        return;
      }
      const fontCommand = formatFontShellShortcut(event);
      if (fontCommand !== null && fontDialogOpenRef.current === null) {
        event.preventDefault();
        onMenuCommand(fontCommand);
        return;
      }
      const linkCommand = linkShellShortcut(event);
      if (
        linkCommand !== null
        && linkDialogRef.current === null
        && fontDialogOpenRef.current === null
        && imageAltDialogRef.current === null
        && dateTimeDialogRef.current === null
      ) {
        event.preventDefault();
        onMenuCommand(linkCommand);
        return;
      }
      const command = shellShortcut(event);
      if (command === null) {
        return;
      }
      event.preventDefault();
      if (command === 'new') {
        addTab();
        return;
      }
      if (command === 'open') {
        openDocument();
        return;
      }
      if (command === 'settings') {
        openSettings();
        return;
      }
      if (command === 'save') {
        runSave('save');
        return;
      }
      if (command === 'export') {
        onMenuCommand('export');
        return;
      }
      if (command === 'print') {
        onMenuCommand('print');
        return;
      }
      runSave('save-as');
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [addTab, onMenuCommand, openDocument, openSettings, runSave, runZoomCommand]);

  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (event.altKey || !(event.ctrlKey || event.metaKey)) {
        return;
      }
      event.preventDefault();
      const turned = consumeZoomWheel(wheelAccum.current, event.deltaY, event.deltaMode);
      wheelAccum.current = turned.accumulated;
      if (turned.steps === 0) {
        return;
      }
      applyZoom(applyWheelSteps(zoomRef.current, turned.steps));
    };
    window.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('wheel', onWheel, { capture: true });
    };
  }, [applyZoom]);

  useEffect(() => {
    // The slash menu's Link item and the link bubble's Edit open the same dialog as Ctrl+K.
    function onEditorCommand(event: Event) {
      const detail = (event as CustomEvent<EditorShellCommandDetail>).detail;
      const command = detail?.command;
      if (command === 'link-open' && typeof detail?.address === 'string') {
        // The link bubble and Ctrl+click: the main process asks before it opens anything.
        void window.obelisk['link:open']({ address: detail.address }).catch(() => {
          // A refused or cancelled open leaves the document unchanged.
        });
        return;
      }
      if (command === 'image-notice' && typeof detail?.address === 'string' && detail.address.length > 0) {
        setOpenMessage(detail.address);
        return;
      }
      if (command === 'insert-image-dialog' && imageInsertOpenRef.current === false) {
        setImageInsertOpen(true);
        return;
      }
      if (
        (command === 'insert-link' || command === 'link-edit')
        && linkDialogRef.current === null
        && imageAltDialogRef.current === null
        && dateTimeDialogRef.current === null
      ) {
        onMenuCommand(command);
      }
      if (
        (command === 'format-picture' || command === 'image-alt-text')
        && imageAltDialogRef.current === null
        && dateTimeDialogRef.current === null
        && linkDialogRef.current === null
      ) {
        onMenuCommand(command);
      }
      if (
        (command === 'insert-date-time' || command === 'date-time-edit' || command === 'date-time-format')
        && dateTimeDialogRef.current === null
        && imageAltDialogRef.current === null
        && linkDialogRef.current === null
      ) {
        onMenuCommand(command);
      }
      if (
        command === 'format-paragraph'
        && linkDialogRef.current === null
        && imageAltDialogRef.current === null
        && dateTimeDialogRef.current === null
      ) {
        onMenuCommand(command);
      }
      if (command === 'signature-saved') {
        setSignatureDialogTab('saved');
        onMenuCommand('signature-change');
        return;
      }
      if (
        (command === 'insert-signature' || command === 'signature-change' || command === 'signature-edit-labels')
        && linkDialogRef.current === null
      ) {
        if (detail?.signatureTab !== undefined) {
          setSignatureDialogTab(detail.signatureTab);
        }
        onMenuCommand(command);
      }
      if (
        (command === 'edit-page-band' || command === 'select-page-band')
        && (detail?.bandPart === 'header' || detail?.bandPart === 'footer')
        && typeof detail.bandPage === 'number'
      ) {
        const active = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
        if (active === undefined || isShellTab(active) || documentView(active) === 'pageless') {
          return;
        }
        const next = { part: detail.bandPart, page: detail.bandPage };
        setBandSelection(next);
        if (command === 'edit-page-band') {
          setBandEdit(next);
        } else {
          setBandEdit(null);
        }
      }
    }
    window.addEventListener(EDITOR_SHELL_COMMAND, onEditorCommand);
    return () => {
      window.removeEventListener(EDITOR_SHELL_COMMAND, onEditorCommand);
    };
  }, [onMenuCommand]);

  if (!shellReady) {
    return null;
  }

  const documentTab = activeTab !== undefined && !isShellTab(activeTab);

  return (
    <div
      className="shell"
      data-show-page-edges={showPageEdges ? 'true' : 'false'}
      data-global-toolbar={documentTab ? 'on' : 'off'}
    >
      <ThemeSync />
      <ReducedMotionSync />
      <FocusCycle />
      <TitleBar />
      <MenuBar menuContext={menuContext} onCommand={onMenuCommand} />
      {documentTab ? <GlobalBlockToolbar /> : null}
      {documentTab && documentView(activeTab) === 'pages' && (bandEdit !== null || bandSelection !== null) ? (
        <BandToolbar
          band={bandEdit ?? bandSelection ?? { part: 'header', page: 1 }}
          editing={bandEdit !== null}
          onEnsureEdit={() => {
            const target = bandSelectionRef.current ?? bandEditRef.current;
            if (target !== null) {
              setBandEdit(target);
            }
          }}
          onInsertPageNumber={(format) => {
            const target = bandEditRef.current ?? bandSelectionRef.current;
            if (target === null) {
              return;
            }
            setBandEdit(target);
            const commands: Record<PageFieldFormat, string> = {
              decimal: 'insert-page-number-decimal',
              roman: 'insert-page-number-roman',
              'page-of-n': 'insert-page-number-page-of-n',
            };
            runActiveEditorMenuCommand(commands[format]);
          }}
          onInsertPageCount={() => {
            const target = bandEditRef.current ?? bandSelectionRef.current;
            if (target === null) {
              return;
            }
            setBandEdit(target);
            runActiveEditorMenuCommand('insert-page-count');
          }}
          onClose={() => {
            setBandEdit(null);
            setBandSelection(null);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
        />
      ) : null}
      {documentTab ? (
        <ContextMenu tabId={activeTab.id} menuContext={menuContext} onCommand={onMenuCommand} />
      ) : null}
      {fontDialogDraft !== null && linkDialog === null && imageAltDialog === null && dateTimeDialog === null && conflict === null
        && closePromptTab === undefined && documentTab ? (
        <FontDialog
          initial={fontDialogDraft.initial}
          preview={fontDialogDraft.preview}
          onCancel={() => {
            setFontDialogDraft(null);
          }}
          onSetDefault={(value) => {
            void window.obelisk['prefs:set']({ key: 'defaultFont', value: value.family } as never);
            void window.obelisk['prefs:set']({ key: 'defaultSize', value: value.sizePt } as never);
          }}
          onApply={(value) => {
            editorPageCommands()?.applyFontDialog?.(value, fontDialogDraft.selectionRange);
            setFontDialogDraft(null);
          }}
        />
      ) : null}
      {paragraphDialogOpen && linkDialog === null && imageAltDialog === null && fontDialogDraft === null
        && dateTimeDialog === null && conflict === null && closePromptTab === undefined
        && pageSetupOpen === false && !isShellTab(activeTab) ? (
        <ParagraphDialog
          initial={paragraphDialogInitial(
            activeTab.baseDocument,
            paragraphDialogEditor ?? activeTab.editor,
          )}
          showScopeChoice={paragraphDialogShowScope}
          onCancel={() => {
            setParagraphDialogOpen(false);
            setParagraphDialogEditor(null);
            setParagraphDialogShowScope(false);
            paragraphDialogBlockRangeRef.current = null;
            paragraphDialogBlockIndicesRef.current = null;
            document.querySelector<HTMLElement & {
              editorCommands?: { releaseBlockSelectionForParagraphDialog?: () => void };
            }>('[data-region="page-editor"]')?.editorCommands?.releaseBlockSelectionForParagraphDialog?.();
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
          onApply={(value) => {
            setParagraphDialogOpen(false);
            setParagraphDialogEditor(null);
            setParagraphDialogShowScope(false);
            const page = document.querySelector<HTMLElement & {
              editorCommands?: {
                applyParagraphDialog?: (options: ReturnType<typeof paragraphDialogApplyOptions> & {
                  selectedBlockRange?: { from: number; to: number } | null;
                  selectedBlockIndices?: readonly number[] | null;
                }) => boolean;
                releaseBlockSelectionForParagraphDialog?: () => void;
              };
            }>('[data-region="page-editor"]');
            const options = paragraphDialogApplyOptions(value);
            if (value.scope === 'selection') {
              if (paragraphDialogBlockIndicesRef.current !== null && paragraphDialogBlockIndicesRef.current.length > 0) {
                options.selectedBlockIndices = paragraphDialogBlockIndicesRef.current;
              }
              if (paragraphDialogBlockRangeRef.current !== null) {
                options.selectedBlockRange = paragraphDialogBlockRangeRef.current;
              }
            }
            paragraphDialogBlockRangeRef.current = null;
            paragraphDialogBlockIndicesRef.current = null;
            page?.editorCommands?.releaseBlockSelectionForParagraphDialog?.();
            if (value.scope === 'document') {
              setTabs((current) => {
                const next = current.map((tab) => {
                  if (tab.id !== activeIdRef.current) {
                    return tab;
                  }
                  const updated = withDefaultParagraphFormat(tab, paragraphDialogValueToFormat(value));
                  if (updated !== tab) {
                    syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, updated);
                  }
                  return updated;
                });
                tabsRef.current = next;
                return next;
              });
            }
            page?.editorCommands?.applyParagraphDialog?.(options);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
          onSetDefault={(format) => {
            setTabs((current) => {
              const next = current.map((tab) => {
                if (tab.id !== activeIdRef.current) {
                  return tab;
                }
                const updated = withDefaultParagraphFormat(tab, format);
                if (updated !== tab) {
                  syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, updated);
                }
                return updated;
              });
              tabsRef.current = next;
              return next;
            });
          }}
        />
      ) : null}
      {pageSetupOpen && linkDialog === null && imageAltDialog === null && dateTimeDialog === null && fontDialogDraft === null && conflict === null
        && closePromptTab === undefined && paragraphDialogOpen === false && documentTab ? (
        <PageSetupDialog
          initial={pageSetupFromUnknown(activeTab.baseDocument.page)}
          onCancel={() => {
            setPageSetupOpen(false);
          }}
          onApply={(page: PageSetupValue) => {
            setPageSetupOpen(false);
            setTabs((current) => {
              const next = current.map((tab) => {
                if (tab.id !== activeIdRef.current) {
                  return tab;
                }
                const updated = withPageSetup(tab, page);
                if (updated !== tab) {
                  syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, updated);
                }
                return updated;
              });
              tabsRef.current = next;
              return next;
            });
          }}
        />
      ) : null}
      {exportDialogOpen && linkDialog === null && imageAltDialog === null && fontDialogDraft === null && dateTimeDialog === null && conflict === null
        && closePromptTab === undefined && documentTab ? (
        <ExportDialog
          onCancel={() => {
            setExportDialogOpen(false);
          }}
          onChoose={(format) => {
            void runExport(format);
          }}
        />
      ) : null}
      {signatureDialog !== null && linkDialog === null && imageAltDialog === null && fontDialogDraft === null
        && dateTimeDialog === null && conflict === null && closePromptTab === undefined
        && !isShellTab(activeTab) ? (
        <SignatureDialog
          mode={signatureDialog}
          initialTab={signatureDialogTab}
          initialLabels={editorPageCommands()?.signatureLabelsDraft?.()?.labels ?? []}
          initialLine={editorPageCommands()?.signatureLabelsDraft?.()?.line ?? true}
          onCancel={() => {
            setSignatureDialog(null);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
          onInsert={(bytes) => {
            const replace = signatureDialog === 'change';
            void editorPageCommands()?.insertSignaturePng?.(bytes, replace).then(() => {
              setSignatureDialog(null);
              document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
            });
          }}
          onUpdateLabels={(labels, line) => {
            editorPageCommands()?.applySignatureLabels?.(labels, line);
            setSignatureDialog(null);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
        />
      ) : null}
      {shortcutsDialogOpen ? (
        <ShortcutsDialog
          onClose={() => {
            setShortcutsDialogOpen(false);
            document.querySelector<HTMLElement>('[data-region="menu-bar"] button')?.focus();
          }}
        />
      ) : null}
      {linkDialog !== null && imageAltDialog === null && fontDialogDraft === null && dateTimeDialog === null && conflict === null && closePromptTab === undefined ? (
        <LinkDialog
          draft={linkDialog}
          onCancel={() => setLinkDialog(null)}
          onSubmit={(text, address) => {
            const applied = editorPageCommands()?.applyLink?.(text, address) === true;
            if (!applied) {
              return 'Link address is not allowed.';
            }
            setLinkDialog(null);
            return null;
          }}
        />
      ) : null}
      {imageInsertOpen && linkDialog === null && imageAltDialog === null && dateTimeDialog === null
        && conflict === null && closePromptTab === undefined ? (
        <ImageInsertDialog
          onCancel={() => {
            setImageInsertOpen(false);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
          onInsertBytes={async (bytes) => {
            const applied = await editorPageCommands()?.insertImageFromBytes?.(bytes);
            if (applied === true) {
              setImageInsertOpen(false);
              document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
            }
          }}
        />
      ) : null}
      {imageAltDialog !== null && linkDialog === null && conflict === null && closePromptTab === undefined ? (
        <ImageAltDialog
          draft={imageAltDialog}
          onCancel={() => {
            setImageAltDialog(null);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
          onSubmit={(alt) => {
            editorPageCommands()?.applyImageAlt?.(alt);
            setImageAltDialog(null);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
        />
      ) : null}
      {dateTimeDialog !== null && linkDialog === null && imageAltDialog === null && fontDialogDraft === null && conflict === null && closePromptTab === undefined ? (
        <DateTimeDialog
          draft={dateTimeDialog}
          onCancel={() => {
            setDateTimeDialog(null);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
          }}
          onSubmit={(dateTime, format) => {
            const applied = editorPageCommands()?.applyDateTime?.(dateTime, format, dateTimeDialog.mode) === true;
            if (!applied) {
              return 'Date and time could not be applied.';
            }
            setDateTimeDialog(null);
            document.querySelector<HTMLElement>('[data-region="page-editor"]')?.focus();
            return null;
          }}
        />
      ) : null}
      {conflict !== null ? <SaveConflict onChoose={chooseConflict} /> : null}
      {closePromptTab !== undefined && conflict === null ? (
        <ClosePrompt tabTitle={closePromptTab.title} onChoose={chooseClosePrompt} />
      ) : null}
      {recoveryEntries !== null && recoveryEntries.length > 0 && conflict === null && closePromptTab === undefined ? (
        <RecoveryPrompt
          entries={recoveryEntries}
          onChoose={chooseRecovery}
          onDismiss={dismissRecoveryPrompt}
          onDiscardAll={discardAllRecovery}
          onRestoreAll={restoreAllRecovery}
        />
      ) : null}
      {openMessage !== null ? (
        <div className="open-notice" role="alert" data-open-notice="">
          <p className="open-notice-text">{openMessage}</p>
          <button type="button" className="open-notice-close" onClick={() => setOpenMessage(null)}>
            Close
          </button>
        </div>
      ) : null}
      <TabStrip
        tabs={tabs}
        activeId={activeId}
        closePromptId={closePromptId}
        onSelect={selectTab}
        onClose={closeTabById}
        onNew={addTab}
        onReorder={reorderTabsById}
      />
      {activeTab === undefined ? (
        <StartPage onNew={addTab} onOpen={openDocument} onOpenRecent={openRecent} />
      ) : (
        <PageArea
          tabId={activeTab.id}
          kind={activeTab.kind}
          state={activeTab.editor}
          viewMode={documentView(activeTab)}
          pagelessWidth={documentPagelessWidth(activeTab)}
          orientation={pageSetupFromUnknown(activeTab.baseDocument.page).orientation}
          margins={pageSetupFromUnknown(activeTab.baseDocument.page).margins}
          header={activeTab.baseDocument.header}
          footer={activeTab.baseDocument.footer}
          bandEdit={documentView(activeTab) === 'pages' ? bandEdit : null}
          bandSelection={documentView(activeTab) === 'pages' ? bandSelection : null}
          zoom={zoom}
          defaultLineSpacing={activeTab.baseDocument.defaultLineSpacing}
          defaultParagraph={activeTab.baseDocument.defaultParagraph}
          onChange={updateEditor}
          onPageLabel={setPageLabel}
          onBandSelect={(selection) => setBandSelection(selection)}
          onBandEdit={(part, page) => {
            const next = { part, page };
            setBandSelection(next);
            setBandEdit(next);
          }}
          onBandClose={(reason) => {
            const editedPage = bandEditRef.current?.page ?? 1;
            setBandEdit(null);
            setBandSelection(null);
            const page = document.querySelector<HTMLElement & {
              editorCommands?: { focusEditedPage?: (pageNumber: number) => void };
            }>('[data-region="page-editor"]');
            if (reason === 'escape') {
              page?.editorCommands?.focusEditedPage?.(editedPage);
              return;
            }
            page?.focus();
          }}
          onBandChange={(part, paragraph) => {
            setTabs((current) => {
              const next = current.map((tab) => {
                if (tab.id !== activeIdRef.current) {
                  return tab;
                }
                const updated = withBand(tab, part, paragraph);
                if (updated !== tab) {
                  syncTabAutosave(autosaveScheduler.current, recoveryScheduler.current, updated);
                }
                return updated;
              });
              tabsRef.current = next;
              return next;
            });
          }}
          onBandMove={() => {
            setBandEdit((current) => (
              current === null
                ? null
                : { ...current, part: current.part === 'header' ? 'footer' : 'header' }
            ));
          }}
          fileHandle={activeTab.handle ?? null}
          documentPageCount={documentPageCount}
          onShowPageEdgesChange={setShowPageEdges}
          onSpellingPrefChange={(enabled) => {
            setSpellingOn(enabled);
            setSpellcheckEnabled(enabled);
          }}
          find={isShellTab(activeTab) ? null : (
            <FindBar visible={findBarOpen} onVisibilityChange={setFindBarOpen} />
          )}
          initialViewScroll={tabViewScrollRef.current.get(activeTab.id)}
          onViewScroll={handleTabViewScroll}
        />
      )}
      {activeTab === undefined || isShellTab(activeTab) ? (
        <footer
          className="status-bar"
          data-region="status-bar"
          data-status-mode={activeTab === undefined ? 'start' : 'settings'}
          role="status"
          aria-label={STATUS_BAR_LABEL}
          tabIndex={-1}
        />
      ) : (
        <StatusBar
          text={statusDocumentText}
          saveState={tabSaveState(activeTab)}
          pageLabel={pageLabel}
          viewName={statusViewLabel(documentView(activeTab))}
          zoom={zoom}
          onZoom={applyZoom}
        />
      )}
    </div>
  );
}
