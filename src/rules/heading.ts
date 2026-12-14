import { attributed, compatibilityRun } from "../core/source-checks.js";
import { protectedEdit } from "../core/protection-edits.js";
import type { Finding, Rule } from "../core/types.js";
import { joinsTomlFrontMatter, range } from "../syntax/parse.js";
import { lineBounds } from "../syntax/source.js";
import { walk } from "../syntax/walk.js";
import { headingAttributeBlock } from "../workspace/heading-attributes.js";
import { underlinedHeadings, underlineEdit } from "./blocks.js";
import { headingIndentation } from "./lists.js";
import { goldmarkForges } from "./protections.js";
import { optionsSchema } from "./shared.js";

export const heading: Rule = {
  description:
    "Writes headings in one style, `#` headings by default, with one space after the hashes.",
  kind: "style",
  phase: "block",
  schema: optionsSchema({
    style: { enum: ["atx", "setext", "consistent"] },
    closing: { enum: ["remove", "keep", "add"] },
  }),
  check({ document, options }) {
    const findings: Finding[] = [];
    const { source } = document;
    // Only levels 1 and 2 can be underlined; deeper headings keep their `#`.
    const underlined = underlinedHeadings(document, options.style);
    const protectedHeading = protectedEdit(document);
    walk(document.tree, "heading", (node) => {
      const [headingStart, end] = range(node);
      const first = node.children[0];
      const last = node.children.at(-1);
      // A heading that a renderer protection covers in part keeps all of its
      // indentation: it can belong to a list the parser missed (#191), or a
      // view can read it as text, as Obsidian does with a reference-like
      // Setext title whose underline is protected (#434). Its leading spaces
      // lie before the protected source, so check the heading's whole range.
      const indentation = protectedHeading({ start: headingStart, end, text: "" })
        ? []
        : headingIndentation(document, node);
      if (indentation.length) {
        for (const [start, end] of indentation)
          findings.push(
            attributed(
              {
                start,
                end,
                message: "Remove the heading's indentation.",
                edit: { start, end, text: "" },
              },
              ["MD023"],
            ),
          );
        // Ordinary runs reparse before conversion. Compatibility also needs
        // independent diagnostics when indentation itself is suppressed.
        if (!compatibilityRun()) return;
      }
      const written = source.slice(headingStart, end);
      // An ATX heading is one line, a Setext heading also has its underline.
      if (!/[\r\n]/.test(written)) {
        const closed = /[ \t]+#+[ \t]*$/.test(written);
        const edit = underlined ? underlineEdit(document, node) : undefined;
        if (edit) {
          findings.push(
            attributed(
              {
                start: edit.start,
                end: edit.end,
                message: "Use an underlined heading.",
                edit,
              },
              ["MD003"],
              undefined,
              [
                "MD003",
                ...(indentation.length ? ["MD023"] : []),
                ...(/^#{1,6}[ \t]{2,}/.test(written) ? [closed ? "MD021" : "MD019"] : []),
              ],
            ),
          );
          return;
        }
        const opening = /^#{1,6}([ \t]+)/.exec(written);
        if (opening) {
          const start = headingStart + opening[0].length - opening[1]!.length;
          const text = first || /#/.test(source.slice(start, end)) ? " " : "";
          if (opening[1] !== text)
            findings.push(
              attributed(
                {
                  start,
                  end: start + opening[1]!.length,
                  message: "Use one space after the opening # sequence.",
                  edit: { start, end: start + opening[1]!.length, text },
                },
                [closed ? "MD021" : "MD019"],
              ),
            );
        }
        const textEnd = last
          ? range(last)[1]
          : headingStart + /^#*/.exec(source.slice(headingStart))![0].length;
        const lineEnd = lineBounds(source, textEnd, textEnd)[1];
        // Gitea before 1.26 reads an attribute block that a closing sequence
        // follows, and Forgejo and later Gitea versions do not.
        if (
          goldmarkForges[document.dialect] &&
          first &&
          headingAttributeBlock(source.slice(range(first)[0], textEnd))
        )
          return;
        if (options.closing === "add") {
          const text = ` ${"#".repeat(node.depth)}`;
          if (source.slice(textEnd, lineEnd) !== text)
            findings.push(
              attributed(
                {
                  start: textEnd,
                  end: lineEnd,
                  message: "Use a matching closing # sequence.",
                  edit: { start: textEnd, end: lineEnd, text },
                },
                [closed ? "MD021" : "MD003"],
              ),
            );
          return;
        }
        if (!closed) return;
        if (options.closing === "keep") {
          // Empty closed headings share a single separator between the runs.
          if (!first) return;
          const separator = /^[ \t]+/.exec(source.slice(textEnd, lineEnd))![0];
          if (separator !== " ")
            findings.push(
              attributed(
                {
                  start: textEnd,
                  end: textEnd + separator.length,
                  message: "Use one space before the closing # sequence.",
                  edit: { start: textEnd, end: textEnd + separator.length, text: " " },
                },
                ["MD021"],
              ),
            );
          return;
        }
        findings.push(
          attributed(
            {
              start: textEnd,
              end: lineEnd,
              message: "Remove the closing # sequence.",
              edit: { start: textEnd, end: lineEnd, text: "" },
            },
            ["MD003"],
          ),
        );
        return;
      }
      if (underlined || !first || !last) return;
      // Renderers without TOML front matter read its lines as part of a
      // heading underlined directly below it (issue #333).
      if (joinsTomlFrontMatter(document.tree, node)) return;
      // Below link reference definitions, the heading's position starts at
      // the first definition; its own text starts on a later line. Headings
      // that are indented or inside lists or block quotes are left as written.
      const start = range(first)[0];
      if (lineBounds(source, start, start)[0] !== start) return;
      let text = source.slice(start, range(last)[1]);
      if (/[\r\n]/.test(text)) return;
      // Live Preview can hide a Setext title's closing hash run, where the
      // escaped ATX form reveals it. Keep that heading form in Obsidian (#383).
      if (document.dialect === "obsidian" && /(^|\s)(#+)$/.test(text)) return;
      // A trailing run of # after whitespace would become an ATX closing
      // sequence and disappear from the heading; escape its first character.
      text = text.replace(/(^|\s)(#+)$/, "$1\\$2");
      // Forgejo and Gitea also take such a run for a closing sequence when
      // their attribute block follows it, and would drop it from the heading.
      const block = goldmarkForges[document.dialect] ? headingAttributeBlock(text) : undefined;
      if (block)
        text =
          text.slice(0, block.start).replace(/(^|\s)(#+)(\s*)$/, "$1\\$2$3") +
          text.slice(block.start);
      findings.push(
        attributed(
          {
            start,
            end,
            message: "Use a `#` heading.",
            edit: {
              start,
              end,
              text: `${"#".repeat(node.depth)} ${text}${options.closing === "add" && !block ? ` ${"#".repeat(node.depth)}` : ""}`,
            },
          },
          ["MD003"],
        ),
      );
    });
    return findings;
  },
};
