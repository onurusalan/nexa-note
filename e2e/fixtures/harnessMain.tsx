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
import { createInMemoryVersionRepository, type InMemoryPageState } from "./inMemoryVersionRepository";
import { createInMemoryRecoveryRepository } from "./inMemoryRecoveryRepository";
import { createInMemoryBackupRepository } from "./inMemoryBackupRepository";
import { createInMemoryTranscriptRepository } from "./inMemoryTranscriptRepository";
import { createInMemoryWhiteboardRepository } from "./inMemoryWhiteboardRepository";
import { parseStoredContent } from "../../src/lib/pageContentCodec";
import "../../src/App.css";

// Phase 2C1: simulates the Tauri IPC bridge the attachment code calls
// through (see fakeTauriInternals.ts) — must run before anything renders,
// since the editor may issue attachment resolution calls on first paint.
installFakeTauriInternals();
const attachmentRepository = createInMemoryAttachmentRepository();

const pageId = "11111111-1111-4111-8111-111111111111";
const now = new Date().toISOString();

// Phase C: a single mutable in-memory page record shared by the page
// repository and the version/recovery repositories below, so a restore
// (which mutates title/content) is actually reflected the next time the
// page repository is asked for the page — see
// e2e/fixtures/inMemoryVersionRepository.ts.
const pages = new Map<string, InMemoryPageState>([
  [pageId, { title: "Diagnostic Page", contentJson: "[]", contentSchemaVersion: 1, isTrashed: false }],
]);

const versionRepository = createInMemoryVersionRepository(pages);
const recoveryRepository = createInMemoryRecoveryRepository(pages);
const backupRepository = createInMemoryBackupRepository();
const transcriptRepository = createInMemoryTranscriptRepository({
  supported: new URLSearchParams(window.location.search).get("transcriptionUnsupported") !== "1",
  transcribeDelayMs: Number(new URLSearchParams(window.location.search).get("transcribeDelayMs") ?? "0"),
});
const whiteboardRepository = createInMemoryWhiteboardRepository();

// Test-only seam: `?seedRecoveryDraft=1` pre-populates a recovery draft
// for the diagnostic page before mount, so Playwright can deterministically
// exercise the recovery banner without needing to simulate a real crash.
const searchParams = new URLSearchParams(window.location.search);
if (searchParams.get("seedRecoveryDraft") === "1") {
  void recoveryRepository.upsertDraft({
    pageId,
    title: "Recovered Title",
    blocks: [
      {
        id: "recovered-block",
        type: "paragraph",
        props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
        content: [{ type: "text", text: "Recovered unsaved content", styles: {} }],
        children: [],
      } as never,
    ],
    editorSessionId: "seed-session",
    baseSavedHash: null,
  });
}

const repository = createStubRepository({
  getPageById: () => {
    const p = pages.get(pageId)!;
    return Promise.resolve({
      id: pageId,
      parentId: null,
      title: p.title,
      icon: null,
      position: 0,
      isTrashed: p.isTrashed,
      trashedAt: null,
      createdAt: now,
      updatedAt: new Date().toISOString(),
    });
  },
  listPages: () => {
    const p = pages.get(pageId)!;
    return Promise.resolve([
      {
        id: pageId,
        parentId: null,
        title: p.title,
        icon: null,
        position: 0,
        isTrashed: p.isTrashed,
        trashedAt: null,
        createdAt: now,
        updatedAt: new Date().toISOString(),
      },
    ]);
  },
  getPageTree: () => {
    const p = pages.get(pageId)!;
    return Promise.resolve([
      {
        id: pageId,
        parentId: null,
        title: p.title,
        icon: null,
        isTrashed: p.isTrashed,
        children: [],
      },
    ]);
  },
  listFavorites: () => Promise.resolve([]),
  listRecentPages: () => Promise.resolve([]),
  recordRecentPage: () => Promise.resolve({ pageId, visitedAt: now }),
  isFavorite: () => Promise.resolve(false),
  getPageContent: () => {
    const p = pages.get(pageId)!;
    const blocks = parseStoredContent(pageId, p.contentJson, p.contentSchemaVersion);
    return Promise.resolve({
      pageId,
      schemaVersion: p.contentSchemaVersion,
      blocks,
      plainText: "",
      updatedAt: new Date().toISOString(),
    });
  },
  savePageContent: () => Promise.resolve({ pageId, updatedAt: new Date().toISOString() }),
});

// Preserves a test-provided initial route (e.g. `harness.html#/whiteboards`)
// instead of always forcing the diagnostic page route.
if (!window.location.hash || window.location.hash === "#") {
  window.location.hash = `#/page/${pageId}`;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RepositoryProvider
      repository={repository}
      attachmentRepository={attachmentRepository}
      versionRepository={versionRepository}
      recoveryRepository={recoveryRepository}
      backupRepository={backupRepository}
      transcriptRepository={transcriptRepository}
      whiteboardRepository={whiteboardRepository}
    >
      <AppBootstrap>
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </AppBootstrap>
    </RepositoryProvider>
  </StrictMode>,
);
