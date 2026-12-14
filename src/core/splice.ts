import type { Edit } from "./types.js";

/** `source` with `edits`, which are sorted and do not overlap, applied. */
export function splice(source: string, edits: readonly Edit[]): string {
  // Assemble the result in one pass; rebuilding the string per edit is quadratic.
  const parts: string[] = [];
  let cursor = 0;
  for (const edit of edits) {
    parts.push(source.slice(cursor, edit.start), edit.text);
    cursor = edit.end;
  }
  parts.push(source.slice(cursor));
  return parts.join("");
}
