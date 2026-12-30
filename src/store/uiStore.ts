import { create } from 'zustand';
import type { FlowbookFile } from '../format';
import type { DriveFolder } from '../files/driveApi';
import type { FileChangedError } from '../files/fileAccess';

const AUTOSAVE_KEY = 'flowbook.autosave';
const VIEW_KEY = 'flowbook.view';

/** Canvas extras each person turns on or off for themselves. Not saved in the workbook. */
export interface ViewPrefs {
  /** The overview map: on, off, or only on large sheets. */
  minimap: 'auto' | 'on' | 'off';
  /** Preview the color legend in the editor (readers always see it). */
  editorLegend: boolean;
  /** The keys along the bottom of the canvas. */
  quickKeys: boolean;
  /** The panel with the selected step's notes, HubSpot fields and links. */
  detailsOpen: boolean;
  /** Dragging on empty canvas draws a selection box instead of moving the view. */
  dragSelects: boolean;
}
const defaultView: ViewPrefs = {
  minimap: 'auto',
  editorLegend: false,
  quickKeys: true,
  detailsOpen: false,
  dragSelects: false,
};

/** Sheets with at least this many steps show the minimap unless it was turned off. */
const MINIMAP_AUTO = 60;

/** Whether the overview map shows for a sheet with this many steps. */
export function showsMinimap(pref: ViewPrefs['minimap'], steps: number): boolean {
  return pref === 'on' || (pref === 'auto' && steps >= MINIMAP_AUTO);
}

function readView(): ViewPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Partial<ViewPrefs>;
    return {
      minimap: ['auto', 'on', 'off'].includes(saved.minimap ?? '')
        ? saved.minimap!
        : defaultView.minimap,
      editorLegend: saved.editorLegend === true,
      quickKeys: saved.quickKeys !== false,
      detailsOpen: saved.detailsOpen === true,
      dragSelects: saved.dragSelects === true,
    };
  } catch {
    return defaultView;
  }
}

/** A right-click menu on the canvas: where it opened, on what, and the spot in the sheet. */
export interface ContextMenuState {
  x: number;
  y: number;
  /** 'add' is the shape picker for a "+" dragged to empty canvas. */
  kind: 'node' | 'edge' | 'pane' | 'add';
  /** For 'add': the step the new one follows. */
  from?: string;
  /** Where a step added from the menu goes. */
  at: { x: number; y: number };
}

/** A delete that left branches with nothing leading to them. */
export interface DeletionNotice {
  /** What was deleted, for the message. */
  what: string;
  /** How many branches are now unconnected. */
  unconnected: number;
  /** Every step in those branches. */
  branches: string[];
  sheetId: string;
  /** The undo history right after the delete: once it changes, the notice is out of date. */
  after: FlowbookFile[];
}

function readAutosave(): boolean {
  try {
    return localStorage.getItem(AUTOSAVE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** The tabs of the Settings dialog. */
export type SettingsTab = 'workbook' | 'sheet' | 'branding';

/** What to do with unsaved changes before another workbook opens. */
export type LeaveChoice = 'save' | 'computer' | 'drive' | 'discard' | 'cancel';

/** Transient UI state that is not part of the workbook. */
interface UiState extends ViewPrefs {
  typeMenuOpen: boolean;
  /** Counts each time someone asked to write in the details panel, which moves the keyboard. */
  detailsAsked: number;
  /** The find bar (Ctrl/⌘+F). */
  findOpen: boolean;
  /** The find bar's second row, for replacing. */
  replaceOpen: boolean;
  /** The list of every sheet, by the tabs (Ctrl/⌘+K). */
  sheetListOpen: boolean;
  contextMenu: ContextMenuState | null;
  diagnosticsOpen: boolean;
  shortcutsOpen: boolean;
  /** The menus and bars are out of the way, for sharing the screen. Not remembered. */
  barsHidden: boolean;
  /** The Settings dialog, open on this tab. */
  settingsOpen: false | SettingsTab;
  shareOpen: boolean;
  exportOpen: boolean;
  summaryOpen: boolean;
  /** Going back to an earlier version of the workbook. */
  versionsOpen: boolean;
  outlineOpen: boolean;
  /** Choosing a template: for a new workbook, or for a new sheet in this one. */
  templatesOpen: false | 'workbook' | 'sheet';
  busy: boolean;
  /** Another workbook is about to open, and this one's changes couldn't be saved by themselves. */
  leaving: { answer(choice: LeaveChoice): void } | null;
  /** Naming a new file in Google Drive and choosing its folder. Null answers cancel. */
  driveSave: {
    name: string;
    answer(choice: { name: string; folder: DriveFolder | null } | null): void;
  } | null;
  error: string | null;
  conflict: FileChangedError | null;
  deletion: DeletionNotice | null;
  /** A short message about something just done. It goes away by itself. */
  notice: string | null;
  autosave: boolean;
  /** A new version of the app has downloaded and loads on reload. */
  updateReady: boolean;
  /** The browser offers to install Flowbook as an app. */
  installable: boolean;
  set(patch: Partial<Omit<UiState, 'set' | 'notify' | 'setAutosave' | 'setView'>>): void;
  /** Show a short message, for as long as it takes to read. */
  notify(notice: string, ms?: number): void;
  setAutosave(on: boolean): void;
  setView(patch: Partial<ViewPrefs>): void;
}

/** How long a notice stays: enough to read a sentence. */
const NOTICE_MS = 5000;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export const useUi = create<UiState>()((set, get) => ({
  typeMenuOpen: false,
  detailsAsked: 0,
  findOpen: false,
  sheetListOpen: false,
  replaceOpen: false,
  contextMenu: null,
  diagnosticsOpen: false,
  ...readView(),
  shortcutsOpen: false,
  barsHidden: false,
  settingsOpen: false,
  shareOpen: false,
  exportOpen: false,
  summaryOpen: false,
  versionsOpen: false,
  outlineOpen: false,
  templatesOpen: false,
  busy: false,
  leaving: null,
  driveSave: null,
  error: null,
  conflict: null,
  deletion: null,
  notice: null,
  updateReady: false,
  installable: false,
  autosave: readAutosave(),
  set: (patch) => set(patch),
  notify(notice, ms = NOTICE_MS) {
    clearTimeout(noticeTimer);
    set({ notice });
    noticeTimer = setTimeout(() => set({ notice: null }), ms);
  },
  setAutosave(on) {
    try {
      localStorage.setItem(AUTOSAVE_KEY, on ? 'on' : 'off');
    } catch {
      // Private browsing: keep the setting for this tab only.
    }
    set({ autosave: on });
  },
  setView(patch) {
    set(patch);
    const { minimap, editorLegend, quickKeys, detailsOpen, dragSelects } = get();
    try {
      localStorage.setItem(
        VIEW_KEY,
        JSON.stringify({ minimap, editorLegend, quickKeys, detailsOpen, dragSelects }),
      );
    } catch {
      // Private browsing: keep the setting for this tab only.
    }
  },
}));
