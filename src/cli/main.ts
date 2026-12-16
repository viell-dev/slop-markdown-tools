#!/usr/bin/env node
import { Command, CommanderError, InvalidArgumentError, Option } from "commander";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ConversionReport } from "../config/convert.js";
import { aliasesOf, dialectAliases, dialects } from "../config/dialects.js";
import type { WorkspaceDiscovery } from "../workspace/discovery.js";
import { listed, presetNames, ruleChange, type RuleChange } from "./flags.js";
import { errorMessage } from "../workspace/errors.js";
import { pathWithin, posixPath } from "../workspace/paths.js";
import { realOrSelf, realPathFor } from "../workspace/real-paths.js";
import type { Config, Diagnostic, DialectName, Plugin } from "../core/types.js";

interface Flags {
  competitorConfig?: boolean;
  /** False with `--no-config`. */
  config?: string | false;
  configInline?: string;
  configStdin?: boolean;
  extends?: string[];
  rule?: RuleChange[];
  root?: string;
  dialect?: DialectName;
  json?: boolean;
  check?: boolean;
  diff?: boolean;
  write?: boolean;
  stdinFilepath?: string;
  maxWarnings?: number;
  exclude?: string[];
  quiet?: boolean;
  /** False with `--no-warn-ignored`. */
  warnIgnored?: boolean;
  fix?: boolean;
}
const manifest = JSON.parse(
  await readFile(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8"),
) as { version: string };
// A reader that stops early, as `head` does, closes the pipe. The rest of the
// output then has nowhere to go: drop it, and let the run end with the exit code
// it would have had, so that a pipeline with `pipefail` still sees a failure.
for (const stream of [process.stdout, process.stderr])
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error;
    stream.write = () => true;
  });
// Keep command dependencies in the actions and their helpers: loading them
// only there cut `--help` and `--version` from about 0.9 s to 0.13 s in a
// same-machine comparison. Revisit this boundary if help needs data from a
// command at runtime.
// Subcommands inherit these settings, so they come before the commands.
const program = new Command()
  .name("mdrefine")
  .description("Lint, format, and audit Markdown with explicit dialects and configurable rules.")
  .version(manifest.version, "-V, --version", "Print the version")
  .helpOption("-h, --help", "Print help for the command")
  .helpCommand("help [command]", "Print help for a command")
  .configureHelp({ helpWidth: 80 })
  // Commander starts its messages with "error: ", the tool with its name.
  .configureOutput({
    outputError: (text, write) => write(`mdrefine: ${text.replace(/^error: /, "")}`),
  })
  // Throw instead of exiting, so that a usage error can end with code 2.
  .exitOverride();
const configOption = [
  "--config <file>",
  "Use this JSON, JSONC, or JavaScript configuration file instead of searching for one",
] as const;
const competitorOption = [
  "--no-competitor-config",
  "Do not fall back to markdownlint and Prettier configurations when no mdrefine configuration is found",
] as const;
/** The dialects, each with its other names, as in "forgejo (alias: codeberg)". */
const dialectList = dialects
  .map((dialect) => {
    const aliases = aliasesOf(dialect);
    return aliases.length ? `${dialect} (alias: ${aliases.join(", ")})` : dialect;
  })
  .join(", ");
/**
 * The options given that choose the whole configuration, in the order given.
 * `--config <file>` and `--no-config` set the same value, the last one given,
 * so their events tell them apart. The process parses one command line.
 */
const sources = new Set<string>();
/** The options that choose the configuration, the workspace, and the dialect. */
function workspaceOptions(command: Command): Command {
  return command
    .option(...configOption)
    .option(
      "--no-config",
      "Use the defaults: no configuration file, and no markdownlint or Prettier settings",
    )
    .option(
      "--config-inline <document>",
      'Use this YAML or JSON configuration instead of searching for one, as in "{extends: [recommended, github]}"',
    )
    .option(
      "--config-stdin",
      "Read a YAML or JSON configuration from stdin instead of searching for one",
    )
    .option(...competitorOption)
    .option(
      "--extends <presets>",
      "Replace the configuration's presets: names separated by commas (repeatable)",
      presetNames,
    )
    .option(
      "--rule <setting>",
      "Change a rule before the configuration's overrides apply: <id>=<severity> or <id>.<option>=<value> (repeatable)",
      ruleChange,
    )
    .option(
      "--root <directory>",
      "Workspace root (default: the configuration file's directory; without one, the Git repository or vault where the search stopped, else the current directory)",
    )
    .option(
      "--dialect <dialect>",
      `${dialectList} (when none is named: github, or obsidian inside a vault)`,
      (value: string) => {
        if (!Object.hasOwn(dialectAliases, value) && !(dialects as string[]).includes(value))
          throw new InvalidArgumentError(`The dialects are ${dialectList}.`);
        return value as DialectName;
      },
    )
    .on("option:config", () => sources.add("--config"))
    .on("option:no-config", () => sources.add("--no-config"))
    .on("option:config-inline", () => sources.add("--config-inline"))
    .on("option:config-stdin", () => sources.add("--config-stdin"));
}
function common(command: Command): Command {
  return (
    workspaceOptions(command)
      .option(
        "--exclude <path>",
        "Exclude an exact file or directory (repeatable)",
        (value: string, previous: string[] = []) => [...previous, value],
      )
      .option("--json", "Machine-readable output")
      .option("--quiet", "Report errors only: leave warnings out of the report and its counts")
      .option(
        "--no-warn-ignored",
        "Do not warn about named files and directories that are skipped as ignored",
      )
      .option(
        "--stdin-filepath <file>",
        "Read stdin as this file, for its configuration and reports",
      )
      .option(
        "--max-warnings <count>",
        "Fail when warning count exceeds this nonnegative integer",
        (value: string) => {
          const number = Number(value);
          if (!Number.isInteger(number) || number < 0)
            throw new Error("--max-warnings must be a nonnegative integer.");
          return number;
        },
      )
      // Not an option: `run` answers it with the option that does what it asks for.
      .addOption(new Option("--fix").hideHelp())
  );
}
/**
 * The options of a subcommand and of the commands above it, as
 * `optsWithGlobals` gives them, with each repeatable configuration option
 * collected from every level, outermost first, where `optsWithGlobals` keeps
 * only the outermost level's. Of another option given at two levels, the outer
 * level's value wins. A command also reads its own options after a
 * subcommand's name, though, so in `config --dialect gitea explain --dialect
 * obsidian` both belong to `config`, and the later one wins.
 */
function nestedFlags<T extends Flags>(command: Command): T {
  const levels: Command[] = [];
  for (let level: Command | null = command; level; level = level.parent) levels.unshift(level);
  const flags = command.optsWithGlobals<T>();
  const extended = levels.flatMap((level) => level.opts<Flags>().extends ?? []);
  const rules = levels.flatMap((level) => level.opts<Flags>().rule ?? []);
  return {
    ...flags,
    ...(extended.length ? { extends: extended } : {}),
    ...(rules.length ? { rule: rules } : {}),
  };
}
/** The text on stdin, which must be UTF-8. */
async function readStdin(): Promise<string> {
  const { decodeText, NotUtf8Error } = await import("../workspace/encoding.js");
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  try {
    return decodeText(Buffer.concat(chunks), "stdin");
  } catch (error) {
    if (error instanceof NotUtf8Error)
      throw new Error(`stdin is not UTF-8 text (${error.reason})`, { cause: error });
    throw error;
  }
}
/**
 * `error`, with a hint where `--config-inline` is one line that ends in a name
 * without a value: on Windows, npm's .cmd launchers, which npx runs, pass an
 * argument only up to its first line break.
 */
function cutOff(error: unknown, document: { name: string; text: string } | undefined): unknown {
  if (
    !(error instanceof Error) ||
    document?.name !== "--config-inline" ||
    /[\r\n]/.test(document.text) ||
    !/:\s*$/.test(document.text)
  )
    return error;
  return new Error(
    `${error.message} (if the document had more lines, they were cut off: write it on one line, as in "{rules: {style/wrap: warn}}", or pipe it to --config-stdin)`,
    { cause: error },
  );
}
/**
 * The configuration and workspace root that the options name: one source of
 * the whole configuration, then the adjustments of `--extends`, `--dialect`,
 * and `--rule`. They are applied to a copy, because an .mjs configuration may
 * export a frozen object. `commandLine` holds what the command line set, for
 * `config explain`.
 */
async function workspace(flags: Flags) {
  if (sources.size > 1)
    throw new Error(
      `${listed([...sources])} cannot be combined: each chooses the whole configuration.`,
    );
  // Only the command line's own documents are YAML; a file would fail as invalid JSON.
  if (typeof flags.config === "string" && /\.ya?ml$/i.test(flags.config))
    throw new Error(
      `--config reads JSON, JSONC, or JavaScript, not YAML: ${flags.config} (pipe a YAML configuration to --config-stdin)`,
    );
  const [{ checkRoot }, { loadConfig, loadConfigWithoutFile }, { adjust }] = await Promise.all([
    import("../workspace/discovery.js"),
    import("../config/load.js"),
    import("./settings.js"),
  ]);
  // Without this check the first thing to fail would be the search for a
  // configuration file in the root, with a message about a file the user never named.
  if (flags.root !== undefined) await checkRoot(flags.root);
  const start = path.resolve(flags.root ?? ".");
  const document =
    flags.configInline !== undefined
      ? { name: "--config-inline", text: flags.configInline }
      : flags.configStdin
        ? { name: "--config-stdin", text: await readStdin() }
        : undefined;
  const loaded =
    document || flags.config === false
      ? await loadConfigWithoutFile(start, document, flags.root).catch((error: unknown) => {
          throw cutOff(error, document);
        })
      : await loadConfig({
          start,
          file: flags.config,
          competitorFallback: flags.competitorConfig,
          root: flags.root,
        });
  // Notices about the run, not findings: --quiet leaves them out, as it leaves out warnings.
  if (loaded.conversion && !flags.quiet)
    for (const line of competitorNotices(loaded.conversion, loaded.root))
      process.stderr.write(`mdrefine: ${line}\n`);
  const adjusted = adjust(
    loaded.config,
    {
      ...(flags.extends ? { extends: flags.extends } : {}),
      ...(flags.dialect ? { dialect: flags.dialect } : {}),
      ...(flags.rule ? { rules: flags.rule } : {}),
    },
    loaded.plugins,
  );
  if (!flags.quiet)
    for (const line of adjusted.notices) process.stderr.write(`mdrefine: ${line}\n`);
  const { config } = adjusted;
  const converted = loaded.conversion?.sources.map((file) => fromRoot(loaded.root, file));
  configuration = {
    config,
    plugins: loaded.plugins,
    ...(loaded.file
      ? { name: `in ${flags.config || loaded.file}` }
      : document
        ? { name: `in ${document.name}` }
        : converted?.length
          ? { name: `converted from ${converted.join(", ")}` }
          : {}),
  };
  const commandLine = {
    ...(document ? { document: loaded.config } : {}),
    ...(flags.extends ? { extends: flags.extends } : {}),
    ...(flags.dialect ? { dialect: flags.dialect } : {}),
    ...(Object.keys(adjusted.rules).length ? { rules: adjusted.rules } : {}),
  };
  return {
    ...loaded,
    config,
    // The fallback reports a Prettier preference as a warning, unless --rule chose the severity.
    ...(loaded.compatibility && adjusted.severities.length
      ? { compatibility: { ...loaded.compatibility, hostSeverities: adjusted.severities } }
      : {}),
    ...(Object.keys(commandLine).length ? { commandLine } : {}),
  };
}
/** The configuration of the run, to name in an error that it causes later. */
let configuration: { config: Config; plugins: Plugin[]; name?: string } | undefined;
/**
 * Whether `error` is the configuration's own problem, such as an unknown rule
 * or invalid rule options, which surfaces when a document's settings are
 * prepared. The configuration is prepared again, as a whole and with each
 * override applied, to find the same message.
 */
async function configurationFault(error: unknown): Promise<boolean> {
  if (!configuration?.name || !(error instanceof Error)) return false;
  const { prepare, ruleRegistry } = await import("../core/rule-registry.js");
  const { config, plugins } = configuration;
  // A plugin's own invalid rule is the plugin's problem, which its message names.
  try {
    ruleRegistry(plugins);
  } catch {
    return false;
  }
  const variants = [
    config,
    ...(config.overrides ?? []).map((override) => ({
      ...config,
      overrides: [{ ...override, files: ["**"] }],
    })),
  ];
  return variants.some((variant) => {
    try {
      prepare({ config: variant, plugins, path: "document.md" });
      return false;
    } catch (problem) {
      return problem instanceof Error && problem.message === error.message;
    }
  });
}
/** A path from the workspace root with forward slashes, or as it is when it lies outside. */
function fromRoot(root: string, file: string): string {
  return pathWithin(root, file) || file;
}
/**
 * One line for each competitor configuration file found and not used, and one
 * for the settings that apply; `config explain` prints the details.
 */
function competitorNotices(conversion: ConversionReport, root: string): string[] {
  const lines = conversion.unused.map(
    ({ file, reason }) => `not using ${fromRoot(root, file)}: ${reason}`,
  );
  if (!conversion.sources.length)
    lines.push(
      "no mdrefine configuration and no usable markdownlint or Prettier configuration, so the defaults apply (opt out of the search: --no-competitor-config)",
    );
  else {
    const tools = [
      (conversion.compatibility.markdownlint ||
        conversion.sources.some((file) => path.basename(file).includes("markdownlint"))) &&
        "markdownlint",
      conversion.compatibility.prettier && "Prettier",
    ].filter(Boolean);
    const notes = conversion.omitted.length + conversion.conflicts.length;
    lines.push(
      `no mdrefine configuration; using ${tools.join(" and ")} settings from ${conversion.sources.map((file) => fromRoot(root, file)).join(", ")} (${notes} conversion note(s): mdrefine config explain <file>; opt out: --no-competitor-config)`,
    );
  }
  return lines;
}
/**
 * The path of `file`, which need not exist, from the workspace root, with
 * forward slashes, or undefined when it lies outside. Both are located through
 * their real paths, as discovery locates files, so that a root reached through
 * a link still holds the files below it.
 */
async function workspacePath(root: string, file: string): Promise<string | undefined> {
  return pathWithin(await realOrSelf(root), await realPathFor(file, "lenient"));
}
/** The refusal of an input outside the workspace, with the root and the option that chooses another. */
function outsideWorkspace(input: string, root: string): Error {
  return new Error(
    `Input is outside the workspace: ${input} (the workspace root is ${root}; --root chooses another)`,
  );
}
/** The library's diagnostics for a document that it could not process as configured. */
const failures = new Set(["engine/unsafe-format", "engine/rule-error", "engine/code-formatter"]);
interface Report {
  path: string;
  changed?: boolean;
  diagnostics: Diagnostic[];
  output?: string;
}
type RunMode = "lint" | "format";

/** A document that formatting changed, before and after. */
interface Change {
  file: string;
  before: string;
  after: string;
}

/** The errors and warnings that a run reports. */
interface DiagnosticCounts {
  errors: number;
  warnings: number;
}

/**
 * Stops with an error for options that cannot be combined. Returns the inputs,
 * stdin when `--stdin-filepath` comes without paths, and whether stdin is one.
 */
function checkRunFlags(mode: RunMode, inputs: string[], flags: Flags) {
  // ESLint and markdownlint-cli2 fix with --fix, Prettier with --write.
  if (flags.fix)
    throw new Error(
      mode === "lint"
        ? "unknown option '--fix': lint never changes files; 'mdrefine format --write' applies the fixes."
        : "unknown option '--fix': format writes its changes with --write.",
    );
  if (mode === "lint" && (flags.write || flags.check))
    throw new Error(
      `lint never changes files; use 'mdrefine format --${flags.write ? "write" : "check"}' instead.`,
    );
  if (flags.write && (flags.check || flags.diff))
    throw new Error("--write cannot be combined with --check or --diff.");
  if (flags.stdinFilepath !== undefined) {
    if (inputs.some((input) => input !== "-"))
      throw new Error("Use --stdin-filepath with no paths or with - to read stdin.");
    if (inputs.length === 0) inputs = ["-"];
  }
  const stdin = inputs.includes("-");
  if (stdin && flags.exclude?.length) throw new Error("--exclude cannot be combined with stdin.");
  if (stdin && flags.configStdin)
    throw new Error(
      "--config-stdin reads the configuration from stdin, so the document cannot come from there too.",
    );
  return { inputs, stdin };
}

/** A diagnostic about a whole file, at its start. */
function fileDiagnostic(rule: string, message: string): Diagnostic {
  return { start: 0, message, rule, severity: "error", line: 1, column: 1 };
}

/** Lints or formats each selected document, and collects its report and any change. */
async function processDocuments(
  mode: RunMode,
  discovery: WorkspaceDiscovery,
  compatibility: ConversionReport["compatibility"] | undefined,
  { stdin, check }: { stdin: boolean; check: Flags["check"] },
) {
  const [{ refusal, refusalText }, { NotUtf8Error }, processor] = await Promise.all([
    import("../workspace/access.js"),
    import("../workspace/encoding.js"),
    // Each mode loads only the module that processes its documents.
    mode === "lint"
      ? import("../core/engine.js").then(({ lint }) => ({ mode: "lint" as const, lint }))
      : import("../code/format.js").then(({ formatWithCode }) => ({
          mode: "format" as const,
          formatWithCode,
        })),
  ]);
  const compatibilityWarnings = new Set<string>();
  const reports: Report[] = [];
  const changes: Change[] = [];
  // Selected files that the system refused to let the tool read, or that are not UTF-8 text.
  const unread: string[] = [];
  for (const name of discovery.selected) {
    const options = {
      ...discovery.options(name),
      compatibility,
      onCompatibilityWarning: (message: string) => {
        if (!compatibilityWarnings.has(message)) {
          compatibilityWarnings.add(message);
          process.stderr.write(`mdrefine: ${message}\n`);
        }
      },
    };
    let source: string;
    try {
      source = discovery.read(name);
    } catch (error) {
      // Report the file and carry on with the others; any other error is a fault.
      const code = refusal(error);
      const problem = code
        ? `could not be read (${refusalText(code)})`
        : error instanceof NotUtf8Error
          ? `is not UTF-8 text (${error.reason})`
          : undefined;
      if (!problem) throw error;
      unread.push(name);
      reports.push({
        path: name,
        ...(mode === "format" ? { changed: false } : {}),
        diagnostics: [
          fileDiagnostic(
            "engine/unreadable-file",
            `The file ${problem} and was not ${mode === "lint" ? "linted" : "formatted"}.`,
          ),
        ],
      });
      continue;
    }
    if (processor.mode === "lint")
      reports.push({ path: name, diagnostics: processor.lint(source, options) });
    else {
      const result = await processor.formatWithCode(source, { ...options, cwd: discovery.root });
      reports.push({
        path: name,
        changed: result.changed,
        diagnostics: result.diagnostics,
        ...(stdin && !check ? { output: result.output } : {}),
      });
      if (result.changed) changes.push({ file: name, before: source, after: result.output });
    }
  }
  return { reports, changes, unread };
}

/**
 * Writes each changed document, and adds a diagnostic to its report where it
 * could not be written; returns the documents written and those not written.
 */
async function writeChanges(root: string, changes: readonly Change[], reports: readonly Report[]) {
  const { replacementFailure, replacementProblem, writeFormatted } =
    await import("../workspace/writes.js");
  // Changed files that could not be written, each reported for its file.
  const unwritten: string[] = [];
  const refuse = (file: string, message: string) => {
    unwritten.push(file);
    reports
      .find((report) => report.path === file)!
      .diagnostics.unshift(fileDiagnostic("engine/unwritable-file", `${message}.`));
  };
  // The files that were written, in the order of the report.
  const written: string[] = [];
  for (const change of changes) {
    const file = path.join(root, change.file);
    // A file that may not be written, such as a read-only one, is left alone.
    const problem = await replacementProblem(file);
    if (problem) {
      refuse(change.file, `${problem}; the file is unchanged`);
      continue;
    }
    try {
      await writeFormatted(file, change.before, change.after);
      written.push(change.file);
    } catch (error) {
      const failure = replacementFailure(error);
      if (!failure) throw error;
      refuse(change.file, failure);
    }
  }
  return { written, unwritten };
}

/** Writes the text report: skipped inputs, output or diffs, diagnostics, and the summary. */
async function printTextReport({
  mode,
  discovery,
  flags,
  stdin,
  showsDiff,
  stdinSource,
  reports,
  changes,
  unread,
  written,
  unwritten,
  counts: { errors, warnings },
}: {
  mode: RunMode;
  discovery: WorkspaceDiscovery;
  flags: Flags;
  stdin: boolean;
  showsDiff: boolean;
  stdinSource: string | undefined;
  reports: readonly Report[];
  changes: readonly Change[];
  unread: number;
  written: number;
  unwritten: number;
  counts: DiagnosticCounts;
}) {
  const { isIgnoredInput, skippedMessage } = await import("../workspace/files.js");
  // Text names documents from the current directory, as Prettier does, so
  // that a terminal or an editor opens them from where the command ran.
  const here = await realOrSelf(process.cwd());
  const shown = (name: string) => posixPath(path.relative(here, path.join(discovery.root, name)));
  // Warnings about the run, not about a document: they do not change the exit status.
  // A caller that passes every changed file can leave out those about ignored ones.
  for (const item of discovery.skipped)
    if (flags.warnIgnored !== false || !isIgnoredInput(item))
      process.stderr.write(`mdrefine: warning: ${skippedMessage(item, shown)}\n`);
  // An ignored document from stdin comes back unchanged, as in Prettier, so
  // that an editor that replaces its text with the output loses nothing.
  if (stdin && mode === "format" && !flags.check && !flags.diff)
    process.stdout.write(reports[0]?.output ?? stdinSource ?? "");
  else if (showsDiff && changes.length) {
    const { unifiedDiff } = await import("./diff.js");
    for (const change of changes) {
      const displayPath = shown(change.file);
      process.stdout.write(
        unifiedDiff(`a/${displayPath}`, `b/${displayPath}`, change.before, change.after),
      );
    }
  }
  // Display paths and writes per diagnostic accounted for about 5% of a
  // 500-file lint profile. Revisit batching if diagnostics become streamed.
  for (const report of reports) {
    if (!report.diagnostics.length) continue;
    const displayPath = shown(report.path);
    process.stderr.write(
      report.diagnostics
        .map(
          (item) =>
            `${displayPath}:${item.line}:${item.column}: ${item.severity} ${item.rule}: ${item.message}\n`,
        )
        .join(""),
    );
  }
  // The files to fix when a check fails, as Prettier's --check lists them.
  if (mode === "format" && flags.check && !flags.diff && !stdin)
    for (const change of changes) process.stderr.write(`${shown(change.file)}\n`);
  if (!stdin) {
    // Lint changes nothing, so its summary counts what it reported instead.
    const outcome =
      mode === "lint"
        ? `${errors} error(s), ${warnings} warning(s)`
        : flags.write
          ? `${written} written`
          : `${changes.length} would change`;
    process.stderr.write(
      `${discovery.selected.length - unread} file(s) ${mode === "lint" ? "linted" : "processed"}; ${outcome}${unread ? `; ${unread} could not be read` : ""}${unwritten ? `; ${unwritten} could not be written` : ""}.\n`,
    );
  }
}

/** 2 for a failure to operate, 1 for findings or changes that a check fails on, else 0. */
function exitStatus(
  mode: RunMode,
  flags: Flags,
  {
    stdin,
    failed,
    unwritten,
    changed,
  }: {
    stdin: boolean;
    failed: boolean;
    unwritten: number;
    changed: number;
  },
  { errors, warnings }: DiagnosticCounts,
): number {
  const tooManyWarnings = flags.maxWarnings !== undefined && warnings > flags.maxWarnings;
  if (failed || unwritten > 0) return 2;
  const checksForChanges =
    flags.check || (mode === "format" && !stdin && !flags.write && !flags.diff);
  return errors > 0 || tooManyWarnings || (checksForChanges && changed > 0) ? 1 : 0;
}

async function run(mode: RunMode, supplied: string[], flags: Flags) {
  const { inputs, stdin } = checkRunFlags(mode, supplied, flags);
  const { root, ...loaded } = await workspace(flags);
  if (stdin && (inputs.length !== 1 || flags.write))
    throw new Error(
      mode === "lint"
        ? "stdin must be the only input."
        : "stdin must be the only input and cannot be combined with --write.",
    );
  /** The text read from stdin, by the name it is given in the workspace. */
  let documents: Record<string, string> | undefined;
  if (stdin) {
    const name = await workspacePath(root, flags.stdinFilepath ?? path.join(root, "stdin.md"));
    if (name === undefined) throw new Error("--stdin-filepath must be within the workspace.");
    // There is no file to report text that is not UTF-8 for, and nothing else to process.
    documents = { [name]: await readStdin() };
  }
  // Paths on the command line are relative to the working directory, and no
  // path selects the whole workspace; stdin is the only document then. Ignore
  // rules apply to the path that `--stdin-filepath` names, as to a named file,
  // and not to the default name.
  const [{ discoverFrom }, { OutsideWorkspace }] = await Promise.all([
    import("../workspace/discovery.js"),
    import("../workspace/files.js"),
  ]);
  const discovery = await discoverFrom(
    {
      root,
      ...(stdin ? { inputs: [] } : inputs.length ? { inputs } : {}),
      exclude: flags.exclude ?? [],
      config: loaded.config,
      plugins: loaded.plugins,
      ...(documents ? { documents } : {}),
    },
    process.cwd(),
    { ignoreDocuments: flags.stdinFilepath !== undefined, processAll: true },
  ).catch((error: unknown) => {
    throw error instanceof OutsideWorkspace ? outsideWorkspace(error.input, root) : error;
  });
  // Skipped inputs and stdin already say what happened, and JSON reports an empty
  // file list; the notice explains only a selection that silently came up empty.
  if (discovery.selected.length === 0 && discovery.skipped.length === 0 && !flags.json && !stdin)
    process.stderr.write("mdrefine: No documents selected.\n");
  const { reports, changes, unread } = await processDocuments(
    mode,
    discovery,
    loaded.compatibility,
    {
      stdin,
      check: flags.check,
    },
  );
  // A document that could not be read, had a rule refused or failing on it, or
  // could not be written is a failure to operate, reported for its own file,
  // and the run ends with status 2. Files do not depend on one another's
  // content, so every other changed document is still written, and so is the
  // result of one with a refused or failing rule, which the engine checked.
  const failed =
    unread.length > 0 ||
    reports.some((report) => report.diagnostics.some((item) => failures.has(item.rule)));
  const { written, unwritten } =
    flags.write && changes.length
      ? await writeChanges(discovery.root, changes, reports)
      : { written: [], unwritten: [] };
  const showsDiff = mode === "format" && !flags.write && (!flags.check || !!flags.diff);
  // As in ESLint, --quiet leaves warnings out of the report and of what counts them.
  if (flags.quiet)
    for (const report of reports)
      report.diagnostics = report.diagnostics.filter((item) => item.severity !== "warn");
  const diagnostics = reports.flatMap((report) => report.diagnostics);
  const count = (severity: Diagnostic["severity"]) =>
    diagnostics.filter((item) => item.severity === severity).length;
  const counts = { errors: count("error"), warnings: count("warn") };
  if (flags.json)
    process.stdout.write(
      JSON.stringify(
        {
          version: manifest.version,
          mode,
          // The files' paths are relative to it, for programs to join.
          root,
          files: reports,
          written,
          ...(discovery.skipped.length ? { skipped: discovery.skipped } : {}),
        },
        null,
        2,
      ) + "\n",
    );
  else
    await printTextReport({
      mode,
      discovery,
      flags,
      stdin,
      showsDiff,
      stdinSource: Object.values(documents ?? {})[0],
      reports,
      changes,
      unread: unread.length,
      written: written.length,
      unwritten: unwritten.length,
      counts,
    });
  if (showsDiff && !stdin && !flags.json && changes.length > 0)
    process.stderr.write("Use --write to apply formatting changes.\n");
  process.exitCode = exitStatus(
    mode,
    flags,
    { stdin, failed, unwritten: unwritten.length, changed: changes.length },
    counts,
  );
}

common(
  program
    .command("lint")
    .argument("[paths...]", "Files, directories, or glob patterns to select, or - for stdin"),
)
  .description("Report the findings of the enabled rules; never writes")
  .addOption(new Option("--write").hideHelp())
  .addOption(new Option("--check").hideHelp())
  .action((inputs: string[], flags: Flags) => run("lint", inputs, flags));
common(
  program
    .command("format")
    .argument("[paths...]", "Files, directories, or glob patterns to select, or - for stdin"),
)
  .description("Format documents: check with a diff (default), list changes, or write")
  .option("--check", "Fail if formatting changes would be needed, and name the files")
  .option("--diff", "Preview the diff; changes alone exit 0 (with --check, exit 1)")
  .option("--write", "Write the formatting changes to the files")
  .action((inputs: string[], flags: Flags) => run("format", inputs, flags));
const auditCommand = workspaceOptions(
  program.command("audit").description("Audit workspace navigation; never writes documents"),
);
workspaceOptions(
  auditCommand
    .command("reachability")
    .description("Find Markdown documents unreachable from explicit entry pages"),
)
  .requiredOption(
    "--entry <path>",
    "Entry document relative to the workspace root (repeatable)",
    (value: string, previous: string[] = []) => [...previous, value],
  )
  .option(
    "--exclude <path>",
    "Exclude an exact file or directory from findings, retaining transit links (repeatable)",
    (value: string, previous: string[] = []) => [...previous, value],
  )
  .option("--json", "Machine-readable audit and coverage report")
  .addHelpText(
    "after",
    `
The complete workspace is audited, regardless of the current directory. Entries must
be eligible Markdown documents. Ignores and --exclude affect findings; readable
linked documents may still carry navigation. Unknown navigation suppresses unreachable
findings. External URLs and generated site navigation are outside this source graph.

Exit codes: 0 complete with no findings; 1 complete with unreachable documents;
2 invalid input or incomplete audit. No documents are written.

Example: mdrefine audit reachability --entry README.md --entry docs/index.md --json`,
  )
  .action(async (_flags: unknown, command: Command) => {
    const flags = nestedFlags<Flags & { entry: string[] }>(command);
    const [{ root, config, plugins }, { auditReachability }] = await Promise.all([
      workspace(flags),
      import("../audit/reachability.js"),
    ]);
    const report = await auditReachability({
      root,
      entries: flags.entry,
      config,
      plugins,
      ...(flags.exclude ? { exclude: flags.exclude.map((item) => path.resolve(item)) } : {}),
    });
    if (flags.json)
      process.stdout.write(
        JSON.stringify(
          { version: manifest.version, mode: "audit-reachability", ...report },
          null,
          2,
        ) + "\n",
      );
    else {
      process.stdout.write(
        `Reachability from ${report.entries.join(", ")} (${report.documents.length} eligible documents).\n`,
      );
      for (const problem of report.problems)
        process.stderr.write(
          `${problem.path}${problem.line ? `:${problem.line}${problem.column ? `:${problem.column}` : ""}` : ""}: ${problem.message}\n`,
        );
      for (const name of report.unreachable)
        process.stdout.write(`${name}: Not reachable from the configured entry pages.\n`);
      process.stdout.write(
        report.complete
          ? `${report.unreachable.length} unreachable document(s).\n`
          : "Audit incomplete; unreachable findings were withheld.\n",
      );
    }
    process.exitCode = report.complete ? (report.unreachable.length ? 1 : 0) : 2;
  });
// The options belong to `config`, which reads them before or after `explain`;
// `explain` repeats them so that its help lists them.
const configCommand = workspaceOptions(
  program.command("config").description("Inspect or convert the configuration"),
);
workspaceOptions(
  configCommand
    .command("explain")
    .description("Print, as JSON, the configuration in effect for one document")
    .argument("<file>", "The document, which need not exist"),
).action(async (file: string, _flags: unknown, command: Command) => {
  const flags = nestedFlags(command);
  const [
    { root, config, plugins, conversion, commandLine, file: source },
    { prepare },
    { assumedDialect },
    { enclosingVault },
  ] = await Promise.all([
    workspace(flags),
    import("../core/rule-registry.js"),
    import("../workspace/discovery.js"),
    import("../workspace/vault.js"),
  ]);
  const name = await workspacePath(root, file);
  if (name === undefined) throw outsideWorkspace(file, root);
  // The search for the document's vault starts from the root's real path too.
  const actual = await realOrSelf(root);
  process.stdout.write(
    JSON.stringify(
      {
        root,
        config: source ?? null,
        ...(conversion ? { conversion } : {}),
        ...(commandLine ? { commandLine } : {}),
        path: name,
        // Checked as lint and format check it, so that what they refuse fails here too.
        effective: prepare({
          config,
          path: name,
          plugins,
          defaultDialect: assumedDialect(await enclosingVault(path.join(actual, name))),
        }).config,
      },
      null,
      2,
    ) + "\n",
  );
});
configCommand
  .command("convert")
  .description("Convert markdownlint and Prettier configurations to mdrefine.config.jsonc")
  .option(
    "--root <directory>",
    "Directory to search from and to write to (default: search from the current directory, and write where lint looks for the workspace's configuration)",
  )
  .option(
    "--write",
    "Create mdrefine.config.jsonc and print its path; an existing mdrefine configuration there is an error",
  )
  .action(async (_flags: unknown, command: Command) => {
    // The options of `config` choose the configuration that `explain` reads.
    // Conversion reads only competitor configurations, so they would do nothing here.
    const inherited = command.parent!.opts<Flags>();
    const misplaced = [
      typeof inherited.config === "string" && "--config",
      inherited.config === false && "--no-config",
      inherited.configInline !== undefined && "--config-inline",
      inherited.configStdin && "--config-stdin",
      inherited.extends && "--extends",
      inherited.rule && "--rule",
      inherited.dialect !== undefined && "--dialect",
      inherited.competitorConfig === false && "--no-competitor-config",
    ].filter(Boolean);
    if (misplaced.length)
      throw new Error(
        `config convert does not take ${misplaced.join(", ")}: it reads only markdownlint and Prettier configurations. The options that choose or change the configuration belong to config explain.`,
      );
    const flags = command.optsWithGlobals<Flags>();
    const [
      { checkRoot },
      { searchConfig, configFiles },
      { exists },
      { loadCompetitorConfig },
      { resolveConfig },
    ] = await Promise.all([
      import("../workspace/discovery.js"),
      import("../config/load.js"),
      import("../workspace/access.js"),
      import("../config/competitors.js"),
      import("../config/resolve.js"),
    ]);
    if (flags.root !== undefined) await checkRoot(flags.root);
    const start = path.resolve(flags.root ?? ".");
    const search = await searchConfig(start);
    // Without --root, the configuration goes where `lint` run from here looks for
    // the workspace's configuration, so that it replaces the fallback it converts.
    const destination =
      flags.root !== undefined
        ? start
        : search.file
          ? path.dirname(search.file)
          : search.fallbackRoot;
    // From the current directory, as the destination was found from it.
    const shown = (file: string) => posixPath(path.relative(process.cwd(), file)) || ".";
    if (flags.write)
      for (const name of configFiles)
        if (await exists(path.join(destination, name)))
          throw new Error(
            `Existing mdrefine configuration: ${shown(path.join(destination, name))}; config convert --write creates one only where there is none.`,
          );
    const report = await loadCompetitorConfig({
      directories: search.directories,
      executeScripts: true,
      destination,
    });
    if (!report) throw new Error("No markdownlint or Prettier configuration found.");
    if (!report.sources.length)
      throw new Error(
        `No usable markdownlint or Prettier configuration: ${report.unused.map(({ file, reason }) => `not using ${fromRoot(destination, file)}: ${reason}`).join("; ")}.`,
      );
    resolveConfig({ config: report.config });
    const text = JSON.stringify(report.config, null, 2) + "\n";
    const target = path.join(destination, "mdrefine.config.jsonc");
    if (flags.write) await writeFile(target, text, { flag: "wx" });
    else process.stdout.write(text);
    for (const message of [
      ...report.sources.map((file) => `converted ${fromRoot(destination, file)}`),
      ...report.unused.map(
        ({ file, reason }) => `not using ${fromRoot(destination, file)}: ${reason}`,
      ),
      ...report.omitted,
      ...report.conflicts,
      ...report.suggestions,
    ])
      process.stderr.write(`mdrefine: ${message}\n`);
    process.stderr.write(
      "mdrefine: markdownlint and Prettier inline comments and pragmas apply during fallback only, are not converted, and have no effect with an mdrefine configuration; use mdrefine-disable comments instead.\n",
    );
    if (flags.write) process.stderr.write(`mdrefine: created ${shown(target)}\n`);
  });
program
  .command("rules")
  .description("List the built-in rules and those of the configuration's plugins")
  .option(...configOption)
  .option(...competitorOption)
  .option("--root <directory>", "Directory to search for configuration")
  .option("--json", "Print the list as JSON")
  .action(async (flags: Flags) => {
    const [{ checkRoot }, { loadConfig }, { ruleRegistry }] = await Promise.all([
      import("../workspace/discovery.js"),
      import("../config/load.js"),
      import("../core/rule-registry.js"),
    ]);
    if (flags.root !== undefined) await checkRoot(flags.root);
    const loaded = await loadConfig({
      start: path.resolve(flags.root ?? "."),
      // `rules` has no --no-config.
      file: flags.config || undefined,
      competitorFallback: flags.competitorConfig,
    });
    const { plugins } = loaded;
    // Sorted by ID, as the rules reference lists them, plugin rules among the built-in ones.
    const rules = Object.entries(ruleRegistry(plugins))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([id, rule]) => ({ id, kind: rule.kind, description: rule.description }));
    if (flags.json) process.stdout.write(JSON.stringify({ rules }, null, 2) + "\n");
    else
      for (const rule of rules)
        // One line per rule, even when a plugin's description has line breaks or tabs.
        process.stdout.write(
          `${rule.id}\t${rule.kind}\t${rule.description.replace(/\s+/g, " ")}\n`,
        );
  });
// Keep the selection scope, exit codes and short examples available without
// opening the docs. Each footer stays within 80 columns.
const selection = `Without paths, the whole workspace is selected, including documents outside the
current directory. Read stdin with - or with --stdin-filepath <file> alone.`;
const footers: Record<string, string> = {
  "": `
Start with mdrefine lint and mdrefine format; mdrefine help <command> describes
each command. Configuration: mdrefine config explain <file> and config convert.`,
  lint: `
${selection}

Exit codes: 0 no errors; 1 errors, or more warnings than --max-warnings;
2 usage, configuration or run failure.

Examples:
  mdrefine lint                      Report the findings in every document
  mdrefine lint docs README.md       Only these paths
  mdrefine lint --max-warnings 0     Also fail on warnings
  mdrefine lint --no-config          The defaults, ignoring configuration files`,
  format: `
${selection}
Stdin prints the formatted document unless --check or --diff is given.
--json reports the results without the diff. Formatting also reports problem
rules; errors that remain exit 1.

Exit codes: 0 nothing to change, or the changes were written, previewed with
--diff, or printed from stdin; 1 changes needed, errors remain, or more
warnings than --max-warnings; 2 usage, configuration or run failure.

Examples:
  mdrefine format                    Check every document and show the diff
  mdrefine format --write            Apply the changes
  mdrefine format --check            List the documents that would change
  mdrefine format --stdin-filepath a.md  Format stdin as a.md
  mdrefine format --extends recommended,github  Use only these presets
  mdrefine format --rule style/wrap.width=100   Wrap at 100 columns`,
  rules: `
Exit codes: 0 success; 2 usage or configuration failure.

Examples:
  mdrefine rules                     List the rules
  mdrefine rules --json              The same list as JSON`,
  config: `
Exit codes: 0 success; 2 usage or configuration failure.

Examples:
  mdrefine config explain notes/a.md  Show one document's configuration
  mdrefine config convert --write     Convert other tools' settings`,
  explain: `
Exit codes: 0 success; 2 usage or configuration failure.

Example:
  mdrefine config explain notes/a.md`,
  convert: `
Exit codes: 0 success; 2 usage or configuration failure, or nothing to convert.

Examples:
  mdrefine config convert            Print the converted configuration
  mdrefine config convert --write    Create the configuration file`,
};
program.addHelpText("after", footers[""]!);
for (const command of [...program.commands, ...configCommand.commands]) {
  const footer = footers[command.name()];
  if (footer) command.addHelpText("after", footer);
}
const args = process.argv.slice(2);
try {
  if (args[0] === "check" || args[0] === "fix")
    throw new Error(
      `Unknown command '${args[0]}'; use 'mdrefine format --${args[0] === "check" ? "check" : "write"}' instead.`,
    );
  // Commander routes only one level of its implicit help command.
  if (args[0] === "help" && args.length > 2) {
    let command = program;
    for (const name of args.slice(1)) {
      const child = command.commands.find((child) => child.name() === name);
      if (!child) throw new Error(`Unknown help command: ${args.slice(1).join(" ")}`);
      command = child;
    }
    command.help();
  } else await program.parseAsync();
} catch (error) {
  // Commander has printed the help, the version, or what is wrong with the
  // command line. Help and the version succeed; a usage error ends with code 2,
  // as in ESLint and Prettier, so that it does not pass for findings.
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode === 0 ? 0 : 2;
    // Help printed in place of a missing or unknown command can read as a fault
    // in the setup; say what was missing.
    const asError = error.code === "commander.help" && error.exitCode !== 0;
    if (asError && !args.length)
      process.stderr.write("mdrefine: no command given; try mdrefine lint\n");
    // Commander prints the whole help for `help bogus` without saying what was
    // wrong, where `mdrefine bogus` says it.
    else if (asError && args[0] === "help" && args.length === 2)
      process.stderr.write(`mdrefine: unknown command '${args[1]}'\n`);
    // `config` with options but no command, as `config --root .`, too.
    else if (
      asError &&
      args[0] === "config" &&
      !args.some((arg) => ["explain", "convert", "help"].includes(arg))
    )
      process.stderr.write("mdrefine: config needs a command: explain or convert\n");
    else if (
      asError &&
      args[0] === "audit" &&
      !args.some((arg) => ["reachability", "help"].includes(arg))
    )
      process.stderr.write("mdrefine: audit needs a command: reachability\n");
  } else {
    // A rule setting that cannot be used is found while a document is processed.
    const where = (await configurationFault(error))
      ? `Invalid configuration ${configuration!.name}: `
      : "";
    process.stderr.write(`mdrefine: ${where}${errorMessage(error)}\n`);
    process.exitCode = 2;
  }
}
