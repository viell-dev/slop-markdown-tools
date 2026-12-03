import { readdir, rm } from "node:fs/promises";

/** What `removeWorkspace` uses; tests replace these to check the report. */
export interface RemovalOptions {
  /** Report a removal that takes longer than this, in milliseconds. */
  slowAfter?: number;
  remove?: (root: string) => Promise<void>;
  list?: (root: string) => Promise<string[]>;
  now?: () => number;
  write?: (message: string) => void;
}

/** How many of the entries left in a slow removal its report names. */
const named = 10;

/**
 * Remove a temporary workspace. On Windows, a process that a test started, or a
 * file scanner, can hold the directory for a moment after the test's own
 * processes have ended (#980). Removal therefore retries the transient errors
 * that Node.js retries (`EBUSY`, `EMFILE`, `ENFILE`, `ENOTEMPTY` and `EPERM`)
 * for about two seconds in all; a process that keeps it longer still fails the
 * test.
 *
 * A removal that takes longer than `slowAfter` is reported on standard error,
 * with its duration and the entries that were still present when it had taken
 * that long. On Linux, removing a file waits for any write of it that is still
 * in progress, so a slow disk can make removing even a few files take seconds
 * (#1001). The default, five seconds, lies above the Windows retries.
 */
export async function removeWorkspace(
  root: string,
  {
    slowAfter = 5000,
    remove = (folder) =>
      rm(folder, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 }),
    list = (folder) => readdir(folder, { recursive: true }),
    now = () => performance.now(),
    write = (message) => console.warn(message),
  }: RemovalOptions = {},
): Promise<void> {
  const started = now();
  let remaining: Promise<string> | undefined;
  const timer = setTimeout(() => {
    remaining = list(root).then(contents, (error: NodeJS.ErrnoException) =>
      error.code === "ENOENT" ? "it was gone" : `it could not be listed (${String(error)})`,
    );
  }, slowAfter);
  try {
    await remove(root);
  } finally {
    clearTimeout(timer);
    if (remaining) {
      const seconds = ((now() - started) / 1000).toFixed(1);
      write(
        `Removing the test workspace ${root} took ${seconds} s; ` +
          `after ${slowAfter / 1000} s ${await remaining}.`,
      );
    }
  }
}

function contents(entries: string[]): string {
  if (entries.length === 0) return "it was empty";
  const shown = entries.slice(0, named).join(", ");
  const more = entries.length > named ? `, and ${entries.length - named} more` : "";
  return `it held ${entries.length} ${entries.length === 1 ? "entry" : "entries"}: ${shown}${more}`;
}
