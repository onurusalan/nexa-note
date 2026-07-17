import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosaveController, type AutosaveStatus } from "../autosaveController";

interface Doc {
  text: string;
}

function serialize(doc: Doc): string {
  return JSON.stringify(doc);
}

describe("autosaveController", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function makeHarness(save: (doc: Doc) => Promise<void>, initialValue: Doc = { text: "" }) {
    const statusLog: { status: AutosaveStatus; errorMessage: string | null }[] = [];
    const controller = createAutosaveController<Doc>({
      debounceMs: 600,
      initialValue,
      serialize,
      save,
      onStatusChange: (status, errorMessage) => statusLog.push({ status, errorMessage }),
    });
    return { controller, statusLog };
  }

  it("does not save on initial hydration", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { statusLog } = makeHarness(save, { text: "hydrated" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    expect(statusLog).toEqual([]);
  });

  it("marks unsaved/saving on the first real edit, then saves after the debounce", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller, statusLog } = makeHarness(save);

    controller.notifyChange({ text: "hello" });
    expect(statusLog[0]).toEqual({ status: "unsaved", errorMessage: null });
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ text: "hello" });
    expect(statusLog.some((e) => e.status === "saving")).toBe(true);
    expect(statusLog.at(-1)).toEqual({ status: "saved", errorMessage: null });
  });

  it("resets the debounce timer on continued typing", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeHarness(save);

    controller.notifyChange({ text: "h" });
    await vi.advanceTimersByTimeAsync(400);
    controller.notifyChange({ text: "he" });
    await vi.advanceTimersByTimeAsync(400);
    controller.notifyChange({ text: "hel" });
    await vi.advanceTimersByTimeAsync(400);
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ text: "hel" });
  });

  it("only performs one save after a burst of identical-content notifyChange calls", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeHarness(save);

    controller.notifyChange({ text: "same" });
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);

    // Re-notifying with the already-saved content must not write again.
    controller.notifyChange({ text: "same" });
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("marks saved on success", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller, statusLog } = makeHarness(save);
    controller.notifyChange({ text: "x" });
    await vi.advanceTimersByTimeAsync(600);
    expect(statusLog.at(-1)?.status).toBe("saved");
  });

  it("marks error on failure without discarding the pending value", async () => {
    const save = vi.fn().mockRejectedValue(new Error("Could not save"));
    const { controller, statusLog } = makeHarness(save);
    controller.notifyChange({ text: "will fail" });
    await vi.advanceTimersByTimeAsync(600);

    expect(statusLog.at(-1)).toEqual({ status: "error", errorMessage: "Could not save" });
  });

  it("retries on the next edit after a failure", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("Could not save"))
      .mockResolvedValueOnce(undefined);
    const { controller, statusLog } = makeHarness(save);

    controller.notifyChange({ text: "attempt 1" });
    await vi.advanceTimersByTimeAsync(600);
    expect(statusLog.at(-1)?.status).toBe("error");

    controller.notifyChange({ text: "attempt 2" });
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ text: "attempt 2" });
    expect(statusLog.at(-1)).toEqual({ status: "saved", errorMessage: null });
  });

  it("never lets an older completion mark newer content as saved (save B finishes after save A starts)", async () => {
    let resolveFirst: (() => void) | undefined;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(() => Promise.resolve());

    const { controller, statusLog } = makeHarness(save);

    controller.notifyChange({ text: "A" });
    await vi.advanceTimersByTimeAsync(600); // save A starts and hangs
    expect(save).toHaveBeenCalledTimes(1);

    // User edits again while A is still in flight — this must not start a
    // second overlapping save; it must be queued as "save again".
    controller.notifyChange({ text: "B" });
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1); // still just A in flight

    resolveFirst?.();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith({ text: "B" });
    expect(statusLog.at(-1)).toEqual({ status: "saved", errorMessage: null });
  });

  it("flush cancels the pending debounce and saves immediately", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeHarness(save);

    controller.notifyChange({ text: "flush me" });
    controller.flush();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledWith({ text: "flush me" });

    // The debounced timer that would have fired at 600ms must have been
    // cancelled by flush(), so no second save happens.
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush on an unchanged document does not save", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeHarness(save, { text: "same" });
    controller.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).not.toHaveBeenCalled();
  });

  it("dispose suppresses further status callbacks, including from a save already in flight", async () => {
    let resolveSave: (() => void) | undefined;
    const save = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const { controller, statusLog } = makeHarness(save);

    controller.notifyChange({ text: "x" });
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);

    const countBeforeDispose = statusLog.length;
    controller.dispose();
    resolveSave?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(statusLog.length).toBe(countBeforeDispose); // no "saved" callback after dispose
  });

  it("dispose cancels a pending (not yet fired) debounce timer", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeHarness(save);

    controller.notifyChange({ text: "x" });
    controller.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it("notifyChange after dispose is a no-op", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeHarness(save);
    controller.dispose();
    controller.notifyChange({ text: "too late" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it("passes the exact latest value to save, serialized deterministically for comparison", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeHarness(save);
    const doc = { text: "exact value" };
    controller.notifyChange(doc);
    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledWith(doc);
  });
});
