import { describe, expect, it } from "vitest";
import { format, lint, type Config, type Dialect } from "../../src/index.js";
import { characterGroup, isWordCharacter } from "../../src/rules/emphasis.js";
import { misreadTable } from "../../src/rules/protections.js";
import { atPlugin, emptySyntax } from "../support/syntax-plugins.js";

// The emphasis rules look ASCII characters up in tables, find per-document
// results once for both rules, and skip work that a document without `~`,
// `>` or `|` cannot need. These tests compare each shortcut with the path it
// replaces: the Unicode expressions, a document whose `~` elsewhere turns the
// tilde checks on, an empty syntax plugin that turns the block-only and `>`
// shortcuts off, and each rule run on its own.

/** `characterGroup` as it was written before the ASCII table. */
function unicodeCharacterGroup(character: string | undefined): 0 | 1 | 2 {
  if (character === undefined || /\s/.test(character)) return 1;
  return /\p{P}|\p{S}/u.test(character) ? 2 : 0;
}

const ascii = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code));
const beyondAscii = [
  "",
  "\u0080",
  "\u0085",
  "\u00a0",
  "\u00a7",
  "\u00e9",
  "\u0663",
  "\u2003",
  "\u2014",
  "\u2028",
  "\u20ac",
  "\u3000",
  "\ufeff",
  "\ud83d",
  "\ude00",
];

describe("character classes", () => {
  it("classify every ASCII character as the Unicode property expressions do", () => {
    expect(ascii.map((character) => characterGroup(character))).toEqual(
      ascii.map(unicodeCharacterGroup),
    );
    expect(ascii.map((character) => isWordCharacter(character))).toEqual(
      ascii.map((character) => /\p{L}|\p{N}/u.test(character)),
    );
    expect(ascii.map((character) => isWordCharacter(character))).toEqual(
      ascii.map((character) => /[\p{L}\p{N}]/u.test(character)),
    );
  });

  it("classify other characters, and none, with the same expressions", () => {
    for (const character of [undefined, ...beyondAscii]) {
      expect([character, characterGroup(character)]).toEqual([
        character,
        unicodeCharacterGroup(character),
      ]);
      expect([character, isWordCharacter(character)]).toEqual([
        character,
        /\p{L}|\p{N}/u.test(character ?? ""),
      ]);
    }
  });
});

it("reads a delimiter row only on a second line with a `|`", () => {
  expect(
    [
      "",
      "|",
      "a",
      "a | b",
      "a\nb",
      "a|b\n---",
      "a\n---",
      "a\n-|-",
      "a\n|-|",
      "a\r\n| --- |",
      "a\n| a |",
      "a\n> | - |",
      "|a\n|-\nc",
    ].map((text) => [text, misreadTable(text)]),
  ).toEqual([
    ["", false],
    ["|", false],
    ["a", false],
    ["a | b", false],
    ["a\nb", false],
    ["a|b\n---", false],
    ["a\n---", false],
    ["a\n-|-", true],
    ["a\n|-|", true],
    ["a\r\n| --- |", true],
    ["a\n| a |", false],
    ["a\n> | - |", true],
    ["|a\n|-\nc", true],
  ]);
});

const dialects: Dialect[] = ["github", "forgejo", "gitea", "commonmark", "obsidian", "vitepress"];
const rules = ["style/emphasis", "style/strong", "style/inline-code"];

const sources = [
  // Tildes, near the emphasis, inside it, elsewhere or in code.
  "*a* and __b__\n",
  "*a*~_b_ and *c*\n",
  "*a ~~b~~ c* and *d*\n",
  "*a ~b~ c* and __d__\n",
  "_f~*a*e_\n",
  "a~*b* c and x~_y_ z\n",
  "*a*~ and ~__b__\n",
  "__x__~y and *z*\n",
  "\\~*a* and *b*\\~\n",
  "`~` *a* and __b__\n",
  "*a*\n\n~x~ and ~~y~~\n",
  "| *a* | b~ |\n| - | - |\n| __c__ | ~d |\n",
  // Callouts and alerts, and `>` that starts no block quote.
  "> [!NOTE] *a\n> b*\n",
  "> [!tip] Title *x*\n> body *y* `c\n> d`\n",
  "> [!WARNING]\n> *a\n> b*\n",
  "> plain *a\n> b*\n",
  "a > b *c\nd* `e\nf`\n",
  "*a\nb* `c\nd`\n",
  "- > [!NOTE] *a\n  > b*\n",
  // Definitions and footnotes whose labels hold markers, in every container.
  "[*a*]: /u\n\n[_a_] and *a*\n",
  "> [*b*]: /u\n\n[_b_] and *b*\n",
  "- [*c*]: /u\n\n[_c_] and *c*\n",
  "1. > [*d*]: /u\n\n[_d_] and *d*\n",
  "[^*n*]: note\n\n[^_n_] and *n*\n",
  "[^x]: note\n\n    [*e*]: /u\n\n[_e_] and *e*[^x]\n",
  "a\n[*f*]: /u\n\n[_f_] and *f*\n",
  "| [*g*]: /u |\n| - |\n\n[_g_] and *g*\n",
  "# [*h*]: /u\n\n[_h_] and *h*\n",
  // Loose markers, HTML between delimiters, intraword underscores.
  "snake_case and *em*\n",
  "5 * 3 and *em*\n",
  "*a <i>b</i> c* and __d__\n",
  "*a\n<custom-tag/>\nb*\n",
  "a*b*c and __d__e\n",
  "\u00e9*b*\u00e9 and *\u00e9*\n",
];

function config(dialect: Dialect, enabled = rules): Config {
  return {
    extends: [],
    dialect,
    rules: Object.fromEntries(enabled.map((rule) => [rule, "warn"])),
  };
}

describe.each(dialects)("emphasis shortcuts in %s", (dialect) => {
  it.each(sources)("match the full path for %j", (source) => {
    const found = lint(source, { config: config(dialect) });

    // An empty syntax plugin walks every block for labels and callouts.
    expect(lint(source, { config: config(dialect), plugins: [emptySyntax] })).toEqual(found);
    expect(format(source, { config: config(dialect), plugins: [emptySyntax] })).toEqual(
      format(source, { config: config(dialect) }),
    );

    // A `~` in a paragraph of its own turns every tilde check on.
    const withTilde = lint(`${source}\n\`~\`\n`, { config: config(dialect) });
    expect(withTilde.filter((item) => item.start < source.length)).toEqual(found);

    // Each rule on its own finds what it finds beside the others.
    const alone = rules
      .flatMap((rule) => lint(source, { config: config(dialect, [rule]) }))
      .sort((a, b) => a.start - b.start || a.rule.localeCompare(b.rule));
    expect(alone).toEqual(
      [...found].sort((a, b) => a.start - b.start || a.rule.localeCompare(b.rule)),
    );
  });
});

describe("emphasis shortcuts with a plugin's nodes", () => {
  const emphasis = (source: string, plugin: ReturnType<typeof atPlugin>) =>
    lint(source, { config: config("github", ["style/emphasis"]), plugins: [plugin] }).map(
      (item) => [item.start, item.end],
    );

  it("find a definition that a plugin puts in a paragraph", () => {
    // `[_a_]` would match the definition's label once `*a*` changed. The
    // label is not in the source, where its `_` would be text to pair.
    const definition = atPlugin("atDefinition", (inner) => ({
      type: "definition",
      identifier: `_${inner}_`,
      label: `_${inner}_`,
      url: "/u",
      title: null,
    }));
    const text = atPlugin("atText", (value) => ({ type: "text", value }));
    expect(emphasis("@a@ [*a*]\n", definition)).toEqual([]);
    expect(emphasis("@a@ [*a*]\n", text)).toEqual([
      [5, 6],
      [7, 8],
    ]);
  });

  it("find a callout that a plugin makes without a `>`", () => {
    // Emphasis from the callout's title line onto the next line stays.
    const callout = atPlugin("atCallout", (inner) => ({
      type: "blockquote",
      children: [
        {
          type: "paragraph",
          children: [{ type: "text", value: inner }],
          position: {
            start: { line: 1, column: 2, offset: 1 },
            end: { line: 1, column: 9, offset: 8 },
          },
        },
      ],
    }));
    const text = atPlugin("atText", (value) => ({ type: "text", value }));
    expect(emphasis("@[!NOTE]@ *a\nb*\n", callout)).toEqual([]);
    expect(emphasis("@[!NOTE]@ *a\nb*\n", text)).toEqual([
      [10, 11],
      [14, 15],
    ]);
  });
});
