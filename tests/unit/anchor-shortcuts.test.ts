import type { Extension as MdastExtension } from "mdast-util-from-markdown";
import type { Construct, State } from "micromark-util-types";
import type { Heading } from "mdast";
import { describe, expect, it } from "vitest";
import type { Dialect, Plugin } from "../../src/index.js";
import { blockIdentifier } from "../../src/syntax/block-identifier.js";
import { hasSyntaxPlugins, otherReading, parse } from "../../src/syntax/parse.js";
import { walk } from "../../src/syntax/walk.js";
import { forgeAnchors, githubAnchors, obsidianAnchors } from "../../src/workspace/anchors.js";
import { githubHeadingLimit } from "../../src/workspace/github-heading-source.js";
import { htmlText, htmlTokens, htmlView, htmlViewText } from "../../src/workspace/html.js";

// Headings and blocks without raw HTML skip HTML serialization, and a source
// without `<` or `^` skips the scans that look for HTML or block identifiers,
// unless a plugin supplies syntax. An empty syntax plugin takes the full path.

const emptySyntax: Plugin = { name: "empty-syntax", syntax: { micromark: {}, mdast: {} } };

/** A plugin whose `@…@` in text becomes a node that `node` makes of what is between. */
function atPlugin(name: string, node: (inner: string) => object): Plugin {
  const construct: Construct = {
    name,
    tokenize(effects, ok, nok) {
      let size = 0;
      const inside: State = (code) => {
        if (code === 64) {
          if (!size) return nok(code);
          effects.consume(code);
          effects.exit(name as never);
          return ok;
        }
        if (code === null || code < 0) return nok(code);
        size++;
        effects.consume(code);
        return inside;
      };
      return (code) => {
        effects.enter(name as never);
        effects.consume(code);
        return inside;
      };
    },
  };
  const tree: MdastExtension = {
    enter: {
      [name](token) {
        this.enter(node(this.sliceSerialize(token).slice(1, -1)) as never, token);
      },
    },
    exit: {
      [name](token) {
        this.exit(token);
      },
    },
  };
  return { name, syntax: { micromark: { text: { 64: construct } }, mdast: tree } };
}

const headingSources = [
  "# Fish & chips\n",
  "# a < b and c > d\n",
  "# &amp; &lt; &copy; &#35; &#x41; &bogus;\n",
  "# \\& \\< \\* \\# literal\n",
  "# `<code>` and `&amp;`\n",
  "# Line\\\nbreak\n",
  "# *em* **strong** [link](u) ![alt](i)\n",
  "# &amp;lt; stays &amp;lt;\n",
  "Setext &\n===\n",
];

describe("anchor shortcuts", () => {
  it("read a heading without raw HTML as its HTML view renders it", () => {
    for (const source of headingSources)
      for (const dialect of ["github", "obsidian"] as const) {
        const headings: Heading[] = [];
        walk(parse(source, dialect).tree, "heading", (node) => headings.push(node));
        expect(headings, JSON.stringify(source)).toHaveLength(1);
        for (const options of [{}, { tagfilter: "github" as const }])
          expect(htmlViewText(headings[0]!, options), JSON.stringify(source)).toBe(
            htmlText(htmlTokens(htmlView(headings[0]!, options))),
          );
      }
  });

  const sources: [Dialect, string][] = [
    ["github", "# A\n\ntext\n"],
    ["github", "# A < B\n\n# A < B\n"],
    ["github", '# A <span>B</span>\n\n<h2>C</h2>\n\n<a name="d"></a>\n'],
    ["github", "# A\n\ntext <h2>B</h2> more\n\n| <h3>C</h3> |\n| - |\n"],
    ["github", "# A\n\n<div>\n\n# B\n"],
    ["github", "# A <script>x</script> B\n"],
    ["github", "+++\na = 1\n+++\n# A & B\n"],
    ["commonmark", "# A &amp; B\n\n# A &amp; B\n"],
    ["vitepress", "[[toc]]\n\n# A\n\n$$\nx\n$$\n\n# A\n"],
    ["forgejo", '# A\n\ntext <h2 id="b">B</h2>\n'],
    ["gitea", "# A_b\n\n# A <span>B</span>\n"],
  ];

  it.each(sources)("find the anchors of the full path in %s: %j", (dialect, source) => {
    const fast = parse(source, dialect);
    const full = parse(source, dialect, "document.md", [emptySyntax]);
    expect(hasSyntaxPlugins(fast)).toBe(false);
    expect(hasSyntaxPlugins(full)).toBe(true);
    expect(githubHeadingLimit(fast)).toBe(githubHeadingLimit(full));
    const anchors = githubAnchors(fast);
    expect(anchors).toEqual(githubAnchors(full));
    expect(githubAnchors(fast, { kept: false })).toEqual(anchors);
    expect(forgeAnchors(fast)).toEqual(forgeAnchors(full));
  });

  it("reads HTML that a plugin makes without a `<` in the source", () => {
    const plugin = atPlugin("atTag", (inner) => ({ type: "html", value: `<${inner}>` }));
    const named = parse('# T\n\nsee @a id="x"@ here\n', "github", "document.md", [plugin]);
    expect(githubAnchors(named).explicit).toEqual(new Set(["x"]));
    const open = parse("# T\n\n@h2@ text\n", "github", "document.md", [plugin]);
    expect(githubHeadingLimit(open)).toBe(5);
  });

  it("knows the other readings of a document read with plugin syntax", () => {
    const source = "+++\na = 1\n+++\ntext\n";
    for (const [plugins, expected] of [
      [[], false],
      [[emptySyntax], true],
    ] as const) {
      const document = parse(source, "github", "document.md", plugins);
      const other = otherReading(document.tree);
      expect(other).toBeDefined();
      expect(hasSyntaxPlugins({ ...document, tree: other! })).toBe(expected);
    }
  });

  it("finds block identifiers as the full path does", () => {
    for (const source of [
      "Para ^abc\n",
      "Para \\^abc\n",
      "Para &Hat;abc\n",
      "Para abc\n",
      "# Heading ^h-1\n",
      "> Quote\n\n^q\n",
      "Para ^\n",
    ]) {
      const fast = parse(source, "obsidian");
      const full = parse(source, "obsidian", "document.md", [emptySyntax]);
      expect(obsidianAnchors(fast).blocks, JSON.stringify(source)).toEqual(
        obsidianAnchors(full).blocks,
      );
    }
  });

  it("reads a block identifier that a plugin's text leaves out", () => {
    // `^` and the letters after it become text without the `^`.
    const caret: Construct = {
      name: "caretText",
      tokenize(effects, ok, nok) {
        let size = 0;
        const rest: State = (code) => {
          if (code !== null && code > 0 && /[A-Za-z0-9-]/.test(String.fromCharCode(code))) {
            size++;
            effects.consume(code);
            return rest;
          }
          if (!size) return nok(code);
          effects.exit("caretText" as never);
          return ok(code);
        };
        return (code) => {
          effects.enter("caretText" as never);
          effects.consume(code);
          return rest;
        };
      },
    };
    const plugin: Plugin = {
      name: "caret-text",
      syntax: {
        micromark: { text: { 94: caret } },
        mdast: {
          enter: {
            caretText(token) {
              this.enter({ type: "text", value: "ID" }, token);
            },
          },
          exit: {
            caretText(token) {
              this.exit(token);
            },
          },
        },
      },
    };
    const document = parse("Para ^abc\n", "obsidian", "document.md", [plugin]);
    const paragraph = document.tree.children[0]!;
    expect(paragraph.type === "paragraph" && paragraph.children.at(-1)).toMatchObject({
      type: "text",
      value: "ID",
    });
    expect(blockIdentifier(document, paragraph)?.id).toBe("abc");
  });
});
