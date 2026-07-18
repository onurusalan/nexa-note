import { describe, expect, it, vi } from "vitest";
import {
  DatabaseError,
  InvalidParentError,
  PageNotFoundError,
  ParentNotFoundError,
} from "../../domain/errors";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

import { invoke } from "@tauri-apps/api/core";
import { createTauriAtomicPageOperations } from "../atomicPageOperations";

const invokeMock = vi.mocked(invoke);

const VALID_ROW = {
  id: "11111111-1111-4111-8111-111111111111",
  parent_id: null,
  title: "Root",
  icon: null,
  position: 0,
  is_trashed: 0,
  trashed_at: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

/**
 * The production `AtomicPageOperations` implementation invokes the Rust
 * commands added in `src-tauri/src/db.rs` (`create_page_with_content`,
 * `restore_page_cascade`). No real Tauri runtime exists under Vitest, so
 * `@tauri-apps/api/core`'s `invoke` is mocked here — matching the pattern
 * already used by `ImageBlock.test.tsx` — to verify the adapter calls the
 * right command with the right shape and maps the Rust commands' plain
 * string error codes onto the same domain error types the SQL-plugin path
 * throws.
 */
describe("createTauriAtomicPageOperations", () => {
  it("invokes create_page_with_content with the given input and parses the row", async () => {
    invokeMock.mockResolvedValueOnce(VALID_ROW);
    const ops = createTauriAtomicPageOperations();

    const page = await ops.createPageWithContent({ parentId: null, title: "Root", icon: null });

    expect(invoke).toHaveBeenCalledWith("create_page_with_content", {
      input: { parentId: null, title: "Root", icon: null },
    });
    expect(page).toEqual(VALID_ROW);
  });

  it("invokes restore_page_cascade with the page id and parses the row", async () => {
    invokeMock.mockResolvedValueOnce({ ...VALID_ROW, is_trashed: 0 });
    const ops = createTauriAtomicPageOperations();

    const page = await ops.restorePageCascade(VALID_ROW.id);

    expect(invoke).toHaveBeenCalledWith("restore_page_cascade", { pageId: VALID_ROW.id });
    expect(page.id).toBe(VALID_ROW.id);
  });

  it("maps parent_not_found to ParentNotFoundError", async () => {
    invokeMock.mockRejectedValueOnce("parent_not_found");
    const ops = createTauriAtomicPageOperations();

    await expect(
      ops.createPageWithContent({ parentId: "missing", title: "X", icon: null }),
    ).rejects.toThrow(ParentNotFoundError);
  });

  it("maps invalid_parent_trashed to InvalidParentError", async () => {
    invokeMock.mockRejectedValueOnce("invalid_parent_trashed");
    const ops = createTauriAtomicPageOperations();

    await expect(
      ops.createPageWithContent({ parentId: "trashed-parent", title: "X", icon: null }),
    ).rejects.toThrow(InvalidParentError);
  });

  it("maps page_not_found to PageNotFoundError", async () => {
    invokeMock.mockRejectedValueOnce("page_not_found");
    const ops = createTauriAtomicPageOperations();

    await expect(ops.restorePageCascade("missing")).rejects.toThrow(PageNotFoundError);
  });

  it("maps an unrecognized error code to a safe DatabaseError, not a raw string leak", async () => {
    invokeMock.mockRejectedValueOnce("database_transaction_failure");
    const ops = createTauriAtomicPageOperations();

    await expect(ops.restorePageCascade("x")).rejects.toThrow(DatabaseError);
  });

  it("rejects a malformed row returned by the command with a DatabaseError", async () => {
    invokeMock.mockResolvedValueOnce({ not: "a page row" });
    const ops = createTauriAtomicPageOperations();

    await expect(
      ops.createPageWithContent({ parentId: null, title: "X", icon: null }),
    ).rejects.toThrow(DatabaseError);
  });
});
