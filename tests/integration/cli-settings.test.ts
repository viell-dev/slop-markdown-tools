import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fixture, run } from "../support/cli.js";
import { parseExplanation, parseReport } from "../support/json.js";

/** The configuration in effect for `file`, as `config explain` prints it from `cwd`. */
function explain(cwd: string, file: string, args: string[], input?: string) {
  const result = run(cwd, ["config", "explain", file, ...args], input);
  expect(result.status, result.stderr).toBe(0);
  return { ...parseExplanation(result.stdout), stderr: result.stderr };
}
/** A run that fails as a usage or configuration error, with only `message` on stderr. */
function fails(cwd: string, args: string[], message: string, input?: string | Uint8Array) {
  const result = run(cwd, args, input);
  expect(result.status, args.join(" ")).toBe(2);
  expect(result.stdout, args.join(" ")).toBe("");
  expect(result.stderr, args.join(" ")).toBe(`mdrefine: ${message}\n`);
}
const long =
  "A paragraph that is long enough to need wrapping at forty columns, but not at eighty.\n";

describe("--extends", () => {
  it("replaces the configuration's presets, given with commas or repeated", async () => {
    const root = await fixture({
      "mdrefine.config.json": '{ "extends": ["obsidian"], "rules": { "style/emphasis": "off" } }',
      "note.md": "A note.\n",
    });
    const own = explain(root, "note.md", []);
    expect(own.effective.dialect).toBe("obsidian");
    expect(own.effective.rules["style/wrap"]).toBeUndefined();
    expect(own.commandLine).toBeUndefined();
    for (const args of [
      ["--extends", "recommended,github"],
      ["--extends", "recommended", "--extends", "github"],
      ["--extends", " recommended , github "],
    ]) {
      const explained = explain(root, "note.md", args);
      expect(explained.effective.dialect, args.join(" ")).toBe("github");
      expect(explained.effective.rules["style/wrap"]).toEqual(["warn", { width: 80 }]);
      // The configuration's own settings still apply after the presets.
      expect(explained.effective.rules["style/emphasis"]).toBe("off");
      expect(explained.commandLine).toEqual({ extends: ["recommended", "github"] });
    }
    // An empty list starts from no preset, as `"extends": []` does.
    const none = explain(root, "note.md", ["--extends", ""]);
    expect(none.effective.rules).toEqual({ "style/emphasis": "off" });
    fails(
      root,
      ["lint", "--extends", "recommended,gitlab"],
      '--extends: unknown preset "gitlab"; the presets are recommended, github, forgejo, codeberg, gitea, obsidian, and vitepress',
    );
  });
  it("collects --extends and --rule given before and after a subcommand", async () => {
    const root = await fixture({ "note.md": "A note.\n" });
    // From --entry on, which `audit` does not take, `reachability` reads the options itself.
    const audit = (before: string[], after: string[]) => [
      "audit",
      ...before,
      "reachability",
      "--entry",
      "note.md",
      ...after,
    ];
    fails(
      root,
      audit(["--extends", "recommended"], ["--extends", "gitlab"]),
      '--extends: unknown preset "gitlab"; the presets are recommended, github, forgejo, codeberg, gitea, obsidian, and vitepress',
    );
    for (const [before, after] of [
      [
        ["--rule", "style/wrap=warn"],
        ["--rule", "style/nope=warn"],
      ],
      [
        ["--rule", "style/nope=warn"],
        ["--rule", "style/wrap=warn"],
      ],
    ])
      fails(
        root,
        audit(before!, after!),
        "--rule style/nope=warn: unknown rule style/nope; mdrefine rules lists the rules",
      );
  });
});

describe("--rule", () => {
  const config = JSON.stringify({
    rules: { "style/wrap": ["warn", { width: 60, reportUnbreakable: true }] },
    overrides: [{ files: ["CHANGELOG.md"], rules: { "style/wrap": "off" } }],
  });
  it("patches a rule after the configuration's settings and before its overrides", async () => {
    const root = await fixture({
      "mdrefine.config.json": config,
      "note.md": long,
      "CHANGELOG.md": long,
    });
    // An option keeps the severity and the other options; a severity keeps the options.
    const width = explain(root, "note.md", ["--rule", "style/wrap.width=40"]);
    expect(width.effective.rules["style/wrap"]).toEqual([
      "warn",
      { width: 40, reportUnbreakable: true },
    ]);
    expect(width.commandLine).toEqual({
      rules: { "style/wrap": ["warn", { width: 40, reportUnbreakable: true }] },
    });
    const severity = explain(root, "note.md", ["--rule", "style/wrap=error"]);
    expect(severity.effective.rules["style/wrap"]).toEqual([
      "error",
      { width: 60, reportUnbreakable: true },
    ]);
    // Later ones apply to the result of earlier ones.
    const both = explain(root, "note.md", [
      "--rule",
      "style/wrap=off",
      "--rule",
      "style/wrap.width=50",
      "--rule",
      "style/wrap=error",
    ]);
    expect(both.effective.rules["style/wrap"]).toEqual([
      "error",
      { width: 50, reportUnbreakable: true },
    ]);
    // The override for the changelog still applies.
    expect(explain(root, "CHANGELOG.md", ["--rule", "style/wrap=warn"]).effective.rules).toEqual(
      expect.objectContaining({ "style/wrap": "off" }),
    );
    const written = run(root, ["format", "--write", "--rule", "style/wrap.width=40"]);
    expect(written.status, written.stderr).toBe(0);
    expect(written.stderr).toBe("2 file(s) processed; 1 written.\n");
    expect(await readFile(path.join(root, "note.md"), "utf8")).toBe(
      "A paragraph that is long enough to need\nwrapping at forty columns, but not at\neighty.\n",
    );
    expect(await readFile(path.join(root, "CHANGELOG.md"), "utf8")).toBe(long);
  });
  it("patches a preset's rule, with option values written as on the command line", async () => {
    const root = await fixture({ "note.md": "A note.\n" });
    const explained = explain(root, "note.md", [
      "--rule",
      "style/emphasis.marker=*",
      "--rule",
      'style/list-marker.marker="+"',
      "--rule",
      "style/wrap.reportUnbreakable=true",
      "--rule",
      "style/wrap.width=1e2",
    ]);
    expect(explained.effective.rules["style/emphasis"]).toEqual(["warn", { marker: "*" }]);
    expect(explained.effective.rules["style/list-marker"]).toEqual(["warn", { marker: "+" }]);
    expect(explained.effective.rules["style/wrap"]).toEqual([
      "warn",
      { width: 100, reportUnbreakable: true },
    ]);
    expect(explained.stderr).toBe("");
  });
  it("reads a plugin rule ID that holds a dot whole, with its options after a further dot", async () => {
    const schema = (name: string) =>
      `{type:"object",properties:{${name}:{type:"number"}},additionalProperties:false}`;
    const root = await fixture({
      "mdrefine.config.json":
        '{"plugins":["./plugin.mjs"],"rules":{"local/some":"warn","local/some.rule":"warn"}}',
      "plugin.mjs": `const rule = (schema) => ({kind:"problem",description:"Example",schema,check:()=>[]});
export default {name:"local",rules:{some:rule(${schema("size")}),"some.rule":rule(${schema("width")})}};`,
      "note.md": "A note.\n",
    });
    // The longest rule ID that the key starts with names the rule.
    const explained = explain(root, "note.md", [
      "--rule",
      "local/some.rule=off",
      "--rule",
      "local/some.rule.width=5",
      "--rule",
      "local/some.size=3",
    ]);
    expect(explained.commandLine).toEqual({
      rules: { "local/some.rule": ["off", { width: 5 }], "local/some": ["warn", { size: 3 }] },
    });
    fails(
      root,
      ["lint", "--rule", "local/some.rule=on"],
      '--rule local/some.rule=on: The severity is off, warn, or error, not "on"; set an option with <id>.<option>=<value>',
    );
    fails(
      root,
      ["lint", "--rule", "local/other.rule=off"],
      "--rule local/other.rule=off: unknown rule local/other; mdrefine rules lists the rules",
    );
  });
  it("says when an option is set for a rule that stays off", async () => {
    const root = await fixture({ "note.md": "A note.\n" });
    const args = ["lint", "--rule", "style/wrap=off", "--rule", "style/wrap.width=100"];
    const linted = run(root, args);
    expect(linted.status, linted.stderr).toBe(0);
    expect(linted.stderr).toBe(
      "mdrefine: --rule style/wrap.width=100: style/wrap is off, so the option takes effect only where the rule is turned on, as with --rule style/wrap=warn\n" +
        "1 file(s) linted; 0 error(s), 0 warning(s).\n",
    );
    expect(run(root, [...args, "--quiet"]).stderr).toBe(
      "1 file(s) linted; 0 error(s), 0 warning(s).\n",
    );
  });
  it("refuses a setting that cannot be used, naming the option", async () => {
    const root = await fixture({ "note.md": "A note.\n" });
    const form =
      "is invalid. Write <id>=<severity> or <id>.<option>=<value>, as in style/emphasis=off or style/wrap.width=100.";
    for (const text of ["style/wrap", "wrap=off", "/wrap=off", "style/=off", "style/wrap.=1"])
      fails(root, ["lint", "--rule", text], `option '--rule <setting>' argument '${text}' ${form}`);
    fails(
      root,
      ["lint", "--rule", "style/wrap=on"],
      `option '--rule <setting>' argument 'style/wrap=on' is invalid. The severity is off, warn, or error, not "on"; set an option with <id>.<option>=<value>.`,
    );
    fails(
      root,
      ["lint", "--rule", "style/nope=warn"],
      "--rule style/nope=warn: unknown rule style/nope; mdrefine rules lists the rules",
    );
    fails(
      root,
      ["format", "--rule", "style/wrap.width=10"],
      '--rule style/wrap.width=10: Invalid options for style/wrap: "width" must be at least 20',
    );
    fails(
      root,
      ["lint", "--rule", "style/wrap=error", "--rule", "style/wrap.bogus=1"],
      '--rule style/wrap=error, --rule style/wrap.bogus=1: Invalid options for style/wrap: unknown option "bogus"',
    );
  });
});

describe("the markdownlint fallback", () => {
  /** Where `rule` reports in each document, and at what severity, with `args`. */
  function findings(root: string, rule: string, args: string[]) {
    const result = run(root, ["lint", "--json", ...args]);
    expect(result.status, result.stderr).toBeLessThan(2);
    return Object.fromEntries(
      parseReport(result.stdout).files.map((file) => [
        file.path,
        file.diagnostics
          .filter((item) => item.rule === rule)
          .map((item) => `${item.line}:${item.column} ${item.severity}`),
      ]),
    );
  }
  it("reports the rules that --rule and --extends turn on", async () => {
    // markdownlint's MD013 converts to content/line-length, which leaves paragraphs alone.
    const root = await fixture({
      ".markdownlint.json": '{ "MD013": { "line_length": 50 } }',
      "note.md": `# Note\n\n${long}`,
    });
    expect(findings(root, "style/wrap", [])).toEqual({ "note.md": [] });
    // With the severity given, as without the fallback.
    expect(findings(root, "style/wrap", ["--rule", "style/wrap=error"])).toEqual({
      "note.md": ["3:1 error"],
    });
    expect(findings(root, "style/wrap", ["--extends", "recommended"])).toEqual({
      "note.md": ["3:1 warn"],
    });
    const explained = explain(root, "note.md", ["--rule", "style/wrap=error"]);
    expect(explained.effective.rules["style/wrap"]).toEqual(["error", {}]);
  });
  it("keeps the severity that --rule gives a rule converted from Prettier", async () => {
    const root = await fixture({
      ".prettierrc.json": '{ "proseWrap": "always", "printWidth": 40 }',
      "note.md": `# Note\n\n${long}`,
    });
    // The fallback reports Prettier's preferences as warnings.
    expect(findings(root, "style/wrap", [])).toEqual({ "note.md": ["3:1 warn"] });
    expect(findings(root, "style/wrap", ["--rule", "style/wrap=error"])).toEqual({
      "note.md": ["3:1 error"],
    });
    // Also when markdownlint's MD019 converts the rule at that severity already: the Setext
    // heading is only Prettier's preference.
    const mixed = await fixture({
      ".markdownlint.json": '{ "default": false, "MD019": true }',
      ".prettierrc.json": "{}",
      "note.md": "Title\n=====\n\nText.\n",
    });
    expect(findings(mixed, "style/heading", [])).toEqual({ "note.md": ["1:1 warn"] });
    expect(findings(mixed, "style/heading", ["--rule", "style/heading=error"])).toEqual({
      "note.md": ["1:1 error"],
    });
  });
  it("keeps off a rule whose check a configure-file comment turns off, with any presets", async () => {
    const root = await fixture({
      ".markdownlint.json": '{ "default": false, "MD049": { "style": "asterisk" } }',
      "note.md": '<!-- markdownlint-configure-file {"MD049": false} -->\n\nAn _a_ and *b* note.\n',
    });
    for (const args of [[], ["--extends", "recommended"], ["--rule", "style/emphasis=error"]])
      expect(findings(root, "style/emphasis", args), args.join(" ")).toEqual({ "note.md": [] });
    const formatted = run(root, ["format", "--check", "--extends", "recommended"]);
    expect(formatted.status, formatted.stderr).toBe(0);
  });
  it("keeps a change to a converted rule where comments convert the settings again", async () => {
    const note = "An _a_ and *b* note.\n";
    const root = await fixture({
      ".markdownlint.json": '{ "MD049": { "style": "asterisk" } }',
      "plain.md": `# Plain\n\n${note}`,
      "other.md": `# Other\n\n<!-- markdownlint-disable MD013 -->\n\n${note}`,
      "configured.md": `# Configured\n\n<!-- markdownlint-configure-file {"MD013": false} -->\n\n${note}`,
      "disabled.md": `# Disabled\n\n<!-- markdownlint-disable MD049 -->\n\n${note}`,
    });
    expect(findings(root, "style/emphasis", [])).toEqual({
      "configured.md": ["5:4 error", "5:6 error"],
      "disabled.md": [],
      "other.md": ["5:4 error", "5:6 error"],
      "plain.md": ["3:4 error", "3:6 error"],
    });
    // The change applies in every document, and markdownlint-disable still turns the rule off.
    expect(findings(root, "style/emphasis", ["--rule", "style/emphasis.marker=_"])).toEqual({
      "configured.md": ["5:12 error", "5:14 error"],
      "disabled.md": [],
      "other.md": ["5:12 error", "5:14 error"],
      "plain.md": ["3:12 error", "3:14 error"],
    });
  });
});

describe("configuration sources", () => {
  it("allows one of --config, --no-config, --config-inline, and --config-stdin", async () => {
    const root = await fixture({ "own.json": "{}", "note.md": "A note.\n" });
    const combined = (names: string) =>
      `${names} cannot be combined: each chooses the whole configuration.`;
    fails(
      root,
      ["lint", "--config", "own.json", "--no-config"],
      combined("--config and --no-config"),
    );
    fails(
      root,
      ["lint", "--no-config", "--config", "own.json"],
      combined("--no-config and --config"),
    );
    fails(
      root,
      ["format", "--config-inline", "{}", "--config-stdin", "--no-config"],
      combined("--config-inline, --config-stdin, and --no-config"),
    );
    // Before or after the subcommand, as config explain reads its options.
    fails(
      root,
      ["config", "--no-config", "explain", "--config-inline", "{}", "note.md"],
      combined("--no-config and --config-inline"),
    );
    fails(
      root,
      ["audit", "reachability", "--entry", "note.md", "--config", "own.json", "--config-stdin"],
      combined("--config and --config-stdin"),
      "{}",
    );
  });
  it("refuses a YAML file for --config, which reads JSON, JSONC, or JavaScript", async () => {
    const root = await fixture({ "own.yaml": "rules: {}\n", "note.md": "A note.\n" });
    for (const name of ["own.yaml", "missing.YML"])
      fails(
        root,
        ["lint", "--config", name],
        `--config reads JSON, JSONC, or JavaScript, not YAML: ${name} (pipe a YAML configuration to --config-stdin)`,
      );
  });
  it("uses the defaults with --no-config, and finds the root as without a configuration", async () => {
    const root = await fixture({
      ".markdownlint.json": '{ "emphasis-style": { "style": "asterisk" } }',
      "docs/mdrefine.config.json": '{ "rules": { "style/emphasis": "off" } }',
      "docs/note.md": "A *note*.\n",
    });
    const docs = path.join(root, "docs");
    const own = explain(docs, "note.md", []);
    expect(own.root).toBe(docs);
    expect(own.effective.rules["style/emphasis"]).toBe("off");
    const defaults = explain(docs, "note.md", ["--no-config"]);
    expect(defaults).toEqual({
      root,
      config: null,
      path: "docs/note.md",
      effective: explain(root, "docs/note.md", ["--config-inline", "{}"]).effective,
      stderr: "",
    });
    expect(defaults.effective.rules["style/emphasis"]).toEqual(["warn", { marker: "_" }]);
    // The markdownlint settings are not converted either, and --root still names the root.
    const linted = run(docs, ["lint", "--no-config", "--root", "."]);
    expect(linted.status, linted.stderr).toBe(0);
    expect(linted.stderr).toBe(
      'note.md:1:3: warn style/emphasis: Use "_" for emphasis.\n' +
        'note.md:1:8: warn style/emphasis: Use "_" for emphasis.\n' +
        "1 file(s) linted; 0 error(s), 2 warning(s).\n",
    );
  });
  it("reads a YAML or JSON configuration from --config-inline and --config-stdin", async () => {
    const root = await fixture({ "sub/note.md": long, "mdrefine.config.json": "{}" });
    const sub = path.join(root, "sub");
    const document = {
      extends: ["recommended", "github"],
      rules: { "style/wrap": ["warn", { width: 40 }] },
      overrides: [{ files: ["sub/**"], rules: { "style/emphasis": "off" } }],
    };
    const yaml =
      "{extends: [recommended, github], rules: {style/wrap: [warn, {width: 40}]}, overrides: [{files: [sub/**], rules: {style/emphasis: off}}]}";
    const block = `extends: [recommended, github]
rules:
  style/wrap: [warn, { width: 40 }]
overrides:
  - files: ["sub/**"] # from the workspace root
    rules: { style/emphasis: "off" }
`;
    for (const [args, input] of [
      [["--config-inline", yaml], undefined],
      [["--config-inline", JSON.stringify(document)], undefined],
      [
        ["--config-inline", `  {\n  // JSONC\n  ${JSON.stringify(document).slice(1, -1)},\n}`],
        undefined,
      ],
      [["--config-stdin"], block],
      // With a byte order mark and CRLF line endings, as Windows programs may write it.
      [
        ["--config-stdin"],
        `${String.fromCharCode(0xfeff)}${JSON.stringify(document, null, 2).replaceAll("\n", "\r\n")}\r\n`,
      ],
    ] as const) {
      const explained = explain(sub, "note.md", [...args], input);
      expect(explained.root, args[0]).toBe(root);
      expect(explained.config).toBeNull();
      expect(explained.commandLine).toEqual({ document });
      expect(explained.path).toBe("sub/note.md");
      expect(explained.effective.dialect).toBe("github");
      expect(explained.effective.rules["style/wrap"]).toEqual(["warn", { width: 40 }]);
      expect(explained.effective.rules["style/emphasis"]).toBe("off");
    }
    const formatted = run(sub, ["format", "--config-stdin", "--diff"], block);
    expect(formatted.status, formatted.stderr).toBe(0);
    expect(formatted.stdout).toContain("+A paragraph that is long enough to need\n");
    // A problem that shows when a document is prepared names the option too.
    fails(
      sub,
      ["lint", "--config-inline", "{rules: {style/wrap: [warn, {width: 5}]}}"],
      'Invalid configuration in --config-inline: Invalid options for style/wrap: "width" must be at least 20',
    );
  });
  it("checks the settings in config explain as lint does", async () => {
    const root = await fixture({
      "mdrefine.config.json":
        '{ "overrides": [{ "files": ["sub/**"], "rules": { "style/wrapp": "warn" } }] }',
      "note.md": "A note.\n",
      "sub/note.md": "A note.\n",
    });
    for (const command of [["lint"], ["config", "explain"]]) {
      fails(
        root,
        [...command, "note.md", "--config-inline", "{extends: [], rules: {style/wrapp: warn}}"],
        "Invalid configuration in --config-inline: Unknown rule: style/wrapp",
      );
      fails(
        root,
        [...command, "note.md", "--config-inline", "{rules: {style/wrap: [warn, {bogus: 1}]}}"],
        'Invalid configuration in --config-inline: Invalid options for style/wrap: unknown option "bogus"',
      );
      // An override's setting fails only for the documents that it applies to.
      fails(
        root,
        [...command, "sub/note.md"],
        `Invalid configuration in ${path.join(root, "mdrefine.config.json")}: Unknown rule: style/wrapp`,
      );
    }
    expect(explain(root, "note.md", []).effective.rules["style/wrapp"]).toBeUndefined();
  });
  it("says what is wrong with a configuration given as text", async () => {
    const root = await fixture({ "note.md": "A note.\n" });
    const inline = (text: string, message: string) =>
      fails(root, ["lint", "--config-inline", text], message);
    // JSON whose quotes a shell removed, as npm's .cmd launchers on Windows do.
    inline(
      "{rules:{style/wrap:[warn,{width:100}]}}",
      'Invalid YAML configuration in --config-inline: "width:100" is one name, because YAML ends an unquoted name at a colon only when a space follows it, as in "width: 100"',
    );
    inline(
      '{"rules": {"style/wrap": [warn]}}',
      'Invalid JSON configuration in --config-inline at line 1, column 27: "warn" is not valid JSON here',
    );
    inline(
      "rules:\n  style/wrap: [warn\n",
      "Invalid YAML configuration in --config-inline at line 3, column 1: Flow sequence in block collection must be sufficiently indented and end with a ]",
    );
    inline(
      "a: 1\na: 2",
      "Invalid YAML configuration in --config-inline at line 2, column 1: Map keys must be unique",
    );
    // Only JSON's kinds of value: a tag of YAML 1.1 is not read.
    inline(
      "!!binary aGk=",
      "Invalid YAML configuration in --config-inline at line 1, column 1: Unresolved tag: tag:yaml.org,2002:binary",
    );
    // A directive for YAML 1.1 would read off as false and 0100 as 64.
    inline(
      "%YAML 1.1\n---\nrules: {style/wrap: [warn, {width: 0100}]}",
      "Invalid YAML configuration in --config-inline at line 1, column 1: the %YAML 1.1 directive asks for YAML 1.1, but configuration text is YAML 1.2",
    );
    fails(
      root,
      ["lint", "--config-stdin"],
      "Invalid YAML configuration in --config-stdin at line 2, column 1: the %YAML 1.1 directive asks for YAML 1.1, but configuration text is YAML 1.2",
      "# Settings\n%YAML 1.1\n---\nrules: {style/emphasis: off}\n",
    );
    inline(
      "&a {rules: *a}",
      "Invalid YAML configuration in --config-inline at line 1, column 12: the alias *a stands inside the node it names, so its value would never end",
    );
    inline(
      "rules: {style/wrap: [warn, *size]}",
      "Invalid YAML configuration in --config-inline at line 1, column 28: the alias *size names no earlier anchor",
    );
    inline("# nothing", "--config-inline holds no configuration");
    inline(
      "[recommended]",
      "Invalid configuration in --config-inline: the configuration must be an object, not a list",
    );
    inline("{rulez: {}}", 'Invalid configuration in --config-inline: unknown setting "rulez"');
    // npm's .cmd launchers on Windows pass an argument only up to its first line break.
    const cut =
      ' (if the document had more lines, they were cut off: write it on one line, as in "{rules: {style/wrap: warn}}", or pipe it to --config-stdin)';
    inline(
      "rules:",
      `Invalid configuration in --config-inline: "rules" must be an object of rule IDs and their settings, not null${cut}`,
    );
    inline(
      "extends: [recommended]\nrules:",
      'Invalid configuration in --config-inline: "rules" must be an object of rule IDs and their settings, not null',
    );
    // In JSON as in YAML, "__proto__" names a setting rather than the prototype.
    for (const text of ['{"__proto__": {"extends": ["nope"]}}', "{__proto__: {extends: [nope]}}"])
      inline(text, 'Invalid configuration in --config-inline: unknown setting "__proto__"');
    inline(
      "{plugins: [./rules.mjs]}",
      "--config-inline cannot name plugins, which load from a configuration file's directory; name them in a file and use --config <file>",
    );
    fails(root, ["lint", "--config-stdin"], "--config-stdin holds no configuration", "");
    fails(
      root,
      ["lint", "--config-stdin"],
      "stdin is not UTF-8 text (byte 0xFF on line 1 is not valid UTF-8)",
      Uint8Array.of(0xff),
    );
  });
  it("refuses --config-stdin with a document from stdin", async () => {
    const root = await fixture({ "note.md": "A note.\n" });
    const message =
      "--config-stdin reads the configuration from stdin, so the document cannot come from there too.";
    fails(root, ["format", "--config-stdin", "-"], message, "{}");
    fails(root, ["lint", "--config-stdin", "--stdin-filepath", "note.md"], message, "{}");
  });
});
