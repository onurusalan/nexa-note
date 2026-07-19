import { create } from "zustand";
import {
  DEFAULT_WORKSPACE_PREFERENCES,
  readStoredWorkspacePreferences,
  writeStoredWorkspacePreferences,
  type ContentPosition,
  type FontSize,
  type MotionPreference,
  type PageWidth,
  type WorkspacePreferences,
} from "./workspacePreferences";
import { applyMotionPreference } from "./motion";

interface WorkspacePreferencesState extends WorkspacePreferences {
  setFontSize: (fontSize: FontSize) => void;
  setPageWidth: (pageWidth: PageWidth) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setShowBreadcrumbs: (show: boolean) => void;
  setSpellcheckEnabled: (enabled: boolean) => void;
  setMotionPreference: (motion: MotionPreference) => void;
  setContentPosition: (contentPosition: ContentPosition) => void;
  setShowTableOfContents: (show: boolean) => void;
  toggleShowTableOfContents: () => void;
  reset: () => void;
}

function persistAndSet(
  set: (partial: Partial<WorkspacePreferencesState>) => void,
  get: () => WorkspacePreferencesState,
  partial: Partial<WorkspacePreferences>,
) {
  const next: WorkspacePreferences = {
    schemaVersion: 1,
    fontSize: get().fontSize,
    pageWidth: get().pageWidth,
    sidebarCollapsed: get().sidebarCollapsed,
    showBreadcrumbs: get().showBreadcrumbs,
    spellcheckEnabled: get().spellcheckEnabled,
    motionPreference: get().motionPreference,
    contentPosition: get().contentPosition,
    showTableOfContents: get().showTableOfContents,
    ...partial,
  };
  writeStoredWorkspacePreferences(next);
  applyMotionPreference(next.motionPreference);
  set(next);
}

const initialPreferences = readStoredWorkspacePreferences();
applyMotionPreference(initialPreferences.motionPreference);

export const useWorkspacePreferencesStore = create<WorkspacePreferencesState>((set, get) => ({
  ...initialPreferences,

  setFontSize: (fontSize) => persistAndSet(set, get, { fontSize }),
  setPageWidth: (pageWidth) => persistAndSet(set, get, { pageWidth }),
  setSidebarCollapsed: (sidebarCollapsed) => persistAndSet(set, get, { sidebarCollapsed }),
  toggleSidebarCollapsed: () => persistAndSet(set, get, { sidebarCollapsed: !get().sidebarCollapsed }),
  setShowBreadcrumbs: (showBreadcrumbs) => persistAndSet(set, get, { showBreadcrumbs }),
  setSpellcheckEnabled: (spellcheckEnabled) => persistAndSet(set, get, { spellcheckEnabled }),
  setMotionPreference: (motionPreference) => persistAndSet(set, get, { motionPreference }),
  setContentPosition: (contentPosition) => persistAndSet(set, get, { contentPosition }),
  setShowTableOfContents: (showTableOfContents) => persistAndSet(set, get, { showTableOfContents }),
  toggleShowTableOfContents: () =>
    persistAndSet(set, get, { showTableOfContents: !get().showTableOfContents }),

  reset: () => {
    writeStoredWorkspacePreferences(DEFAULT_WORKSPACE_PREFERENCES);
    applyMotionPreference(DEFAULT_WORKSPACE_PREFERENCES.motionPreference);
    set({ ...DEFAULT_WORKSPACE_PREFERENCES });
  },
}));
