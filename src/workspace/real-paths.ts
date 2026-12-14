import { realpath } from "node:fs/promises";
import path from "node:path";
import { isMissing } from "./errors.js";

/**
 * The real path of `file`, which need not exist: the real path of the nearest
 * directory above it that does, with the rest of `file` appended. In `strict`
 * mode only a missing path is passed over, and any other error, or a path with
 * no existing directory above it, is thrown. `lenient` passes over every error
 * and returns the absolute path when nothing above it resolves.
 */
export async function realPathFor(file: string, mode: "strict" | "lenient"): Promise<string> {
  const absolute = path.resolve(file);
  const rest: string[] = [];
  for (let current = absolute; ;) {
    try {
      const actual = await realpath(current);
      return rest.length || mode === "lenient" ? path.join(actual, ...rest) : actual;
    } catch (error) {
      if (mode === "strict" && !isMissing(error)) throw error;
      const parent = path.dirname(current);
      if (parent === current) {
        if (mode === "strict") throw error;
        return absolute;
      }
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
}

/** The real path of `file`, or `file` itself when it has none. */
export function realOrSelf(file: string): Promise<string> {
  return realpath(file).catch(() => file);
}
