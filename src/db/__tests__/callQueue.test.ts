import { describe, expect, it } from "vitest";
import { CallQueue } from "../callQueue";

describe("CallQueue", () => {
  it("never runs more than one operation at a time", async () => {
    const queue = new CallQueue();
    let activeCount = 0;
    let maxActiveCount = 0;

    async function op(): Promise<void> {
      activeCount++;
      maxActiveCount = Math.max(maxActiveCount, activeCount);
      await new Promise((resolve) => setTimeout(resolve, 5));
      activeCount--;
    }

    await Promise.all([queue.run(op), queue.run(op), queue.run(op), queue.run(op)]);

    expect(maxActiveCount).toBe(1);
  });

  it("runs operations in strict FIFO call order", async () => {
    const queue = new CallQueue();
    const order: number[] = [];

    async function op(id: number, delayMs: number): Promise<number> {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      order.push(id);
      return id;
    }

    // Deliberately enqueue a *slower* operation first, to prove ordering
    // is by enqueue order, not by which settles first.
    const results = await Promise.all([
      queue.run(() => op(1, 15)),
      queue.run(() => op(2, 1)),
      queue.run(() => op(3, 1)),
    ]);

    expect(order).toEqual([1, 2, 3]);
    expect(results).toEqual([1, 2, 3]);
  });

  it("continues processing subsequent operations after one rejects", async () => {
    const queue = new CallQueue();
    const started: string[] = [];

    const p1 = queue.run(async () => {
      started.push("op1");
      throw new Error("boom");
    });
    const p2 = queue.run(async () => {
      started.push("op2");
      return "ok";
    });

    await expect(p1).rejects.toThrow("boom");
    await expect(p2).resolves.toBe("ok");
    expect(started).toEqual(["op1", "op2"]);
  });

  it("propagates each operation's own settled outcome independently", async () => {
    const queue = new CallQueue();
    const a = queue.run(async () => "a");
    const b = queue.run(async () => {
      throw new Error("b failed");
    });
    const c = queue.run(async () => "c");

    await expect(a).resolves.toBe("a");
    await expect(b).rejects.toThrow("b failed");
    await expect(c).resolves.toBe("c");
  });

  /**
   * This test directly represents the real failure mode found in
   * production: a backend (standing in for `@tauri-apps/plugin-sql`'s
   * pooled connection behavior) that throws
   * `"cannot commit - no transaction is active"` whenever it detects two
   * calls overlapping in time — modeling how the real plugin's connection
   * pool can split a manually-managed transaction's statements across
   * different physical connections when calls aren't serialized. Without
   * `CallQueue`, concurrent `BEGIN`/statement/`COMMIT` calls interleaved
   * with unrelated concurrent reads would trip this; with it, they never
   * overlap.
   */
  it("prevents the real 'cannot commit - no transaction is active' failure mode from a pooled backend", async () => {
    const queue = new CallQueue();
    let inFlight = 0;

    async function poolBackedStatement(sql: string): Promise<string> {
      inFlight++;
      try {
        if (inFlight > 1) {
          throw new Error(
            "error returned from database: (code: 1) cannot commit - no transaction is active",
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 2));
        return `ran: ${sql}`;
      } finally {
        inFlight--;
      }
    }

    // Simulates withTransaction's BEGIN / INSERT / INSERT / COMMIT racing
    // against concurrent unrelated reads (the sidebar's read hooks), all
    // funneled through the same queue.
    const operations = [
      () => poolBackedStatement("BEGIN"),
      () => poolBackedStatement("SELECT * FROM pages"), // concurrent unrelated read
      () => poolBackedStatement("INSERT INTO pages ..."),
      () => poolBackedStatement("SELECT * FROM favorites"), // concurrent unrelated read
      () => poolBackedStatement("INSERT INTO page_contents ..."),
      () => poolBackedStatement("COMMIT"),
    ];

    const results = await Promise.all(operations.map((op) => queue.run(op)));

    expect(results).toEqual([
      "ran: BEGIN",
      "ran: SELECT * FROM pages",
      "ran: INSERT INTO pages ...",
      "ran: SELECT * FROM favorites",
      "ran: INSERT INTO page_contents ...",
      "ran: COMMIT",
    ]);
  });
});
