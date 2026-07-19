import { describe, expect, it } from "vitest";
import { parsePageLink } from "../pageLink";

describe("parsePageLink", () => {
  it("extracts the page id from a valid nexanote page link", () => {
    expect(parsePageLink("nexanote://page/11111111-1111-4111-8111-111111111111")).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
  });

  it("returns null for null/undefined/empty input", () => {
    expect(parsePageLink(null)).toBeNull();
    expect(parsePageLink(undefined)).toBeNull();
    expect(parsePageLink("")).toBeNull();
  });

  it("returns null for a real external URL — never opened automatically", () => {
    expect(parsePageLink("https://example.com")).toBeNull();
  });

  it("returns null for unsafe schemes", () => {
    expect(parsePageLink("javascript:alert(1)")).toBeNull();
    expect(parsePageLink("file:///etc/passwd")).toBeNull();
  });

  it("returns null for a malformed nexanote URI", () => {
    expect(parsePageLink("nexanote://page/")).toBeNull();
    expect(parsePageLink("nexanote://attachment/abc")).toBeNull();
    expect(parsePageLink("nexanote:page/abc")).toBeNull();
  });
});
