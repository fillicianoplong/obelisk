import type { IpcErrorResult, IpcTimeoutResult } from './errors.js';
import { DOCUMENT_VIEWS, FONT_SIZES_PT } from '../schema/limits.js';
import type { ZoomPreset } from '../zoom.js';

export { DOCUMENT_VIEWS, FONT_SIZES_PT };

export type DocumentView = (typeof DOCUMENT_VIEWS)[number];

export const EXPORT_FORMATS = ['pdf', 'docx', 'markdown'] as const;

export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export const PREFERENCE_KEYS = [
  'theme',
  'spelling',
  'defaultFont',
  'defaultSize',
  'restoreTabs',
  'showPageEdges',
  'zoom',
  'view',
  'lastFileDirectory',
] as const;

export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

export const THEME_VALUES = ['light', 'dark', 'match-windows'] as const;

export type ThemePreference = (typeof THEME_VALUES)[number];

export type FontSizePt = (typeof FONT_SIZES_PT)[number];

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;

export interface JsonObject {
  [key: string]: JsonValue;
}

export type PagelessWidthPreference = 'narrow' | 'medium' | 'wide';

export interface DocumentMessage {
  view: DocumentView;
  pagelessWidth?: PagelessWidthPreference;
  page: JsonObject;
  header: JsonObject;
  footer: JsonObject;
  blocks: JsonObject[];
  defaultLineSpacing?: string;
  defaultParagraph?: JsonObject;
}

export interface IpcImagePayload {
  sha256: string;
  data: string;
  type: 'png' | 'jpeg' | 'gif' | 'webp';
  pixelWidth: number;
  pixelHeight: number;
  frames: number;
}

export type ImagePickOk = {
  status: 'ok';
  image: IpcImagePayload;
};

export type ImagePickResult =
  | ImagePickOk
  | { status: 'cancelled' }
  | RefusedResult
  | IpcErrorResult;

export interface FileStat {
  size: number;
  modifiedMs: number;
}

export interface ExportAssets {
  mathml: string[];
  formulaPngs: string[];
  firstFramePngs: string[];
  images: string[];
}

export type PreferenceEntry =
  | { key: 'theme'; value: ThemePreference }
  | { key: 'spelling'; value: boolean }
  | { key: 'defaultFont'; value: string }
  | { key: 'defaultSize'; value: FontSizePt }
  | { key: 'restoreTabs'; value: boolean }
  | { key: 'showPageEdges'; value: boolean }
  | { key: 'zoom'; value: ZoomPreset }
  | { key: 'view'; value: DocumentView }
  | { key: 'lastFileDirectory'; value: string };

export interface RefusedResult {
  status: 'refused';
  reason: string;
  message: string;
}

export type FileOpenResult =
  | {
      status: 'ok';
      handle: string;
      name: string;
      document: DocumentMessage;
      images: IpcImagePayload[];
      stat: FileStat;
    }
  | { status: 'cancelled' }
  | RefusedResult
  | { status: 'alreadyOpen'; tabId: string }
  | IpcErrorResult;

export interface FileSaveRequest {
  handle: string;
  document: DocumentMessage;
  images: IpcImagePayload[];
  revision: number;
  expectedStat: FileStat | null;
  // Architecture 6.1. The section 6.3 row names the other fields only.
  replaceConfirmed: boolean;
}

export type FileSaveResult =
  | { status: 'ok'; stat: FileStat; revision: number }
  | { status: 'conflict'; stat: FileStat }
  | { status: 'exists' }
  | IpcTimeoutResult
  | IpcErrorResult;

export interface FileSaveAsRequest {
  handle: string | null;
  document: DocumentMessage;
  images: IpcImagePayload[];
  revision: number;
}

export type FileSaveAsResult =
  | { status: 'ok'; handle: string; name: string; stat: FileStat; revision: number }
  | { status: 'conflict'; stat: FileStat }
  | { status: 'exists' }
  | { status: 'cancelled' }
  | IpcTimeoutResult
  | IpcErrorResult;

export interface SessionTabViewScroll {
  scrollTop: number;
  scrollLeft: number;
}

export type SessionOrderSnapshot =
  | { kind: 'saved'; handle: string; viewScroll?: SessionTabViewScroll }
  | {
    kind: 'draft';
    tabId: string;
    recoveryId: string | null;
    title: string;
    document?: DocumentMessage;
    images?: IpcImagePayload[];
    firstLine?: string;
    viewScroll?: SessionTabViewScroll;
  };

export interface SessionSetRequest {
  handles: string[];
  activeHandle: string | null;
  flush?: boolean;
  order?: SessionOrderSnapshot[];
  activeTabId?: string;
}

export interface SessionLaunchDraft {
  recoveryId: string;
  title: string;
}

export type SessionLaunchPlanResult =
  | {
    status: 'ok';
    paths: string[];
    drafts: SessionLaunchDraft[];
    activePath: string | null;
    activeDraftId: string | null;
    viewScrollByHandle: Record<string, SessionTabViewScroll>;
    viewScrollByRecoveryId: Record<string, SessionTabViewScroll>;
  }
  | IpcErrorResult;

export interface FileImageRequest {
  handle: string;
  sha256: string;
}

export type FileImageResult =
  | { status: 'ok'; mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'; base64: string }
  | RefusedResult
  | IpcErrorResult;

export type SessionSetResult = { status: 'ok' } | IpcErrorResult;

export interface ExportRunRequest {
  format: ExportFormat;
  handle: string | null;
  document: DocumentMessage;
  assets: ExportAssets;
}

export type ExportRunResult =
  | { status: 'ok'; name: string; formulasAsImages: boolean }
  | { status: 'cancelled' }
  | IpcTimeoutResult
  | IpcErrorResult;

export interface PrintRunRequest {
  document: DocumentMessage;
  assets: ExportAssets;
}

export type PrintRunResult = { status: 'ok' } | { status: 'cancelled' } | IpcErrorResult;

export interface PrefsGetRequest {
  key: PreferenceKey;
}

export type PrefsGetResult = ({ status: 'ok' } & PreferenceEntry) | RefusedResult | IpcErrorResult;

export type PrefsSetRequest = PreferenceEntry;

export type PrefsSetResult = { status: 'ok' } | RefusedResult | IpcErrorResult;

export interface SignatureSummary {
  id: string;
  name: string;
}

export type SigListResult =
  | { status: 'ok'; signatures: SignatureSummary[] }
  | { status: 'unavailable'; message: string }
  | IpcErrorResult;

export interface SigGetRequest {
  id: string;
}

export type SigGetResult =
  | { status: 'ok'; png: string }
  | { status: 'unavailable'; message: string }
  | { status: 'notFound' }
  | IpcErrorResult;

export interface SigSaveRequest {
  name: string;
  png: string;
}

export type SigSaveResult =
  | { status: 'ok'; id: string }
  | { status: 'unavailable'; message: string }
  | { status: 'limitReached' }
  | RefusedResult
  | IpcErrorResult;

export interface SigDeleteRequest {
  id: string;
}

export type SigDeleteResult = { status: 'ok' } | { status: 'notFound' } | IpcErrorResult;

export interface RecoveryPutRequest {
  recoveryId: string | null;
  document: DocumentMessage;
  firstLine: string;
  images: IpcImagePayload[];
}

export type RecoveryPutResult = { status: 'ok'; recoveryId: string } | IpcErrorResult;

export interface RecoverySummary {
  id: string;
  firstLine: string;
  time: string;
}

export type RecoveryListResult = { status: 'ok'; entries: RecoverySummary[] } | IpcErrorResult;

export interface RecoveryRestoreRequest {
  recoveryId: string;
}

export type RecoveryRestoreResult = FileOpenResult;

export interface RecoveryDropRequest {
  recoveryId: string;
}

export type RecoveryDropResult = { status: 'ok' } | { status: 'notFound' } | IpcErrorResult;

export interface LinkOpenRequest {
  address: string;
}

export type LinkOpenResult = { status: 'ok' } | RefusedResult | IpcErrorResult;

export interface SpellAddRequest {
  word: string;
}

export type SpellAddResult = { status: 'ok' } | IpcErrorResult;

export interface SpellCheckRequest {
  words: string[];
}

export type SpellCheckResult = { status: 'ok'; misspelled: string[] } | IpcErrorResult;

export interface SpellSuggestRequest {
  word: string;
}

export type SpellSuggestResult = { status: 'ok'; misspelled: boolean; suggestions: string[] } | IpcErrorResult;

export interface SpellContextEvent {
  misspelledWord: string;
  suggestions: string[];
}

export type ClipboardReadResult =
  | { status: 'ok'; text: string; html: string; image: string | null; blocks?: string }
  | IpcErrorResult;

export interface ClipboardWriteRequest {
  text: string;
  html: string;
  blocks?: string;
}

export type ClipboardWriteResult = { status: 'ok' } | IpcErrorResult;

export interface MenuPopupTemplateItem {
  type?: 'separator';
  label?: string;
  enabled?: boolean;
  command?: string;
  submenu?: MenuPopupTemplateItem[];
}

export interface MenuPopupRequest {
  x: number;
  y: number;
  items: MenuPopupTemplateItem[];
}

export type MenuPopupResult = { status: 'ok'; command: string | null } | IpcErrorResult;

export type LaunchWaitResult = { status: 'ok' } | IpcErrorResult;

export interface RecentsListEntry {
  id: string;
  name: string;
  location: string;
}

export type RecentsListResult =
  | { status: 'ok'; entries: RecentsListEntry[] }
  | IpcErrorResult;

export interface RecentsOpenRequest {
  id: string;
}

export type RecentsOpenResult = FileOpenResult | { status: 'notFound' };

export interface RequestMap {
  'file:open': void;
  'file:save': FileSaveRequest;
  'file:saveAs': FileSaveAsRequest;
  'file:image': FileImageRequest;
  'session:set': SessionSetRequest;
  'session:launchPlan': void;
  'export:run': ExportRunRequest;
  'print:run': PrintRunRequest;
  'prefs:get': PrefsGetRequest;
  'prefs:set': PrefsSetRequest;
  'sig:list': void;
  'sig:get': SigGetRequest;
  'sig:save': SigSaveRequest;
  'sig:delete': SigDeleteRequest;
  'recovery:put': RecoveryPutRequest;
  'recovery:list': void;
  'recovery:restore': RecoveryRestoreRequest;
  'recovery:drop': RecoveryDropRequest;
  'link:open': LinkOpenRequest;
  'spell:add': SpellAddRequest;
  'spell:check': SpellCheckRequest;
  'spell:suggest': SpellSuggestRequest;
  'clipboard:read': void;
  'clipboard:write': ClipboardWriteRequest;
  'menu:popup': MenuPopupRequest;
  'file:launchWait': void;
  'image:pick': void;
  'recents:list': void;
  'recents:open': RecentsOpenRequest;
}

export interface ResultMap {
  'file:open': FileOpenResult;
  'file:save': FileSaveResult;
  'file:saveAs': FileSaveAsResult;
  'file:image': FileImageResult;
  'session:set': SessionSetResult;
  'session:launchPlan': SessionLaunchPlanResult;
  'export:run': ExportRunResult;
  'print:run': PrintRunResult;
  'prefs:get': PrefsGetResult;
  'prefs:set': PrefsSetResult;
  'sig:list': SigListResult;
  'sig:get': SigGetResult;
  'sig:save': SigSaveResult;
  'sig:delete': SigDeleteResult;
  'recovery:put': RecoveryPutResult;
  'recovery:list': RecoveryListResult;
  'recovery:restore': RecoveryRestoreResult;
  'recovery:drop': RecoveryDropResult;
  'link:open': LinkOpenResult;
  'spell:add': SpellAddResult;
  'spell:check': SpellCheckResult;
  'spell:suggest': SpellSuggestResult;
  'clipboard:read': ClipboardReadResult;
  'clipboard:write': ClipboardWriteResult;
  'menu:popup': MenuPopupResult;
  'file:launchWait': LaunchWaitResult;
  'image:pick': ImagePickResult;
  'recents:list': RecentsListResult;
  'recents:open': RecentsOpenResult;
}

export type IpcDispatchResult = ResultMap[keyof ResultMap];
