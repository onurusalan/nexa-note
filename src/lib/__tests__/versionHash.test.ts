import { describe, expect, it } from "vitest";
import { computeVersionHash } from "../versionHash";

describe("computeVersionHash", () => {
  it("is deterministic for identical inputs", async () => {
    const a = await computeVersionHash("Title", "[\"a\"]", 1);
    const b = await computeVersionHash("Title", "[\"a\"]", 1);
    expect(a).toBe(b);
  });

  it("produces a 64-character lowercase hex SHA-256 digest", async () => {
    const hash = await computeVersionHash("Title", "[]", 1);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs when the title changes", async () => {
    const a = await computeVersionHash("Title A", "[]", 1);
    const b = await computeVersionHash("Title B", "[]", 1);
    expect(a).not.toBe(b);
  });

  it("differs when the content JSON changes", async () => {
    const a = await computeVersionHash("Title", "[\"a\"]", 1);
    const b = await computeVersionHash("Title", "[\"b\"]", 1);
    expect(a).not.toBe(b);
  });

  it("differs when the schema version changes", async () => {
    const a = await computeVersionHash("Title", "[]", 1);
    const b = await computeVersionHash("Title", "[]", 2);
    expect(a).not.toBe(b);
  });

  it("does not conflate a boundary shift between title and content", async () => {
    // Without a delimiter-safe canonical form, "ab"+"c" could collide with
    // "a"+"bc". JSON.stringify's quoting makes this safe — verify it.
    const a = await computeVersionHash("ab", "c", 1);
    const b = await computeVersionHash("a", "bc", 1);
    expect(a).not.toBe(b);
  });
});
