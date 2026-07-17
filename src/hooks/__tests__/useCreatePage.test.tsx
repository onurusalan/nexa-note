import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { RepositoryProvider } from "../../app/RepositoryContext";
import { useCreatePage } from "../useCreatePage";
import { useDataVersionStore } from "../../state/dataVersionStore";
import { createStubRepository } from "../../testing/stubRepository";
import { createTestRepository, type TestRepository } from "../../testing/createTestRepository";
import type { Page } from "../../domain/page";

function wrapper(repository: TestRepository["repository"]) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <RepositoryProvider repository={repository}>{children}</RepositoryProvider>;
  };
}

describe("useCreatePage", () => {
  let testRepo: TestRepository;

  beforeEach(async () => {
    testRepo = await createTestRepository();
    useDataVersionStore.setState({ pagesVersion: 0, recentVersion: 0 });
  });

  afterEach(async () => {
    await testRepo.cleanup();
  });

  it("creates a root page with the default title", async () => {
    const { result } = renderHook(() => useCreatePage(), { wrapper: wrapper(testRepo.repository) });

    let created: Page | undefined;
    await act(async () => {
      created = await result.current.createRootPage();
    });

    expect(created?.title).toBe("Untitled");
    expect(created?.parentId).toBeNull();
  });

  it("bumps pagesVersion on success so the tree refreshes", async () => {
    const { result } = renderHook(() => useCreatePage(), { wrapper: wrapper(testRepo.repository) });
    const before = useDataVersionStore.getState().pagesVersion;

    await act(async () => {
      await result.current.createRootPage();
    });

    expect(useDataVersionStore.getState().pagesVersion).toBe(before + 1);
  });

  it("guards against duplicate concurrent submissions", async () => {
    let resolveCreate!: (page: Page) => void;
    const repository = createStubRepository({
      createPage: () =>
        new Promise<Page>((resolve) => {
          resolveCreate = resolve;
        }),
    });
    const { result } = renderHook(() => useCreatePage(), { wrapper: wrapper(repository) });

    let firstCall: Promise<Page | undefined>;
    let secondCall: Promise<Page | undefined>;
    act(() => {
      firstCall = result.current.createRootPage();
      secondCall = result.current.createRootPage(); // fired while the first is still in flight
    });

    const fakePage: Page = {
      id: "11111111-1111-4111-8111-111111111111",
      parentId: null,
      title: "Untitled",
      icon: null,
      position: 0,
      isTrashed: false,
      trashedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await act(async () => {
      resolveCreate(fakePage);
      await Promise.all([firstCall, secondCall]);
    });

    expect(await secondCall!).toBeUndefined(); // the concurrent second call was dropped
    expect(await firstCall!).toEqual(fakePage);
  });

  it("displays creation failure safely without throwing", async () => {
    const repository = createStubRepository({
      createPage: () => Promise.reject(new Error("SQLITE_CONSTRAINT: some internal detail")),
    });
    const { result } = renderHook(() => useCreatePage(), { wrapper: wrapper(repository) });

    let created: Page | undefined;
    await act(async () => {
      created = await result.current.createRootPage();
    });

    expect(created).toBeUndefined();
    await waitFor(() => expect(result.current.error).toBe("Something went wrong. Please try again."));
    expect(result.current.error).not.toContain("SQLITE_CONSTRAINT");
  });
});
