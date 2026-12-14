import type { Finding, Rule } from "../core/types.js";
import { codeSpanText, lazyIndentation, range } from "../syntax/parse.js";
import { escaped, lineBounds } from "../syntax/source.js";
import { walk } from "../syntax/walk.js";
import { calloutTitles, giteaPyLine, goldmarkForges, obsidianOpaque } from "./protections.js";
import { type Range, inlineBlocks, optionsSchema } from "./shared.js";

export const inlineCode: Rule = {
  description:
    "Writes code spans on one line, with the fewest backticks and only the padding they need.",
  kind: "style",
  phase: "inline",
  schema: optionsSchema({}),
  check({ document }) {
    const findings: Finding[] = [];
    const { source } = document;
    const forge = goldmarkForges[document.dialect] !== undefined;
    // In Obsidian, the inline nodes whose source joined lines cannot change.
    const opaque: Range[] = [];
    if (document.dialect === "obsidian")
      walk(document.tree, (node) => {
        if (obsidianOpaque.has(node.type) || node.type === "obsidianComment")
          opaque.push(range(node));
      });
    const titles = calloutTitles(document);
    let headingEnd = 0;
    let blockStart = 0;
    walk(document.tree, (node) => {
      if (node.type === "heading" && forge) headingEnd = range(node)[1];
      if (inlineBlocks.has(node.type)) blockStart = range(node)[0];
      if (node.type !== "inlineCode") return;
      const [start, end] = range(node);
      const original = source.slice(start, end);
      // Forgejo and Gitea look for a heading's attribute block on its last
      // text line, and Forgejo also builds the anchor from that line alone.
      // Joining lines would change what that line holds.
      if (start < headingEnd) return;
      // Joining keeps the spaces and tabs that start a lazy continuation line,
      // as GitHub shows them; commonmark.js drops them, and the other
      // dialects' renderers were not observed there.
      if (document.dialect !== "github" && lazyIndentation(node)) return;
      if (document.dialect === "gitea" && giteaPyLine(document, start, end)) return;
      // Joining lines could put a `\(` and `\)` on one line and turn them into math.
      if (forge) {
        const lines = document.source.slice(...lineBounds(document.source, start, end));
        if (lines.includes("\\(") && lines.includes("\\)")) return;
      }
      // Joining would move text onto the line of a callout's or alert's
      // marker, which holds an Obsidian callout's title.
      if (titles.some(([a, b]) => start >= a && start < b)) return;
      // Where its backticks do not pair, as on GitHub after an unpaired
      // longer run, two spaces or a backslash at a line end make a hard break
      // (issue #335).
      if (/(?: {2}|\\)(?:\r\n|\r|\n)/.test(source.slice(start, end))) return;
      if (document.dialect === "obsidian") {
        // Obsidian reads highlights and wikilinks only within a line. Once
        // the lines are one, an `==` or `[[` left as text could open one that
        // runs to the next `==` or `]]`, even inside this or another span.
        const [from, to] = lineBounds(source, start, end);
        const lines = source.slice(from, to);
        let text = "";
        let cursor = from;
        for (const [a, b] of opaque) {
          if (b <= cursor || a >= to) continue;
          // A space keeps the text on both sides from forming a marker.
          text += source.slice(cursor, Math.max(cursor, a)) + " ";
          cursor = Math.min(b, to);
        }
        text += source.slice(cursor, to);
        if (
          (text.includes("==") && (lines.match(/==/g) ?? []).length > 1) ||
          (text.includes("[[") && lines.includes("]]"))
        )
          return;
      }
      // The joined span holds the text that GitHub shows. A space at each end
      // keeps a backtick there from joining the fence, or spaces there from
      // being taken off.
      const originalLength = /^`+/.exec(original)![0].length;
      let value = codeSpanText(node);
      if (!/[\r\n]/.test(original)) {
        // Preserve source escapes in table cells (notably \|). Their parsed
        // value alone cannot be printed back without changing cell boundaries.
        value = original.slice(originalLength, -originalLength);
        if (/^ [^]* $/.test(value) && /[^ ]/.test(value)) value = value.slice(1, -1);
      }
      const lengths = new Set([...value.matchAll(/`+/g)].map((run) => run[0].length));
      let length = 1;
      while (lengths.has(length)) length++;
      const marker = "`".repeat(length);
      // An earlier run of the new backticks that the parser left as text, or
      // that lies in a link destination, would pair with the new opening one.
      // The span's own backticks cannot have such a run before them.
      if (marker.length !== /^`+/.exec(source.slice(start, end))![0].length) {
        const before = source.slice(blockStart, start);
        for (const run of before.matchAll(/`+/g)) {
          const length = run[0].length;
          if (
            length === marker.length ||
            (escaped(before, run.index) && length - 1 === marker.length)
          )
            return;
        }
      }
      const pad = /^`|`$/.test(value) || (/^ .* $/.test(value) && /[^ ]/.test(value)) ? " " : "";
      const text = `${marker}${pad}${value}${pad}${marker}`;
      if (text === original) return;
      findings.push({
        start,
        end,
        message: /[\r\n]/.test(original)
          ? "Join the code span onto one line."
          : marker.length === originalLength
            ? "Remove the padding that the code span does not need."
            : "Use the fewest backticks for the code span.",
        edit: { start, end, text },
      });
    });
    return findings;
  },
};
