import type { Edit } from "../core/types.js";

/** Any CommonMark line ending, including a lone carriage return. */
export const lineBreak = /\r\n|\r|\n/;
/** A split pattern that also keeps the line ending between content pieces. */
export const capturedLineBreak = new RegExp(`(${lineBreak.source})`);

/** A stateful matcher owned by one source scan. */
export function lineBreakMatcher(): RegExp {
  return new RegExp(lineBreak.source, "g");
}

/** Each complete line ending, with its offset, without shared matcher state. */
export function lineBreaks(source: string) {
  return source.matchAll(lineBreakMatcher());
}

/** The source's line ending, taken from its first line break, or LF. */
export function lineEnding(source: string): string {
  return lineBreak.exec(source)?.[0] ?? "\n";
}

/** Offsets where physical lines start, with CRLF counted as one line ending. */
export function lineStarts(source: string): number[] {
  const starts = [0];
  for (const match of lineBreaks(source)) starts.push(match.index + match[0].length);
  return starts;
}

/** The start of the physical line containing `at`. */
export function lineStart(source: string, at: number): number {
  while (at > 0 && source[at - 1] !== "\n" && source[at - 1] !== "\r") at--;
  return at;
}

/** The end of the physical line containing `at`, before its line ending. */
export function lineEnd(source: string, at: number): number {
  while (at < source.length && source[at] !== "\n" && source[at] !== "\r") at++;
  return at;
}

/** Start and end of the physical lines containing a source range. */
export function lineBounds(source: string, start: number, end: number): [number, number] {
  return [lineStart(source, start), lineEnd(source, end)];
}

/** The length of the line ending at `at`: two for CRLF, otherwise one. */
export function breakLength(source: string, at: number): number {
  return source.startsWith("\r\n", at) ? 2 : 1;
}

/** `at`, moved back over the line ending that directly precedes it, if there is one. */
export function beforeBreak(source: string, at: number): number {
  if (source[at - 1] === "\n") at--;
  if (source[at - 1] === "\r") at--;
  return at;
}

/** `end`, moved back over the spaces and tabs that directly precede it. */
export function trimBlankEnd(source: string, end: number): number {
  while (source[end - 1] === " " || source[end - 1] === "\t") end--;
  return end;
}

/** The column after a tab at `column`: the next multiple of four. */
export function nextTabStop(column: number): number {
  return column + 4 - (column % 4);
}

/** The columns that `text` takes from the start of a line, with tabs to multiples of four. */
export function columnWidth(text: string): number {
  let column = 0;
  for (const character of text) column = character === "\t" ? nextTabStop(column) : column + 1;
  return column;
}

/**
 * The part of `source` that `edit` actually changes, without the text that its
 * replacement keeps at either end: its offsets in `source`, and the lengths of
 * the kept prefix and suffix. Undefined when the edit changes nothing.
 */
export function changedSpan(
  source: string,
  edit: Edit,
): { start: number; end: number; prefix: number; suffix: number } | undefined {
  const before = source.slice(edit.start, edit.end);
  const after = edit.text;
  if (before === after) return undefined;
  const shorter = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shorter && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < shorter - prefix && before.at(-1 - suffix) === after.at(-1 - suffix)) suffix++;
  return { start: edit.start + prefix, end: edit.end - suffix, prefix, suffix };
}

/** Whether the character at `index` is escaped by an odd number of backslashes before it. */
function escaped(source: string, index: number): boolean {
  let count = 0;
  while (source[index - count - 1] === "\\") count++;
  return count % 2 === 1;
}

/** The number of values in the sorted `values` that are less than `limit`. */
function countBelow(values: number[], limit: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle]! < limit) low = middle + 1;
    else high = middle;
  }
  return low;
}
export { escaped, countBelow };

/**
 * The ranges sorted by start, with those that overlap or touch merged, as new
 * arrays; `ranges` and its arrays stay as they are.
 */
export function mergeRanges(ranges: readonly (readonly [number, number])[]): [number, number][] {
  const merged: [number, number][] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/** The zero-based index of the line holding `offset`, by the line starts that `lineStarts` returns. */
export function lineIndex(starts: number[], offset: number): number {
  return countBelow(starts, offset + 1) - 1;
}
