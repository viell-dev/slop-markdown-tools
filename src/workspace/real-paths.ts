import { realpath } from "node:fs/promises";
import path from "node:path";
import { isMissing } from "./errors.js";

/** Resolve through the nearest available ancestor when a path has no real path of its own. */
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

export function realOrSelf(file: string): Promise<string> {
  return realpath(file).catch(() => file);
}
