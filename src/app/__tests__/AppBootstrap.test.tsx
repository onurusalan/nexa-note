import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { RepositoryProvider } from "../RepositoryContext";
import { AppBootstrap } from "../AppBootstrap";

const getDbMock = vi.fn();

vi.mock("../../db/client", () => ({
  getDb: () => getDbMock(),
}));

function renderBootstrap() {
  return render(
    <RepositoryProvider>
      <AppBootstrap>
        <div>App content</div>
      </AppBootstrap>
    </RepositoryProvider>,
  );
}

describe("AppBootstrap", () => {
  beforeEach(() => {
    getDbMock.mockReset();
  });

  it("displays an initializing state before getDb resolves", () => {
    getDbMock.mockReturnValue(new Promise(() => {})); // never resolves
    renderBootstrap();
    expect(screen.getByRole("status")).toHaveTextContent(/initializing/i);
  });

  it("does not render app content (and therefore never queries pages) before the repository is ready", () => {
    getDbMock.mockReturnValue(new Promise(() => {}));
    render(
      <RepositoryProvider>
        <AppBootstrap>
          <div>App content</div>
        </AppBootstrap>
      </RepositoryProvider>,
    );
    expect(screen.queryByText("App content")).not.toBeInTheDocument();
  });

  it("renders the application after successful initialization", async () => {
    getDbMock.mockResolvedValue({} as never);
    renderBootstrap();
    await waitFor(() => expect(screen.getByText("App content")).toBeInTheDocument());
  });

  it("displays a safe error state after initialization failure, without leaking raw error internals", async () => {
    getDbMock.mockRejectedValue(
      new Error("SQLITE_CANTOPEN: unable to open database file at /Users/example/secret/nexanote.db"),
    );
    renderBootstrap();

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.queryByText(/SQLITE_CANTOPEN/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\/Users\//)).not.toBeInTheDocument();
    expect(screen.queryByText("App content")).not.toBeInTheDocument();
  });
});
