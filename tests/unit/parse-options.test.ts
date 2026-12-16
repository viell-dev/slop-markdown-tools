import { expect, it } from "vitest";
import { parse } from "../../src/index.js";
import type { ParseOptions } from "../../src/index.js";
import { emptySyntax } from "../support/syntax-plugins.js";
import { hasSyntaxPlugins } from "../../src/syntax/parse.js";

const source = "\uFEFF+++\na = 1\n+++\n- [x] a $b$ [[c]] [^d] **『e』**f\n\n[^d]: g\n";

it.each<ParseOptions>([
  { dialect: "commonmark" },
  { dialect: "codeberg", path: "docs/a.md" },
  { dialect: "obsidian", path: undefined, plugins: undefined, vitepress: undefined },
  { dialect: "github", plugins: [emptySyntax] },
  { dialect: "vitepress", path: "a.md", vitepress: { tasklist: false, math: true } },
])("parses the same with options as one object and one by one: %j", (options) => {
  const { dialect, path, plugins, vitepress } = options;
  const document = parse(source, options);
  expect(document).toEqual(parse(source, dialect, path, plugins, vitepress));
  expect(document.path).toBe(path ?? "document.md");
  expect(hasSyntaxPlugins(document)).toBe(plugins !== undefined);
});

it("rejects an unknown dialect in either form", () => {
  const dialect = "unknown" as ParseOptions["dialect"];
  expect(() => parse("a", { dialect })).toThrow("unknown");
  expect(() => parse("a", dialect)).toThrow("unknown");
});
