import { create } from "zustand";

export type FeedbackKind = "success" | "error";

export interface FeedbackMessage {
  id: string;
  kind: FeedbackKind;
  text: string;
}

interface FeedbackState {
  messages: FeedbackMessage[];
  pushFeedback: (kind: FeedbackKind, text: string) => string;
  dismissFeedback: (id: string) => void;
}

/**
 * Small local toast/banner mechanism for mutation results (rename,
 * favorite, trash, restore). Ephemeral UI state only — never persisted, and
 * never a substitute for the SQLite source of truth. Mutation hooks push
 * directly via `useFeedbackStore.getState().pushFeedback(...)` rather than
 * every calling component duplicating success/failure copy.
 */
export const useFeedbackStore = create<FeedbackState>((set) => ({
  messages: [],
  pushFeedback: (kind, text) => {
    const id = crypto.randomUUID();
    set((s) => ({ messages: [...s.messages, { id, kind, text }] }));
    return id;
  },
  dismissFeedback: (id) => set((s) => ({ messages: s.messages.filter((m) => m.id !== id) })),
}));
