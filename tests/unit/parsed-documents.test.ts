import { beforeEach, describe, expect, it, vi } from "vitest";
import * as syntax from "../../src/syntax/parse.js";
import { convertConfig, createWorkspace, format, lint, parse } from "../../src/index.js";
import type { Config, Dialect, Document, ParseOptions, ProcessOptions } from "../../src/index.js";
import { createRunWorkspace } from "../../src/workspace/index.js";
import { parsedAhead, shareParsed } from "../../src/workspace/parsed.js";
import type { ParsedAheadOptions } from "../../src/workspace/parsed.js";
import { emptySyntax } from "../support/syntax-plugins.js";

const spy = vi.spyOn(syntax, "parse");
beforeEach(() => {
  spy.mockClear();
});
/** The paths of the documents parsed since the last call, in order. */
const parsed = () => {
  // The spy has the types of the positional form only.
  const calls = spy.mock.calls as unknown as [string, ParseOptions][];
  const paths = calls.map(([, options]) => options.path);
  spy.mockClear();
  return paths;
};
const config: Config = { extends: ["recommended"] };
const broken = (source: string, options: ProcessOptions) =>
  lint(source, options)
    .filter((item) => item.rule === "links/valid")
    .map((item) => item.start);

describe("a document that links to itself (#1058)", () => {
  const source = "# Title\n\n[To](#title) and [nowhere](#missing).\n\n## Other\n";
  const at = source.indexOf("[nowhere]");
  it.each<Dialect>(["github", "commonmark", "forgejo", "gitea", "obsidian"])(
    "is parsed once to lint and format it in %s",
    (dialect) => {
      const options = () => ({
        path: "a.md",
        config: { ...config, dialect },
        workspace: createWorkspace({ "a.md": source }, { dialect }),
      });
      expect(broken(source, options())).toEqual([at]);
      expect(parsed()).toEqual(["a.md"]);
      expect(format(source, options()).output).toBe(source);
      expect(parsed()).toEqual(["a.md"]);
    },
  );
  it("is parsed once with a byte order mark", () => {
    const marked = "﻿" + source;
    const workspace = createWorkspace({ "a.md": marked });
    expect(broken(marked, { path: "a.md", config, workspace })).toEqual([at + 1]);
    expect(parsed()).toEqual(["a.md"]);
  });
  it("is checked against the workspace's text where that differs", () => {
    const workspace = createWorkspace({ "a.md": "# Missing\n" });
    expect(broken(source, { path: "a.md", config, workspace })).toEqual([source.indexOf("[To]")]);
    expect(parsed()).toEqual(["a.md", "a.md"]);
  });
  it.each<[string, ProcessOptions]>([
    ["with syntax plugins", { plugins: [emptySyntax] }],
    ["in another dialect", { config: { ...config, dialect: "gitea" } }],
  ])("is parsed again as a target when it was read %s", (_name, given) => {
    const workspace = createWorkspace({ "a.md": source }, { dialect: "github" });
    expect(broken(source, { path: "a.md", config, workspace, ...given })).toEqual([at]);
    expect(parsed()).toEqual(["a.md", "a.md"]);
  });
  it("does not stand for another document with the same text", () => {
    const workspace = createWorkspace({ "a.md": "[b](b.md#x)\n", "b.md": "[b](b.md#x)\n" });
    lint("[b](b.md#x)\n", { path: "a.md", config, workspace });
    expect(parsed()).toEqual(["a.md", "b.md"]);
  });
});

describe("a document parsed as a target before its turn (#1058)", () => {
  const files = { "a.md": "[b](b.md#b) [c](c.md#c)\n", "b.md": "# B\n", "c.md": "# C\n" };
  const names = Object.keys(files) as (keyof typeof files)[];
  const started = (options?: ParsedAheadOptions) => {
    const ahead = parsedAhead(names, options);
    const workspace = createRunWorkspace(files, {}, ahead);
    shareParsed(workspace, ahead);
    return { ahead, workspace };
  };
  it("is parsed once in a run that processes every document", () => {
    const { workspace } = started();
    for (const name of names)
      expect(broken(files[name], { path: name, config, workspace })).toEqual([]);
    expect(parsed()).toEqual(names);
  });
  it("is parsed again in a workspace of a host that promised no such run", () => {
    const workspace = createWorkspace(files);
    for (const name of names) lint(files[name], { path: name, config, workspace });
    expect(parsed()).toEqual(["a.md", "b.md", "c.md", "b.md", "c.md"]);
  });
  it("is parsed again when it does not fit in the limit", () => {
    const { workspace } = started({ limit: 1_500 });
    for (const name of names) lint(files[name], { path: name, config, workspace });
    expect(parsed()).toEqual(["a.md", "b.md", "c.md", "c.md"]);
  });
  it.each(["keeps another document", "starts another turn"])(
    "is released when memory is short as the run %s",
    (event) => {
      let short = false;
      // The limit has room for one document.
      const ahead = parsedAhead(["a.md", "b.md", "c.md", "d.md"], {
        limit: 1_500,
        short: () => short,
      });
      const keep = (path: string) => {
        ahead.keep(parse("# B\n", { dialect: "github", path }));
      };
      keep("b.md");
      short = true;
      if (event.startsWith("keeps")) keep("c.md");
      else ahead.take("", "github", "a.md");
      short = false;
      keep("d.md");
      for (const path of ["b.md", "c.md"])
        expect(ahead.take("# B\n", "github", path)).toBeUndefined();
      // Its own turn still gets a document when memory is short.
      short = true;
      expect(ahead.take("# B\n", "github", "d.md")?.path).toBe("d.md");
    },
  );
  it("is measured by its syntax tree rather than by its length", () => {
    const limit = 40_000;
    const fits = (source: string) => {
      const ahead = parsedAhead(["b.md"], { limit });
      ahead.keep(parse(source, { dialect: "github", path: "b.md" }));
      return ahead.take(source, "github", "b.md") !== undefined;
    };
    const table = "| a | b |\n| - | - |\n" + "| c | d |\n".repeat(50);
    expect(fits("Plain words. ".repeat(table.length / 13))).toBe(true);
    expect(fits(table)).toBe(false);
    // GitHub's file view reads this math as text, in a tree of its own.
    const prose = "*a* ".repeat(30);
    expect(fits(prose + "x\n")).toBe(true);
    expect(fits(prose + "$x$\n")).toBe(false);
  });
  it.each<[string, string, ProcessOptions]>([
    ["other text", "# B2\n", {}],
    ["another dialect", files["b.md"], { config: { ...config, dialect: "obsidian" } }],
    ["syntax plugins", files["b.md"], { plugins: [emptySyntax] }],
  ])("is parsed again for %s", (_name, text, given) => {
    const { workspace } = started();
    lint(files["a.md"], { path: "a.md", config, workspace });
    parsed();
    lint(text, { path: "b.md", config, workspace, ...given });
    expect(parsed()).toEqual(["b.md"]);
  });
  it("is kept until its turn and not after it", () => {
    const document = (path: string): Document => parse("# B\n", { dialect: "github", path });
    const { ahead } = started();
    const b = document("b.md");
    ahead.keep(b);
    expect(ahead.take("# B\n", "github", "b.md")).toBe(b);
    ahead.keep(b);
    expect(ahead.take("# B\n", "github", "b.md")).toBeUndefined();
    // A document that the run does not process has no turn to wait for.
    ahead.keep(document("other.md"));
    expect(ahead.take("# B\n", "github", "other.md")).toBeUndefined();
  });
});

it("parses for a markdownlint-configure-file comment only where one may be (#1058)", () => {
  const { config: converted, compatibility } = convertConfig({ markdownlint: { MD001: true } });
  const options = { config: converted, compatibility };
  lint("# Title\n", options);
  format("# Title\n", options);
  expect(parsed()).toHaveLength(2);
  const comment = '<!-- markdownlint-configure-file { "MD001": false } -->\n\n# One\n\n### Three\n';
  expect(lint(comment, options)).toEqual([]);
  expect(parsed()).toHaveLength(2);
  expect(lint(comment.slice(comment.indexOf("# One")), options)).toHaveLength(1);
});
