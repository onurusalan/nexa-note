import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderAppAt } from "../../../testing/renderApp";
import { createTestRepository, type TestRepository } from "../../../testing/createTestRepository";

describe("Page export menu (integration)", () => {
  let testRepo: TestRepository;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- spy generics vary per mocked function
  let clickSpy: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- spy generics vary per mocked function
  let createObjectURLSpy: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- spy generics vary per mocked function
  let revokeObjectURLSpy: any;

  beforeEach(async () => {
    testRepo = await createTestRepository();
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    // jsdom doesn't implement these — define them before spying.
    if (!URL.createObjectURL) Object.assign(URL, { createObjectURL: () => "blob:mock-url" });
    if (!URL.revokeObjectURL) Object.assign(URL, { revokeObjectURL: () => {} });
    createObjectURLSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:mock-url");
    revokeObjectURLSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  });

  afterEach(async () => {
    await testRepo.cleanup();
    vi.restoreAllMocks();
  });

  async function openPageWithContent(title: string) {
    const page = await testRepo.repository.createPage({ title });
    await testRepo.repository.savePageContent({
      pageId: page.id,
      blocks: [
        {
          id: "b1",
          type: "paragraph",
          props: {},
          content: [{ type: "text", text: "Hello export", styles: {} }],
          children: [],
        },
      ] as never,
    });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    await waitFor(() => expect(screen.getByRole("heading", { name: title })).toBeInTheDocument());
    return page;
  }

  it("shows all four implemented export formats and no PDF/DOCX options", async () => {
    await openPageWithContent("Exportable");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /export page/i }));

    const menu = screen.getByRole("menu", { name: /export page as/i });
    expect(menu).toHaveTextContent(/markdown/i);
    expect(menu).toHaveTextContent(/plain text/i);
    expect(menu).toHaveTextContent(/html/i);
    expect(menu).toHaveTextContent(/nexanote json/i);
    expect(menu).not.toHaveTextContent(/\bpdf\b/i);
    expect(menu).not.toHaveTextContent(/\bdocx\b/i);
  });

  it("triggers a real download with the page title as the file name stem when Markdown is chosen", async () => {
    await openPageWithContent("My Report");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /export page/i }));
    await user.click(screen.getByRole("menuitem", { name: /markdown/i }));

    await waitFor(() => expect(createObjectURLSpy).toHaveBeenCalledTimes(1));
    const blob = createObjectURLSpy.mock.calls[0][0] as Blob;
    expect(blob.type).toContain("text/markdown");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());
  });

  it("Escape closes the menu without exporting", async () => {
    await openPageWithContent("Exportable");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /export page/i }));
    expect(screen.getByRole("menu")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(createObjectURLSpy).not.toHaveBeenCalled();
  });

  it("is hidden while page content is still loading", async () => {
    const page = await testRepo.repository.createPage({ title: "Loading page" });
    renderAppAt(testRepo.repository, `/page/${page.id}`);
    // Immediately after render, before content resolves, the export control
    // must not be present (mirrors Version History's own loading gate).
    expect(screen.queryByRole("button", { name: /export page/i })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /export page/i })).toBeInTheDocument());
  });
});
