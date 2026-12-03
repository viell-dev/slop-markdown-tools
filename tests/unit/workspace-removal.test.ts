import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { removeWorkspace } from "../support/workspace-removal.js";

// Stand-ins for the removal, the listing, the clock and the writer keep the
// report deterministic: the removal ends when a test says so (#1001).
function removal(list: () => Promise<string[]>) {
  let clock = 0;
  let finish: (error?: Error) => void = () => undefined;
  const listed: string[] = [];
  const written: string[] = [];
  const done = removeWorkspace("stand-in", {
    slowAfter: 5000,
    remove: () =>
      new Promise<void>((resolve, reject) => {
        finish = (error) => (error ? reject(error) : resolve());
      }),
    list: (root) => {
      listed.push(root);
      return list();
    },
    now: () => clock,
    write: (message) => written.push(message),
  });
  const advance = async (ms: number): Promise<void> => {
    clock += ms;
    await vi.advanceTimersByTimeAsync(ms);
  };
  return { done, finish: (error?: Error) => finish(error), advance, listed, written };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it("writes nothing when the removal ends in time", async () => {
  const { done, finish, advance, listed, written } = removal(() => Promise.resolve(["a.md"]));
  await advance(4999);
  finish();
  await done;
  await advance(10000);
  expect(listed).toEqual([]);
  expect(written).toEqual([]);
});

it("reports a slow removal with what the workspace held when it was listed", async () => {
  const names = Array.from({ length: 12 }, (_, index) => `note${index}.md`);
  const { done, finish, advance, listed, written } = removal(() => Promise.resolve(names));
  await advance(5000);
  expect(listed).toEqual(["stand-in"]);
  await advance(7300);
  finish();
  await done;
  expect(written).toEqual([
    "Removing the test workspace stand-in took 12.3 s; after 5 s it held 12 entries: " +
      `${names.slice(0, 10).join(", ")}, and 2 more.`,
  ]);
});

it("reports a slow removal that fails, and still fails", async () => {
  const { done, finish, advance, written } = removal(() => Promise.resolve(["calls.json"]));
  await advance(6000);
  finish(Object.assign(new Error("resource busy"), { code: "EBUSY" }));
  await expect(done).rejects.toThrow("resource busy");
  expect(written).toEqual([
    "Removing the test workspace stand-in took 6.0 s; after 5 s it held 1 entry: calls.json.",
  ]);
});

it("says when the workspace was gone or could not be listed", async () => {
  const gone = removal(() =>
    Promise.reject(Object.assign(new Error("no such directory"), { code: "ENOENT" })),
  );
  await gone.advance(5500);
  gone.finish();
  await gone.done;
  const denied = removal(() => Promise.reject(new Error("permission denied")));
  await denied.advance(5500);
  denied.finish();
  await denied.done;
  expect([...gone.written, ...denied.written]).toEqual([
    "Removing the test workspace stand-in took 5.5 s; after 5 s it was gone.",
    "Removing the test workspace stand-in took 5.5 s; after 5 s it could not be listed " +
      "(Error: permission denied).",
  ]);
});
