import path from "node:path";
import { pathWithin } from "./paths.js";
import { realPathFor } from "./real-paths.js";
import { pathError, refusal } from "./access.js";

/** Exclusions are literal paths, relative to `base`, never glob patterns. */
export async function excludeSelection(
  root: string,
  selected: string[],
  exclusions: string[],
  base = process.cwd(),
): Promise<string[]> {
  // Resolve filesystem aliases (including Windows short names) consistently
  // with discovery, while allowing exclusions for paths that do not exist yet.
  const relative = await Promise.all(
    exclusions.map(async (input) => {
      let actual: string;
      try {
        actual = await realPathFor(path.resolve(base, input), "strict");
      } catch (error) {
        // Without the real path nothing tells which file the exclusion stands for,
        // so the run must not carry on and process it.
        throw refusal(error) ? pathError("Excluded path", input, error) : error;
      }
      const name = pathWithin(root, actual);
      if (name === undefined) throw new Error(`Excluded path is outside the workspace: ${input}`);
      return name;
    }),
  );
  return selected.filter(
    (name) =>
      !relative.some(
        (excluded) => !excluded || name === excluded || name.startsWith(`${excluded}/`),
      ),
  );
}
