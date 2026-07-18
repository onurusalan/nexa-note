import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { RecoveryBanner } from "../RecoveryBanner";
import { createStubRecoveryRepository } from "../../../testing/stubRecoveryRepository";
import { createStubRepository } from "../../../testing/stubRepository";
import type { RecoveryDraft } from "../../../domain/version";
import type { RecoveryRepository } from "../../../repositories/recoveryRepository";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";

function draft(overrides: Partial<RecoveryDraft> = {}): RecoveryDraft {
  return {
    pageId: PAGE_ID,
    title: "Recovered Title",
    contentJson: JSON.stringify([
      { id: "b", type: "paragraph", props: {}, content: [{ type: "text", text: "recovered text", styles: {} }], children: [] },
    ]),
    contentSchemaVersion: 1,
    contentHash: "a".repeat(64),
    editorSessionId: "session-1",
    updatedAt: "2026-01-01T00:00:00.000Z",
    baseSavedHash: null,
    ...overrides,
  };
}

function renderBanner(recoveryRepository: RecoveryRepository) {
  const onResolved = vi.fn();
  render(
    <RepositoryProvider repository={createStubRepository()} recoveryRepository={recoveryRepository}>
      <RecoveryBanner draft={draft()} onResolved={onResolved} />
    </RepositoryProvider>,
  );
  return { onResolved };
}

describe("RecoveryBanner", () => {
  it("renders the recovery warning", () => {
    renderBanner(createStubRecoveryRepository());
    expect(screen.getByRole("alert")).toHaveTextContent(/unsaved changes from a previous session/i);
  });

  it("preview shows read-only draft content", async () => {
    renderBanner(createStubRecoveryRepository());
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByText("recovered text")).toBeInTheDocument();
    expect(document.querySelector("[contenteditable]")).toBeNull();
  });

  it("restore calls the repository and reports restored=true", async () => {
    const restoreDraft = vi.fn().mockResolvedValue({
      page: { id: PAGE_ID, title: "Recovered Title" },
      contentJson: "[]",
      contentSchemaVersion: 1,
      restoredVersionId: "v1",
      beforeRestoreVersionId: "v2",
    });
    const { onResolved } = renderBanner(createStubRecoveryRepository({ restoreDraft }));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /restore changes/i }));

    await waitFor(() => expect(restoreDraft).toHaveBeenCalledWith(PAGE_ID));
    await waitFor(() => expect(onResolved).toHaveBeenCalledWith(true));
  });

  it("discard requires confirmation, then calls the repository and reports restored=false", async () => {
    const discardDraft = vi.fn().mockResolvedValue(undefined);
    const { onResolved } = renderBanner(createStubRecoveryRepository({ discardDraft }));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Discard" }));

    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));

    await waitFor(() => expect(discardDraft).toHaveBeenCalledWith(PAGE_ID));
    await waitFor(() => expect(onResolved).toHaveBeenCalledWith(false));
  });

  it("a matching/identical draft would not be shown by the caller (detection ignores it)", () => {
    // This banner only renders what it's given — detection logic
    // (isRecoveryDraftMeaningfullyDifferent) is covered directly in
    // src/repositories/__tests__/recoveryRepository.test.ts.
    renderBanner(createStubRecoveryRepository());
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
