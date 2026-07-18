import { describe, expect, it } from "vitest";
import { createAttachmentUri, isAttachmentUri, parseAttachmentUri } from "../attachmentUri";
import { InvalidAttachmentUriError } from "../../domain/errors";

const VALID_UUID = "a3f1c2d4-5678-4abc-9def-0123456789ab";

describe("attachmentUri", () => {
  it("creates a URI from a valid UUID", () => {
    expect(createAttachmentUri(VALID_UUID)).toBe(`nexanote://attachment/${VALID_UUID}`);
  });

  it("lowercases the UUID when creating a URI", () => {
    expect(createAttachmentUri(VALID_UUID.toUpperCase())).toBe(
      `nexanote://attachment/${VALID_UUID}`,
    );
  });

  it("rejects an invalid UUID when creating a URI", () => {
    expect(() => createAttachmentUri("not-a-uuid")).toThrow(InvalidAttachmentUriError);
  });

  it("parses a valid URI back to its UUID", () => {
    const uri = createAttachmentUri(VALID_UUID);
    expect(parseAttachmentUri(uri)).toBe(VALID_UUID);
  });

  it("round-trips the id through create then parse", () => {
    expect(parseAttachmentUri(createAttachmentUri(VALID_UUID))).toBe(VALID_UUID);
  });

  it("rejects a malformed UUID inside an otherwise correct URI", () => {
    expect(parseAttachmentUri("nexanote://attachment/not-a-uuid")).toBeNull();
  });

  it("rejects extra path components", () => {
    expect(parseAttachmentUri(`nexanote://attachment/${VALID_UUID}/extra`)).toBeNull();
  });

  it("rejects query parameters", () => {
    expect(parseAttachmentUri(`nexanote://attachment/${VALID_UUID}?x=1`)).toBeNull();
  });

  it("rejects fragments", () => {
    expect(parseAttachmentUri(`nexanote://attachment/${VALID_UUID}#frag`)).toBeNull();
  });

  it("rejects path traversal strings", () => {
    expect(parseAttachmentUri("nexanote://attachment/../../etc/passwd")).toBeNull();
  });

  it.each(["file", "http", "https", "data", "blob", "javascript"])(
    "rejects %s scheme values",
    (scheme) => {
      expect(parseAttachmentUri(`${scheme}://something/${VALID_UUID}`)).toBeNull();
    },
  );

  it("rejects an empty id", () => {
    expect(parseAttachmentUri("nexanote://attachment/")).toBeNull();
  });

  it("rejects a non-string value", () => {
    expect(parseAttachmentUri(undefined as unknown as string)).toBeNull();
  });

  describe("isAttachmentUri", () => {
    it("returns true for a valid URI", () => {
      expect(isAttachmentUri(createAttachmentUri(VALID_UUID))).toBe(true);
    });

    it("returns false for an invalid URI", () => {
      expect(isAttachmentUri("https://example.com/image.png")).toBe(false);
    });

    it("returns false for a non-string value", () => {
      expect(isAttachmentUri(42)).toBe(false);
    });
  });
});
