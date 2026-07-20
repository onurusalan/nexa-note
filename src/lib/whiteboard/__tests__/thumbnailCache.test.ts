import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const renderSceneThumbnailFromJson = vi.fn();
vi.mock("../sceneThumbnail", () => ({
  renderSceneThumbnailFromJson: (...args: unknown[]) => renderSceneThumbnailFromJson(...args),
}));

import { __resetThumbnailCacheForTests, bumpThumbnailGeneration, computeThumbnailCacheKey, getCachedThumbnail } from "../thumbnailCache";

describe("thumbnailCache", () => {
  beforeEach(() => {
    __resetThumbnailCacheForTests();
    renderSceneThumbnailFromJson.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("computeThumbnailCacheKey is deterministic for the same template id and scene", async () => {
    const key1 = await computeThumbnailCacheKey("kanban-board", '{"elements":[]}');
    const key2 = await computeThumbnailCacheKey("kanban-board", '{"elements":[]}');
    expect(key1).toBe(key2);
  });

  it("computeThumbnailCacheKey differs when the scene content differs", async () => {
    const key1 = await computeThumbnailCacheKey("kanban-board", '{"elements":[]}');
    const key2 = await computeThumbnailCacheKey("kanban-board", '{"elements":[{}]}');
    expect(key1).not.toBe(key2);
  });

  it("renders once and caches the result for repeated calls with the same key", async () => {
    renderSceneThumbnailFromJson.mockResolvedValue("data:image/png;base64,AAA");
    const first = await getCachedThumbnail("kanban-board", '{"elements":[]}', 320);
    const second = await getCachedThumbnail("kanban-board", '{"elements":[]}', 320);
    expect(first).toBe("data:image/png;base64,AAA");
    expect(second).toBe("data:image/png;base64,AAA");
    expect(renderSceneThumbnailFromJson).toHaveBeenCalledTimes(1);
  });

  it("dedupes concurrent requests for the same key into one render", async () => {
    let resolveRender!: (value: string) => void;
    renderSceneThumbnailFromJson.mockReturnValue(
      new Promise((resolve) => {
        resolveRender = resolve;
      }),
    );
    const p1 = getCachedThumbnail("kanban-board", '{"elements":[]}', 320);
    const p2 = getCachedThumbnail("kanban-board", '{"elements":[]}', 320);
    resolveRender("data:image/png;base64,BBB");
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe("data:image/png;base64,BBB");
    expect(r2).toBe("data:image/png;base64,BBB");
    expect(renderSceneThumbnailFromJson).toHaveBeenCalledTimes(1);
  });

  it("renders separately for different template ids or different scene content", async () => {
    renderSceneThumbnailFromJson.mockResolvedValue("data:image/png;base64,AAA");
    await getCachedThumbnail("kanban-board", '{"elements":[]}', 320);
    await getCachedThumbnail("flowchart-starter", '{"elements":[]}', 320);
    expect(renderSceneThumbnailFromJson).toHaveBeenCalledTimes(2);
  });

  it("caches a real null result (empty scene) instead of re-rendering every time", async () => {
    renderSceneThumbnailFromJson.mockResolvedValue(null);
    const first = await getCachedThumbnail("empty-template", '{"elements":[]}', 320);
    const second = await getCachedThumbnail("empty-template", '{"elements":[]}', 320);
    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(renderSceneThumbnailFromJson).toHaveBeenCalledTimes(1);
  });

  it("a bumped generation prevents a slow, now-stale render from populating the cache", async () => {
    let resolveRender!: (value: string) => void;
    renderSceneThumbnailFromJson.mockReturnValue(
      new Promise((resolve) => {
        resolveRender = resolve;
      }),
    );
    const pending = getCachedThumbnail("kanban-board", '{"elements":[]}', 320);
    bumpThumbnailGeneration();
    resolveRender("data:image/png;base64,STALE");
    await pending;

    // A fresh request after the stale one resolved should render again,
    // not reuse the (never-cached) stale result.
    renderSceneThumbnailFromJson.mockResolvedValue("data:image/png;base64,FRESH");
    const fresh = await getCachedThumbnail("kanban-board", '{"elements":[]}', 320);
    expect(fresh).toBe("data:image/png;base64,FRESH");
  });
});
