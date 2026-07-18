/**
 * Permanent browser-test fixture (added Phase 2B) — not part of the
 * shipped application, never referenced by `index.html`/`main.tsx`. Mounts
 * the real app shell (`AppRoutes`, real `BlockNoteEditor`, real CSS) with
 * an in-memory stub repository (no Tauri, no SQLite) so Playwright can
 * drive real keyboard/mouse/overlay behavior against the actual editor in
 * a real browser engine — jsdom cannot reliably simulate contenteditable
 * typing or floating-menu focus/keyboard behavior. Served at
 * `/e2e/fixtures/harness.html` by the same Vite dev server used for
 * `npm run dev` (see `playwright.config.ts`, which starts it automatically
 * for `npm run test:e2e`). See docs/TESTING_STRATEGY.md "Browser-Level
 * Test Strategy" for why this exists and what it does/doesn't cover.
 */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { AppRoutes } from "../../src/app/AppRoutes";
import { RepositoryProvider } from "../../src/app/RepositoryContext";
import { AppBootstrap } from "../../src/app/AppBootstrap";
import { createStubRepository } from "../../src/testing/stubRepository";
import { installFakeTauriInternals } from "./fakeTauriInternals";
import { createInMemoryAttachmentRepository } from "./inMemoryAttachmentRepository";
import "../../src/App.css";

// Phase 2C1: simulates the Tauri IPC bridge the attachment code calls
// through (see fakeTauriInternals.ts) — must run before anything renders,
// since the editor may issue attachment resolution calls on first paint.
installFakeTauriInternals();
const attachmentRepository = createInMemoryAttachmentRepository();

const pageId = "11111111-1111-4111-8111-111111111111";
const now = new Date().toISOString();
const page = {
  id: pageId,
  parentId: null,
  title: "Diagnostic Page",
  icon: null,
  position: 0,
  isTrashed: false,
  trashedAt: null,
  createdAt: now,
  updatedAt: now,
};

const repository = createStubRepository({
  getPageById: () => Promise.resolve(page),
  getPageTree: () => Promise.resolve([{ ...page, children: [] }]),
  listFavorites: () => Promise.resolve([]),
  listRecentPages: () => Promise.resolve([]),
  recordRecentPage: () => Promise.resolve({ pageId, visitedAt: now }),
  isFavorite: () => Promise.resolve(false),
  getPageContent: () =>
    Promise.resolve({ pageId, schemaVersion: 1, blocks: [], plainText: "", updatedAt: now }),
  savePageContent: () => Promise.resolve({ pageId, updatedAt: new Date().toISOString() }),
});

window.location.hash = `#/page/${pageId}`;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RepositoryProvider repository={repository} attachmentRepository={attachmentRepository}>
      <AppBootstrap>
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </AppBootstrap>
    </RepositoryProvider>
  </StrictMode>,
);
