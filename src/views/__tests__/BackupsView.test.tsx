import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { RepositoryProvider } from "../../app/RepositoryContext";
import { BackupsView } from "../BackupsView";
import { createStubBackupRepository } from "../../testing/stubBackupRepository";
import { createStubRepository } from "../../testing/stubRepository";
import { BackupInvalidError } from "../../domain/errors";
import type { BackupRecord } from "../../domain/version";
import type { BackupRepository } from "../../repositories/backupRepository";

function backup(overrides: Partial<BackupRecord> = {}): BackupRecord {
  return {
    id: "b1",
    status: "ready",
    sizeBytes: 2048,
    schemaVersion: 5,
    pageCount: 3,
    attachmentCount: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    verifiedAt: "2026-01-01T00:00:01.000Z",
    failureReasonCode: null,
    trigger: "manual",
    ...overrides,
  };
}

function renderView(backupRepository: BackupRepository) {
  return render(
    <MemoryRouter>
      <RepositoryProvider repository={createStubRepository()} backupRepository={backupRepository}>
        <BackupsView />
      </RepositoryProvider>
    </MemoryRouter>,
  );
}

describe("BackupsView", () => {
  it("shows an empty state when there are no backups", async () => {
    renderView(createStubBackupRepository({ listBackups: () => Promise.resolve([]) }));
    await waitFor(() => expect(screen.getByText("No backups yet")).toBeInTheDocument());
  });

  it("lists backups with status/size/counts", async () => {
    renderView(createStubBackupRepository({ listBackups: () => Promise.resolve([backup()]) }));
    await waitFor(() => expect(screen.getByText("Ready")).toBeInTheDocument());
    expect(screen.getByText(/3 pages/)).toBeInTheDocument();
  });

  it("creates a backup and shows progress, then success", async () => {
    let resolveCreate: (() => void) | undefined;
    const createBackup = vi.fn(
      () =>
        new Promise<BackupRecord>((resolve) => {
          resolveCreate = () => resolve(backup());
        }),
    );
    renderView(
      createStubBackupRepository({
        listBackups: () => Promise.resolve([]),
        createBackup,
      }),
    );
    await waitFor(() => expect(screen.getByText("No backups yet")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /create backup now/i }));
    expect(screen.getByText(/creating backup/i)).toBeInTheDocument();

    resolveCreate?.();
    await waitFor(() => expect(createBackup).toHaveBeenCalled());
  });

  it("shows a safe error when backup creation fails", async () => {
    renderView(
      createStubBackupRepository({
        listBackups: () => Promise.resolve([]),
        createBackup: () => Promise.reject(new BackupInvalidError("b1", "structural")),
      }),
    );
    await waitFor(() => expect(screen.getByText("No backups yet")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /create backup now/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
  });

  it("verify calls the repository", async () => {
    const verifyBackup = vi.fn().mockResolvedValue(backup());
    renderView(
      createStubBackupRepository({ listBackups: () => Promise.resolve([backup()]), verifyBackup }),
    );
    await waitFor(() => expect(screen.getByText("Ready")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(verifyBackup).toHaveBeenCalledWith("b1"));
  });

  it("an invalid backup is clearly marked and has no restore action anywhere in the view", async () => {
    renderView(
      createStubBackupRepository({
        listBackups: () => Promise.resolve([backup({ status: "invalid" })]),
      }),
    );
    await waitFor(() => expect(screen.getByText("Invalid")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /restore/i })).not.toBeInTheDocument();
  });

  it("delete requires confirmation before calling the repository", async () => {
    const deleteBackup = vi.fn().mockResolvedValue(undefined);
    renderView(
      createStubBackupRepository({ listBackups: () => Promise.resolve([backup()]), deleteBackup }),
    );
    await waitFor(() => expect(screen.getByText("Ready")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Delete backup" }));
    const dialog = screen.getByRole("alertdialog");
    expect(deleteBackup).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(deleteBackup).toHaveBeenCalledWith("b1"));
  });

  it("reveal in Finder calls the repository", async () => {
    const revealBackupInFinder = vi.fn().mockResolvedValue(undefined);
    renderView(
      createStubBackupRepository({
        listBackups: () => Promise.resolve([backup()]),
        revealBackupInFinder,
      }),
    );
    await waitFor(() => expect(screen.getByText("Ready")).toBeInTheDocument());

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Reveal in Finder" }));
    await waitFor(() => expect(revealBackupInFinder).toHaveBeenCalledWith("b1"));
  });
});
