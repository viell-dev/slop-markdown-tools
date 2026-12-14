import type { Heading } from "mdast";
import { range } from "./parse.js";
import { lineBreaks, trimBlankEnd } from "./source.js";

/** The last text line of a heading, without trailing blank space or a Setext underline. */
export function lastHeadingTextLine(
  source: string,
  node: Heading,
): { start: number; end: number; setext: boolean } {
  const [start, end] = range(node);
  const breaks = [...lineBreaks(source.slice(start, end))];
  const underline = breaks.at(-1);
  const previous = breaks.at(-2);
  return {
    start: previous ? start + previous.index + previous[0].length : start,
    end: trimBlankEnd(source, underline ? start + underline.index : end),
    setext: underline !== undefined,
  };
}
