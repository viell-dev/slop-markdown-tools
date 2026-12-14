import type { Extension as MdastExtension } from "mdast-util-from-markdown";
import type { Construct, State } from "micromark-util-types";
import type { Nodes, Root } from "mdast";
import { describe, expect, it } from "vitest";
import { parse } from "../../src/index.js";
import type { Plugin } from "../../src/index.js";
import { githubFileReading } from "../../src/syntax/parse.js";
import { githubTableDefinitions } from "../../src/syntax/github-definitions.js";

// `parse` leaves out the extensions and passes for front matter, dollar math,
// code spans and GitHub's table definitions when the source lacks what they
// start at, unless a plugin supplies syntax. An empty syntax plugin takes the
// full path, so its reading is what the shortcuts have to keep.

const dialects = ["commonmark", "github", "obsidian", "forgejo", "gitea", "vitepress"] as const;
const emptySyntax: Plugin = { name: "empty-syntax", syntax: { micromark: {}, mdast: {} } };

/** Sources just inside and just outside each trigger. */
const boundaries = [
  // Front matter: a first line of `---` or `+++`, after any byte order marks.
  "---\ntitle: a\n---\nbody\n",
  "﻿---\ntitle: a\n---\nbody\n",
  "﻿﻿+++\ntitle = 'a'\n+++\nbody\n",
  "+++\ntitle = 'a'\n+++\n",
  "---\nunclosed: a\n- item\n",
  "--\ntitle: a\n---\n",
  " ---\ntitle: a\n---\n",
  "++\n",
  "text\n---\n",
  "- a\n---\nb\n",
  // Dollar math.
  "a $x$ b\n",
  "a x b\n",
  "$$\nx\n$$\n",
  "  $$\n  x\n  $$\n",
  "| $a | b |\n| - | - |\n",
  "a \\$x\\$ b\n",
  "5 USD and 6 USD\n",
  // Code spans.
  "a `b` c\n",
  "> Run `npm run\n   build` now.\n",
  "a b c\n",
  "``\n",
  // Definitions, which GitHub shows as text above a table.
  "[a]: /u\n| b |\n| - |\n",
  "[a] : /u\n| b |\n| - |\n",
  "[a]:\n/u\n| b |\n| - |\n",
  "> [a]: /u\n> | b |\n> | - |\n",
  "- [a]: /u\n  | b |\n  | - |\n",
  "[^n]: x\n\n    [a]: /u\n    | b |\n    | - |\n",
  "[a]\n| b |\n| - |\n",
];

describe("parse shortcuts", () => {
  it.each(dialects)("read the trigger boundaries as the full path does in %s", (dialect) => {
    for (const source of boundaries)
      expect(parse(source, dialect).tree, JSON.stringify(source)).toEqual(
        parse(source, dialect, "document.md", [emptySyntax]).tree,
      );
  });

  it("reads front matter after byte order marks", () => {
    const { tree } = parse("﻿---\ntitle: a\n---\nbody\n", "github");
    expect(tree.children[0]?.type).toBe("yaml");
  });

  it("keeps a tree without dollars as its own GitHub file reading", () => {
    const { tree } = parse("# A\n\nno math\n", "github");
    expect(githubFileReading(tree)).toBe(tree);
    const math = parse("# A $x$\n", "github").tree;
    expect(githubFileReading(math)).not.toBe(math);
  });

  it("keeps Obsidian's note of a dollar that opened nothing to its own parse", () => {
    // The first `$` opens nothing and every later dollar in its text is
    // refused; a later parse must not refuse a dollar at the same offsets.
    const barren = parse("x $5 and $6 cost\n", "obsidian").tree;
    expect(JSON.stringify(barren)).not.toContain("inlineMath");
    const later = parse("abcdefgh $x$ y\n", "obsidian").tree;
    expect(JSON.stringify(later)).toContain('"inlineMath"');
  });

  it("reads math that a plugin makes without a dollar", () => {
    // A plugin's nodes need not follow the built-in triggers: GitHub's file
    // reading without math is still made for a source without a `$`.
    const atMath: Construct = {
      name: "atMath",
      tokenize(effects, ok, nok) {
        let size = 0;
        const inside: State = (code) => {
          if (code === 64) {
            if (!size) return nok(code);
            effects.consume(code);
            effects.exit("atMath" as never);
            return ok;
          }
          if (code === null || code < 0) return nok(code);
          size++;
          effects.consume(code);
          return inside;
        };
        return (code) => {
          effects.enter("atMath" as never);
          effects.consume(code);
          return inside;
        };
      },
    };
    const atMathTree: MdastExtension = {
      enter: {
        atMath(token) {
          const value = this.sliceSerialize(token).slice(1, -1);
          this.enter({ type: "inlineMath", value } as never, token);
        },
      },
      exit: {
        atMath(token) {
          this.exit(token);
        },
      },
    };
    const plugin: Plugin = {
      name: "at-math",
      syntax: { micromark: { text: { 64: atMath } }, mdast: atMathTree },
    };
    const { tree } = parse("a @x@ b\n", "github", "document.md", [plugin]);
    expect(JSON.stringify(tree)).toContain('"inlineMath"');
    expect(githubFileReading(tree)).not.toBe(tree);
  });

  it("finds table definitions in every built-in container without walking inline nodes", () => {
    for (const source of [
      "[a]: /u\n| b |\n| - |\n",
      "> [a]: /u\n> | b |\n> | - |\n",
      "- [a]: /u\n  | b |\n  | - |\n",
      "- x\n  - [a]: /u\n    | b |\n    | - |\n",
      "[^n]: x\n\n    [a]: /u\n    | b |\n    | - |\n",
    ]) {
      // Forgejo reads GFM tables without GitHub's correction, so the
      // definitions are still there to find.
      const { tree } = parse(source, "forgejo");
      const found = githubTableDefinitions(tree, false);
      expect(found.size, JSON.stringify(source)).toBe(1);
      expect(found).toEqual(githubTableDefinitions(tree, true));
    }
  });

  it("walks every node for definitions and tables in a tree read with plugin syntax", () => {
    const at = (line: number, offset: number) => ({
      start: { line, column: 1, offset },
      end: { line, column: 6, offset: offset + 5 },
    });
    const definition = {
      type: "definition",
      identifier: "a",
      label: "a",
      url: "/u",
      title: null,
      position: at(1, 0),
    } as Nodes;
    const table = { type: "table", children: [], position: at(2, 6) } as unknown as Nodes;
    const wrapper = { type: "wrapper", children: [definition, table], position: at(1, 0) };
    const tree = { type: "root", children: [wrapper] } as unknown as Root;
    expect([...githubTableDefinitions(tree)]).toEqual([0]);
    expect([...githubTableDefinitions(tree, false)]).toEqual([]);
  });
});
