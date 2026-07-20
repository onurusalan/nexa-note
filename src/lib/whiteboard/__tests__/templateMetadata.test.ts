import { describe, expect, it } from "vitest";
import {
  isTemplateElement,
  readTemplateMetadata,
  tagWithTemplateMetadata,
  TEMPLATE_METADATA_VERSION,
  type ExcalidrawLikeElement,
} from "../templateMetadata";

function el(overrides: Partial<ExcalidrawLikeElement> = {}): ExcalidrawLikeElement {
  return { id: "e1", ...overrides };
}

describe("tagWithTemplateMetadata / readTemplateMetadata", () => {
  it("round-trips a real shape metadata object", () => {
    const tagged = tagWithTemplateMetadata(el(), {
      version: 1,
      role: "shape",
      originalColorFamily: "blue",
      shapePreset: "primaryCard",
    });
    const read = readTemplateMetadata(tagged);
    expect(read).toEqual({
      version: 1,
      role: "shape",
      originalColorFamily: "blue",
      shapePreset: "primaryCard",
      connectorPreset: undefined,
      typographyKey: undefined,
      colorRole: undefined,
    });
  });

  it("preserves any other customData the element already carried", () => {
    const tagged = tagWithTemplateMetadata(el({ customData: { someOtherApp: { flag: true } } }), {
      version: 1,
      role: "shape",
      originalColorFamily: "green",
    });
    expect(tagged.customData?.someOtherApp).toEqual({ flag: true });
    expect(readTemplateMetadata(tagged)?.originalColorFamily).toBe("green");
  });

  it("isTemplateElement is true only after tagging", () => {
    const untagged = el();
    expect(isTemplateElement(untagged)).toBe(false);
    const tagged = tagWithTemplateMetadata(untagged, { version: 1, role: "text", originalColorFamily: "gray" });
    expect(isTemplateElement(tagged)).toBe(true);
  });
});

describe("readTemplateMetadata — safety against untrusted/older data", () => {
  it("returns null when there is no customData at all", () => {
    expect(readTemplateMetadata(el())).toBeNull();
  });

  it("returns null for a hand-drawn board element with unrelated customData", () => {
    expect(readTemplateMetadata(el({ customData: { somethingElse: true } }))).toBeNull();
  });

  it("returns null for a future/incompatible metadata version, never guesses", () => {
    const el2 = el({ customData: { nexanote: { version: 999, role: "shape", originalColorFamily: "blue" } } });
    expect(readTemplateMetadata(el2)).toBeNull();
  });

  it("returns null for an invalid role", () => {
    const el2 = el({ customData: { nexanote: { version: 1, role: "not-a-role", originalColorFamily: "blue" } } });
    expect(readTemplateMetadata(el2)).toBeNull();
  });

  it("returns null for an invalid color family", () => {
    const el2 = el({ customData: { nexanote: { version: 1, role: "shape", originalColorFamily: "chartreuse" } } });
    expect(readTemplateMetadata(el2)).toBeNull();
  });

  it("returns null when customData.nexanote is not an object", () => {
    const el2 = el({ customData: { nexanote: "not an object" } });
    expect(readTemplateMetadata(el2)).toBeNull();
  });

  it("never throws on a malformed element", () => {
    expect(() => readTemplateMetadata({})).not.toThrow();
    expect(() => readTemplateMetadata(el({ customData: null as unknown as Record<string, unknown> }))).not.toThrow();
  });
});

describe("TEMPLATE_METADATA_VERSION", () => {
  it("is the stable version constant used by tagging", () => {
    expect(TEMPLATE_METADATA_VERSION).toBe(1);
  });
});
