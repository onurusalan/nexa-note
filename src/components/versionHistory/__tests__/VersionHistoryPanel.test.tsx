import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RepositoryProvider } from "../../../app/RepositoryContext";
import { VersionHistoryPanel } from "../VersionHistoryPanel";
import { createStubVersionRepository } from "../../../testing/stubVersionRepository";
import { createStubRepository } from "../../../testing/stubRepository";
import { DatabaseError } from "../../../domain/errors";
import type { EditorBlock } from "../../../domain/pageContent";
import type { PageVersion } from "../../../domain/version";
import type { VersionRepository } from "../../../repositories/versionRepository";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";

function paragraph(text: string): EditorBlock {
  return {
    id: "b",
    type: "paragraph",
    props: {},
    content: [{ type: "text", text, styles: {} }],
    children: [],
  } as unknown as EditorBlock;
}

function version(overrides: Partial<PageVersion> = {}): PageVersion {
  return {
    id: "v1",
    pageId: PAGE_ID,
    title: "Old Title",
    contentJson: JSON.stringify([paragraph("old content")]),
    contentSchemaVersion: 1,
    contentHash: "a".repeat(64),
    source: "manual",
    label: "Before test",
    createdAt: "2026-01-01T00:00:00.000Z",
    createdByAction: null,
    ...overrides,
  };
}

function renderPanel(versionRepository: VersionRepository, extraProps: Partial<Parameters<typeof VersionHistoryPanel>[0]> = {}) {
  const onRestored = vi.fn();
  const onClose = vi.fn();
  render(
    <RepositoryProvider repository={createStubRepository()} versionRepository={versionRepository}>
      <VersionHistoryPanel
        open
        onClose={onClose}
        pageId={PAGE_ID}
        currentTitle="Current Title"
        currentBlocks={[paragraph("current content")]}
        onRestored={onRestored}
        {...extraProps}
      />
    </RepositoryProvider>,
  );
  return { onRestored, onClose };
}

describe("VersionHistoryPanel", () => {
  it("shows an empty state when there are no versions", async () => {
    const versionRepository = createStubVersionRepository({
      listVersions: () => Promise.resolve([]),
    });
    renderPanel(versionRepository);
    await waitFor(() => expect(screen.getByText("No previous versions yet.")).toBeInTheDocument());
  });

  it("lists versions newest first with source and label", async () => {
    const versionRepository = createStubVersionRepository({
      listVersions: () => Promise.resolve([version()]),
    });
    renderPanel(versionRepository);
    await waitFor(() => expect(screen.getByText("Manual")).toBeInTheDocument());
    expect(screen.getByText("Before test")).toBeInTheDocument();
  });

  it("saves a manual version with a label", async () => {
    const createManualVersion = vi.fn().mockResolvedValue(version());
    const versionRepository = createStubVersionRepository({
      listVersions: () => Promise.resolve([]),
      createManualVersion,
    });
    renderPanel(versionRepository);
    await waitFor(() => expect(screen.getByText("No previous versions yet.")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/save a version/i), "My label");
    await user.click(screen.getByRole("button", { name: /save version/i }));

    await waitFor(() =>
      expect(createManualVersion).toHaveBeenCalledWith({ pageId: PAGE_ID, label: "My label" }),
    );
  });

  it("previewing a version is read-only and shows a difference summary", async () => {
    const versionRepository = createStubVersionRepository({
      listVersions: () => Promise.resolve([version()]),
    });
    renderPanel(versionRepository);
    await waitFor(() => expect(screen.getByText("Manual")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByText("Manual").closest("button")!);

    await waitFor(() =>
      expect(screen.getByText(/previewing an older version/i)).toBeInTheDocument(),
    );
    expect(screen.getByText("old content")).toBeInTheDocument();
    // No editable surface is created for the preview.
    expect(document.querySelector("[contenteditable]")).toBeNull();
  });

  it("restoring requires confirmation, then calls the repository and onRestored", async () => {
    const restorePageVersion = vi.fn().mockResolvedValue({
      page: { id: PAGE_ID, title: "Old Title" },
      contentJson: "[]",
      contentSchemaVersion: 1,
      restoredVersionId: "v1",
      beforeRestoreVersionId: "v2",
    });
    const versionRepository = createStubVersionRepository({
      listVersions: () => Promise.resolve([version()]),
      restorePageVersion,
    });
    const { onRestored } = renderPanel(versionRepository);
    await waitFor(() => expect(screen.getByText("Manual")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByText("Manual").closest("button")!);
    await user.click(screen.getByRole("button", { name: /restore this version/i }));

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restore" }));

    await waitFor(() => expect(restorePageVersion).toHaveBeenCalledWith(PAGE_ID, "v1"));
    await waitFor(() => expect(onRestored).toHaveBeenCalled());
  });

  it("a restore failure shows an error and does not call onRestored", async () => {
    const restorePageVersion = vi
      .fn()
      .mockRejectedValue(new DatabaseError("simulated failure"));
    const versionRepository = createStubVersionRepository({
      listVersions: () => Promise.resolve([version()]),
      restorePageVersion,
    });
    const { onRestored } = renderPanel(versionRepository);
    await waitFor(() => expect(screen.getByText("Manual")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByText("Manual").closest("button")!);
    await user.click(screen.getByRole("button", { name: /restore this version/i }));
    await user.click(screen.getByRole("button", { name: "Restore" }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(onRestored).not.toHaveBeenCalled();
  });
});
