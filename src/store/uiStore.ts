import { create } from 'zustand';
import type { FileChangedError } from '../files/fileAccess';

const AUTOSAVE_KEY = 'flowbook.autosave';

function readAutosave(): boolean {
  try {
    return localStorage.getItem(AUTOSAVE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Transient UI state that is not part of the workbook. */
interface UiState {
  typeMenuOpen: boolean;
  shortcutsOpen: boolean;
  settingsOpen: boolean;
  shareOpen: boolean;
  outlineOpen: boolean;
  /** Choosing a template: for a new workbook, or for a new sheet in this one. */
  templatesOpen: false | 'workbook' | 'sheet';
  busy: boolean;
  error: string | null;
  conflict: FileChangedError | null;
  autosave: boolean;
  /** A new version of the app has downloaded and loads on reload. */
  updateReady: boolean;
  /** The browser offers to install Flowbook as an app. */
  installable: boolean;
  set(patch: Partial<Omit<UiState, 'set' | 'setAutosave'>>): void;
  setAutosave(on: boolean): void;
}

export const useUi = create<UiState>()((set) => ({
  typeMenuOpen: false,
  shortcutsOpen: false,
  settingsOpen: false,
  shareOpen: false,
  outlineOpen: false,
  templatesOpen: false,
  busy: false,
  error: null,
  conflict: null,
  updateReady: false,
  installable: false,
  autosave: readAutosave(),
  set: (patch) => set(patch),
  setAutosave(on) {
    try {
      localStorage.setItem(AUTOSAVE_KEY, on ? 'on' : 'off');
    } catch {
      // Private browsing: keep the setting for this tab only.
    }
    set({ autosave: on });
  },
}));
