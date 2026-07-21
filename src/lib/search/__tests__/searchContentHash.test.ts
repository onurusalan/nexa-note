import { describe, expect, test } from "vitest";
import { computeSearchDocumentHash } from "../searchContentHash";

function input(overrides: Partial<Parameters<typeof computeSearchDocumentHash>[0]> = {}) {
  return {
    entityType: "page" as const,
    title: "Hello",
    body: "Some body text",
    metadataText: "",
    ...overrides,
  };
}

describe("computeSearchDocumentHash", () => {
  test("same content produces the same hash", async () => {
    const a = await computeSearchDocumentHash(input());
    const b = await computeSearchDocumentHash(input());
    expect(a).toBe(b);
  });

  test("a title change produces a different hash", async () => {
    const a = await computeSearchDocumentHash(input({ title: "Hello" }));
    const b = await computeSearchDocumentHash(input({ title: "Goodbye" }));
    expect(a).not.toBe(b);
  });

  test("a body change produces a different hash", async () => {
    const a = await computeSearchDocumentHash(input({ body: "one" }));
    const b = await computeSearchDocumentHash(input({ body: "two" }));
    expect(a).not.toBe(b);
  });

  test("a metadataText change produces a different hash", async () => {
    const a = await computeSearchDocumentHash(input({ metadataText: "one" }));
    const b = await computeSearchDocumentHash(input({ metadataText: "two" }));
    expect(a).not.toBe(b);
  });

  test("entity type is namespaced into the hash", async () => {
    const a = await computeSearchDocumentHash(input({ entityType: "page" }));
    const b = await computeSearchDocumentHash(input({ entityType: "whiteboard" }));
    expect(a).not.toBe(b);
  });

  test("is stable and deterministic across repeated calls", async () => {
    const hashes = await Promise.all([input(), input(), input()].map((i) => computeSearchDocumentHash(i)));
    expect(new Set(hashes).size).toBe(1);
  });

  test("Unicode/Turkish content hashes deterministically", async () => {
    const a = await computeSearchDocumentHash(input({ body: "müşteri yanıtı çok başarılı" }));
    const b = await computeSearchDocumentHash(input({ body: "müşteri yanıtı çok başarılı" }));
    expect(a).toBe(b);
  });

  test("produces a 64-character lowercase hex SHA-256 digest", async () => {
    const hash = await computeSearchDocumentHash(input());
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
