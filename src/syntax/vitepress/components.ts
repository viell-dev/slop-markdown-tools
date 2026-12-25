import type MarkdownIt from "markdown-it";
import { createHtmlBlockRule, htmlInlineRule } from "@mdit-vue/plugin-component";

/** The most spaces outside ASCII that a tag's unquoted part may hold. */
const wideSpaceLimit = 10;
/**
 * An opening tag up to its end, or as far as its attributes could reach. The limit holds only while
 * this covers all that the plugin's patterns can read as a tag, with quotes only after `=`.
 */
const openingTag = /<[A-Za-z][A-Za-z0-9-]*(?:[^"'=<>`]+|=\s*(?:"[^"]*"|'[^']*')?)*/y;
const quotedValue = /"[^"]*"|'[^']*'/g;
/** What `\s` matches outside ASCII. */
const wideSpace = /[^\S\t\n\v\f\r ]/g;

/**
 * Whether the plugin's patterns can read the tag at `start`. They accept a space outside ASCII, such
 * as a no-break space, both between attributes and inside an unquoted value, and try every
 * combination when the tag does not end: each such space doubles the time.
 */
function withinLimit(source: string, start: number): boolean {
  openingTag.lastIndex = start;
  const tag = openingTag.exec(source)?.[0].replace(quotedValue, "");
  return (tag?.match(wideSpace)?.length ?? 0) <= wideSpaceLimit;
}

/**
 * Register `@mdit-vue/plugin-component` as its own `componentPlugin` does, except that a tag over
 * the limit is text. Reason and removal condition: internals/vitepress.md.
 */
export function components(parser: MarkdownIt): void {
  const block = createHtmlBlockRule({ blockTags: [], inlineTags: [] });
  parser.block.ruler.at(
    "html_block",
    (state, line, end, silent) =>
      withinLimit(state.src, state.bMarks[line]! + state.tShift[line]!) &&
      block(state, line, end, silent),
    { alt: ["paragraph", "reference", "blockquote"] },
  );
  parser.inline.ruler.at(
    "html_inline",
    (state, silent) => withinLimit(state.src, state.pos) && htmlInlineRule(state, silent),
  );
}
