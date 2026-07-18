import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logDevError, toUserMessage } from "../errorMessages";
import {
  AppError,
  DatabaseError,
  FileTooLargeError,
  InvalidPdfError,
  PageNotFoundError,
  PdfIncorrectPasswordError,
  PdfPasswordRequiredError,
  PdfTooLargeError,
  UnsupportedFileTypeError,
} from "../../domain/errors";

describe("toUserMessage", () => {
  it("never includes the underlying cause text for a wrapped DatabaseError", () => {
    const error = new DatabaseError("Unexpected database error", {
      cause: new Error("sql:allow-execute not allowed by capability"),
    });
    const message = toUserMessage(error);
    expect(message).not.toMatch(/allow-execute|capability/i);
  });

  it("maps a plain Error to a generic safe message", () => {
    expect(toUserMessage(new Error("SQLITE_CANTOPEN at /Users/x/secret"))).toBe(
      "Something went wrong. Please try again.",
    );
  });

  it("maps InvalidPdfError to a safe PDF-specific message", () => {
    expect(toUserMessage(new InvalidPdfError("bad signature"))).toBe(
      "This PDF could not be opened.",
    );
  });

  it("maps PdfTooLargeError to a safe size message without exposing raw byte counts as internals", () => {
    expect(toUserMessage(new PdfTooLargeError(999, 100))).toBe("This PDF is too large.");
  });

  it("maps PdfPasswordRequiredError to the password-protected message", () => {
    expect(toUserMessage(new PdfPasswordRequiredError())).toBe("This PDF is password protected.");
  });

  it("maps PdfIncorrectPasswordError to a safe retry message", () => {
    expect(toUserMessage(new PdfIncorrectPasswordError())).toBe("Incorrect password.");
  });

  it("maps UnsupportedFileTypeError to a safe message", () => {
    expect(toUserMessage(new UnsupportedFileTypeError("not on the allow-list"))).toBe(
      "This file type is not supported.",
    );
  });

  it("maps FileTooLargeError to a safe message", () => {
    expect(toUserMessage(new FileTooLargeError(999, 100))).toBe("This file is too large.");
  });
});

describe("logDevError", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("classifies a capability/permission-flavored cause as database_permission_error", () => {
    const error = new DatabaseError("Unexpected database error", {
      cause: new Error("execute not allowed: missing capability sql:allow-execute"),
    });
    logDevError("useCreatePage", error);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = errorSpy.mock.calls[0][0] as string;
    expect(logged).toContain("operation=useCreatePage");
    expect(logged).toContain("category=database_permission_error");
    expect(logged).toContain("code=DATABASE_ERROR");
  });

  it("classifies an ordinary database failure as database_error, not permission-related", () => {
    const error = new DatabaseError("Unexpected database error", {
      cause: new Error("SQLITE_CONSTRAINT: UNIQUE constraint failed"),
    });
    logDevError("useCreatePage", error);

    const logged = errorSpy.mock.calls[0][0] as string;
    expect(logged).toContain("category=database_error");
    expect(logged).not.toContain("permission");
  });

  it("includes the operation name for a non-database AppError", () => {
    logDevError("usePage", new PageNotFoundError("11111111-1111-4111-8111-111111111111"));

    const logged = errorSpy.mock.calls[0][0] as string;
    expect(logged).toContain("operation=usePage");
    expect(logged).toContain("category=page_not_found");
  });

  it("handles a plain Error without a cause", () => {
    logDevError("useFavoriteToggle", new Error("boom"));
    const logged = errorSpy.mock.calls[0][0] as string;
    expect(logged).toContain("operation=useFavoriteToggle");
    expect(logged).toContain("category=unexpected_error");
  });

  it("handles a non-Error thrown value without crashing", () => {
    expect(() => logDevError("useTrashPage", "not an error object")).not.toThrow();
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("base AppError without a specific subclass still logs a category", () => {
    logDevError("useRenamePage", new AppError("VALIDATION_FAILED", "bad input"));
    const logged = errorSpy.mock.calls[0][0] as string;
    expect(logged).toContain("category=validation_failed");
  });
});
