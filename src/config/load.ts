import { access, constants, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { parseTree, printParseErrorCode } from "jsonc-parser";
import type { Node, ParseError } from "jsonc-parser";
import { parseDocument, visit } from "yaml";
import type { Config, Plugin } from "../core/types.js";
import { configProblem, validateConfig } from "./resolve.js";
import { reservedPluginName } from "../core/engine.js";
import { errorMessage } from "../workspace/errors.js";
import { posixPath } from "../workspace/paths.js";
import { exists, pathError, refusal, refusalText } from "../workspace/access.js";
import { isVault } from "../workspace/vault.js";
import { splitByteOrderMark } from "../syntax/parse.js";
import { lineBreaks } from "../syntax/source.js";

import type { CompetitorCompatibility, ConversionReport } from "./convert.js";

/** A loaded configuration, its workspace, plugins, and optional conversion provenance. */
export interface LoadedConfig {
  /**
   * Report when the competitor fallback found competitor configuration. When
   * none of it could be used, its `sources` is empty and the defaults apply.
   */
  conversion?: ConversionReport;
  /** Pass to lint/format to honor competitor comments during fallback. */
  compatibility?: CompetitorCompatibility;
  /** Validated configuration data. */
  config: Config;
  /** Plugin objects loaded from an mdrefine configuration. */
  plugins: Plugin[];
  /** Absolute workspace root. */
  root: string;
  /** Absolute mdrefine configuration filename, absent for fallback. */
  file?: string;
}
/** The names of the configuration files that the search finds; one directory may hold one. */
export const configFiles = ["jsonc", "json", "mjs", "js", "cjs"].map(
  (extension) => `mdrefine.config.${extension}`,
);
/**
 * Whether Node.js loads `file` as JavaScript. A `.js` file is an ES module or
 * CommonJS as Node.js decides from the nearest `package.json`; either way,
 * importing it gives its default export or its `module.exports`.
 */
const isScript = (file: string) => /\.[cm]?js$/i.test(file);
/** The 1-based line and column, in UTF-16 code units, of `offset` in `text`. */
function position(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (const match of lineBreaks(text.slice(0, offset))) {
    line++;
    start = match.index + match[0].length;
  }
  return { line, column: offset - start + 1 };
}
const syntaxProblems: Partial<Record<ReturnType<typeof printParseErrorCode>, string>> = {
  InvalidNumberFormat: "the number is not written as JSON writes numbers",
  PropertyNameExpected: "a property name in double quotes is expected",
  ValueExpected: "a value is expected",
  ColonExpected: "a colon is expected",
  CommaExpected: "a comma is expected",
  CloseBraceExpected: "a closing brace is expected",
  CloseBracketExpected: "a closing bracket is expected",
  EndOfFileExpected: "the file should end here",
  InvalidCommentToken: "a .json file cannot hold comments; name it .jsonc to keep them",
  UnexpectedEndOfComment: "the comment is not closed",
  UnexpectedEndOfString: "the string is not closed on its line",
  UnexpectedEndOfNumber: "the number is incomplete",
  InvalidUnicode: "the Unicode escape is invalid",
  InvalidEscapeCharacter: "the escape sequence is invalid",
  InvalidCharacter: "a control character in a string must be escaped",
};
/** A JSON syntax error in plain words. */
function syntaxProblem(text: string, error: ParseError): string {
  const code = printParseErrorCode(error.error);
  // Text such as an unquoted name or a single-quoted string, which JSON does not have.
  if (code === "InvalidSymbol")
    return `${JSON.stringify(text.slice(error.offset, error.offset + Math.min(error.length, 40)))} is not valid JSON here`;
  return syntaxProblems[code] ?? code;
}
/**
 * Read JSONC with each key as an own property, including "__proto__", which
 * jsonc-parser's parse() would assign to the prototype.
 */
function readJsonc(
  text: string,
  name: string,
  { disallowComments }: { disallowComments: boolean },
): unknown {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true, disallowComments });
  // The errors after the first mostly follow from it, as the parser recovers.
  const [first] = errors;
  if (first) {
    const { line, column } = position(text, first.offset);
    throw new Error(
      `Invalid JSON configuration in ${name} at line ${line}, column ${column}: ${syntaxProblem(text, first)}`,
    );
  }
  return tree && treeValue(tree);
}
function treeValue(node: Node): unknown {
  if (node.type === "array") return (node.children ?? []).map(treeValue);
  if (node.type !== "object") return node.value as unknown;
  const value: Record<string, unknown> = {};
  for (const property of node.children ?? []) {
    const [name, item] = property.children ?? [];
    // A later duplicate replaces an earlier one, as with `parse`.
    if (name && item)
      Object.defineProperty(value, name.value as string, {
        value: treeValue(item),
        enumerable: true,
        writable: true,
        configurable: true,
      });
  }
  return value;
}
/**
 * Shared directory walk for conversion and ordinary configuration loading.
 * With `configs` false, configuration files are passed over, and the walk
 * stops only at a repository, a vault, or the top of the file system.
 */
export async function searchConfig(start: string, configs = true) {
  const directories: string[] = [];
  let file: string | undefined;
  let fallbackRoot = path.resolve(start);
  let directory = path.resolve(start);
  for (;;) {
    directories.push(directory);
    const found: string[] = [];
    let boundary: boolean;
    try {
      if (configs)
        for (const name of configFiles)
          if (await exists(path.join(directory, name))) found.push(path.join(directory, name));
      // A repository or an Obsidian vault is a workspace of its own.
      boundary =
        !found.length &&
        ((await exists(path.join(directory, ".git"))) || (await isVault(directory)));
    } catch (error) {
      // Default rules must not take the place of a configuration that may be there.
      const code = refusal(error);
      if (!code) throw error;
      throw new Error(
        `Cannot look for a configuration file in ${directory} (${refusalText(code)})`,
        { cause: error },
      );
    }
    if (found.length > 1)
      throw new Error(`Multiple mdrefine configuration files in ${directory}. Use --config.`);
    if (found.length) {
      file = found[0];
      break;
    }
    if (boundary) {
      fallbackRoot = directory;
      break;
    }
    if (path.dirname(directory) === directory) break;
    directory = path.dirname(directory);
  }
  return { directories, file, fallbackRoot };
}
/** What `loadConfig` loads, and from where. */
export interface LoadConfigOptions {
  /**
   * The directory that the search for a configuration file starts in, going
   * up; the current directory when omitted. Not used with `file`.
   */
  start?: string | undefined;
  /**
   * The configuration file to load instead of searching for one, absolute or
   * relative to the current directory. An empty name searches, as none does.
   */
  file?: string | undefined;
  /**
   * Whether to convert markdownlint and Prettier configuration, without
   * running any, when the search finds no mdrefine configuration; `true` when
   * omitted.
   */
  competitorFallback?: boolean | undefined;
  /**
   * The workspace root, which converted file patterns become relative to. When
   * omitted, it is the configuration file's directory, else the repository or
   * vault where the search stopped, else `start`.
   */
  root?: string | undefined;
}
/**
 * Search for and load mdrefine settings as the CLI does, or convert competitor
 * configuration in their place, without running it.
 */
export function loadConfig(options?: LoadConfigOptions): Promise<LoadedConfig>;
/** @deprecated Pass one options object: `{ start, file, competitorFallback, root }`. */
export function loadConfig(
  start: string,
  explicit?: string,
  competitorFallback?: boolean,
  workspaceRoot?: string,
): Promise<LoadedConfig>;
export function loadConfig(
  options: LoadConfigOptions | string = {},
  file?: string,
  competitorFallback?: boolean,
  root?: string,
): Promise<LoadedConfig> {
  return load(
    typeof options === "string" ? { start: options, file, competitorFallback, root } : options,
  );
}
async function load({
  start = ".",
  file: explicit,
  competitorFallback = true,
  root: workspaceRoot,
}: LoadConfigOptions): Promise<LoadedConfig> {
  const directories: string[] = [];
  let file = explicit ? path.resolve(explicit) : undefined;
  let fallbackRoot = path.resolve(start);
  if (!file) {
    const search = await searchConfig(start);
    directories.push(...search.directories);
    file = search.file;
    fallbackRoot = search.fallbackRoot;
  }
  if (workspaceRoot !== undefined) fallbackRoot = path.resolve(workspaceRoot);

  if (!file && competitorFallback) {
    const { loadCompetitorConfig } = await import("./competitors.js");
    const conversion = await loadCompetitorConfig({
      directories,
      destination: fallbackRoot,
      fallback: true,
    });
    // Files that were found but could not be used contribute nothing, and the defaults apply.
    if (conversion && !conversion.sources.length)
      return { config: {}, plugins: [], root: fallbackRoot, conversion };
    if (conversion) {
      const problem = configProblem(conversion.config);
      if (problem)
        throw new Error(
          `Invalid configuration converted from ${conversion.sources.map((source) => posixPath(path.relative(fallbackRoot, source))).join(", ")}: ${problem}`,
        );
      validateConfig(conversion.config);
      return {
        config: conversion.config,
        plugins: [],
        root: fallbackRoot,
        conversion,
        compatibility: conversion.compatibility,
      };
    }
  }
  // The file as the user named it, or where the search found it; an empty
  // name searches, as no name does.
  const shown = explicit || file;
  let value: unknown = {};
  if (file && shown) {
    let text = "";
    const script = isScript(file);
    try {
      if (!(await stat(file)).isFile())
        throw new Error(`Configuration file is not a file: ${shown}`);
      // A script is read by Node.js itself; its refusal would not name the file.
      if (script) await access(file, constants.R_OK);
      else text = await readFile(file, "utf8");
    } catch (error) {
      throw pathError("Configuration file", shown, error);
    }
    if (script) {
      try {
        value = ((await import(pathToFileURL(file).href)) as { default: unknown }).default;
      } catch (error) {
        throw new Error(`Cannot load configuration file ${shown}: ${errorMessage(error)}`, {
          cause: error,
        });
      }
    } else {
      // RFC 8259 lets a parser ignore a byte order mark, which some Windows
      // programs write at the start of a UTF-8 file; error offsets count after it.
      value = readJsonc(splitByteOrderMark(text)[1], shown, {
        disallowComments: file.endsWith(".json"),
      });
    }
    const problem = configProblem(value);
    if (problem) throw new Error(`Invalid configuration in ${shown}: ${problem}`);
  }
  validateConfig(value);
  const root = file && workspaceRoot === undefined ? path.dirname(file) : fallbackRoot;
  const plugins: Plugin[] = [];
  // Only a configuration file can name plugins, so there is a file to resolve them from.
  if (file)
    for (const specifier of value.plugins ?? []) plugins.push(await loadPlugin(specifier, file));
  return { config: value, plugins, root, ...(file ? { file } : {}) };
}

/**
 * The configuration for a run without a configuration file: the defaults, or
 * the configuration that `document` holds, a text that the command line gave
 * and names, as in `--config-inline`. Nothing is searched for or converted. The
 * workspace root is `workspaceRoot`, or else found as without a configuration
 * file: the repository or vault where the upward search stops.
 */
export async function loadConfigWithoutFile(
  start: string,
  document?: { name: string; text: string },
  workspaceRoot?: string,
): Promise<LoadedConfig> {
  const root =
    workspaceRoot !== undefined
      ? path.resolve(workspaceRoot)
      : (await searchConfig(start, false)).fallbackRoot;
  if (!document) return { config: {}, plugins: [], root };
  const { name } = document;
  const value = configText(document.text, name);
  if (value === null) throw new Error(`${name} holds no configuration`);
  if (typeof value === "object" && Object.hasOwn(value, "plugins"))
    throw new Error(
      `${name} cannot name plugins, which load from a configuration file's directory; name them in a file and use --config <file>`,
    );
  const problem = configProblem(value);
  if (problem) throw new Error(`Invalid configuration in ${name}: ${problem}`);
  validateConfig(value);
  return { config: value, plugins: [], root };
}
/**
 * How configuration text is read as YAML: version 1.2, whose core schema has
 * only JSON's kinds of value, without the tags of YAML 1.1 such as `!!binary`.
 * A tag that is not resolved is a warning, which the readers refuse.
 */
const yamlOptions = {
  version: "1.2",
  prettyErrors: false,
  resolveKnownTags: false,
} as const;
/**
 * The value of YAML text, read as `yamlOptions` says, or the first problem
 * with it and the offset where it is. Besides syntax, the problems are tags and
 * directives that the readers have no use for, a `%YAML` directive for another
 * version, whose values read differently, and aliases whose value is missing or
 * would never end.
 */
export function yamlValue(text: string): { value: unknown } | { problem: string; offset?: number } {
  const document = parseDocument(text, yamlOptions);
  // A warning is about a tag or a directive that the configuration has no use for.
  const [first] = [...document.errors, ...document.warnings];
  if (first) return { problem: first.message, offset: first.pos[0] };
  // The option is only the default: a directive chooses YAML 1.1, where off is false and 0100 is 64.
  const version = document.directives?.yaml.version ?? "1.2";
  if (version !== "1.2") {
    const offset = text.search(/^%YAML\b/m);
    return {
      problem: `the %YAML ${version} directive asks for YAML ${version}, but configuration text is YAML 1.2`,
      ...(offset < 0 ? {} : { offset }),
    };
  }
  let problem: { problem: string; offset?: number } | undefined;
  visit(document, {
    Alias(_, alias) {
      const target = alias.resolve(document);
      const offset = alias.range ? { offset: alias.range[0] } : {};
      if (!target)
        problem = { problem: `the alias *${alias.source} names no earlier anchor`, ...offset };
      // An alias can name only an earlier node, so a cycle holds an alias inside the node it names.
      else if (
        alias.range &&
        target.range &&
        alias.range[0] >= target.range[0] &&
        alias.range[0] < target.range[2]
      )
        problem = {
          problem: `the alias *${alias.source} stands inside the node it names, so its value would never end`,
          ...offset,
        };
      return problem ? visit.BREAK : undefined;
    },
  });
  if (problem) return problem;
  try {
    return { value: document.toJS({ maxAliasCount: 100 }) as unknown };
  } catch (error) {
    return { problem: errorMessage(error) };
  }
}
/**
 * The value of a configuration given as text: a YAML 1.2 document, which JSON
 * is too. Text that starts as a JSON object is read as JSONC instead, whose
 * errors say more about JSON. `name` says where the text came from.
 */
function configText(text: string, name: string): unknown {
  const source = splitByteOrderMark(text)[1];
  // A quoted name or a comment after the opening brace.
  if (/^\s*\{\s*(?:"|\/[/*])/.test(source))
    return readJsonc(source, name, { disallowComments: false });
  const read = yamlValue(source);
  if ("problem" in read) {
    if (read.offset === undefined)
      throw new Error(`Invalid YAML configuration in ${name}: ${read.problem}`);
    const { line, column } = position(source, read.offset);
    throw new Error(
      `Invalid YAML configuration in ${name} at line ${line}, column ${column}: ${read.problem}`,
    );
  }
  const { value } = read;
  // JSON whose double quotes a shell removed, as Windows does through npm's
  // .cmd launchers, still reads as YAML, with names such as "width:100".
  const joined = colonName(value);
  if (joined !== undefined)
    throw new Error(
      `Invalid YAML configuration in ${name}: ${JSON.stringify(joined)} is one name, because YAML ends an unquoted name at a colon only when a space follows it, as in "width: 100"`,
    );
  return value;
}
/** The first name in a mapping of `value`, at any depth, that holds a colon. */
function colonName(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  for (const [key, item] of Object.entries(value)) {
    if (!Array.isArray(value) && key.includes(":")) return key;
    const inner = colonName(item);
    if (inner !== undefined) return inner;
  }
  return undefined;
}

/**
 * The options of `NODE_OPTIONS`, split as Node.js splits them: at spaces, except inside double
 * quotes, where a backslash takes the next character literally.
 */
function splitNodeOptions(value: string): string[] {
  const options: string[] = [];
  let quoted = false;
  let fresh = true;
  for (let index = 0; index < value.length; index++) {
    let character = value[index]!;
    if (quoted && character === "\\" && index + 1 < value.length) character = value[++index]!;
    else if (character === " " && !quoted) {
      fresh = true;
      continue;
    } else if (character === '"') {
      quoted = !quoted;
      continue;
    }
    // Like Node.js, an option starts with its first character, so `""` alone is none.
    if (fresh) options.push(character);
    else options[options.length - 1] += character;
    fresh = false;
  }
  return options;
}
/**
 * The conditions Node.js applies to the `exports` of a package it imports: its defaults, as of
 * Node.js 22.12, with `module-sync` taken from the runtime's require(esm) feature state.
 * `--conditions` (`-C`) adds one and `--no-addons` takes `node-addons` away, on the command line
 * or in `NODE_OPTIONS`. Node.js has no supported way to ask for the complete condition set or
 * to resolve from another file, so the other conditions are worked out here.
 */
export function importConditions(
  execArgv: readonly string[] = process.execArgv,
  nodeOptions: string | undefined = process.env.NODE_OPTIONS,
): Set<string> {
  const conditions = new Set(["node", "import"]);
  if (process.features.require_module) conditions.add("module-sync");
  conditions.add("node-addons");
  const options = [...splitNodeOptions(nodeOptions ?? ""), ...execArgv];
  for (let index = 0; index < options.length; index++) {
    const option = options[index]!;
    // Node.js takes the value after `=` or as the next option; `-C` only as the next.
    const named = /^--conditions(?:=(.*))?$/s.exec(option);
    if (named || option === "-C") {
      const condition = named?.[1] ?? options[++index];
      if (condition) conditions.add(condition);
    } else if (option === "--no-addons") conditions.delete("node-addons");
    else if (option === "--addons") conditions.add("node-addons");
  }
  return conditions;
}

/** The URL of the module that `specifier` names in the configuration file `file`. */
async function locatePlugin(specifier: string, file: string): Promise<string> {
  // A path is taken as written, not as a URL, so "%", "#", and "?" in a file name stay literal.
  if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
    const named = path.resolve(path.dirname(file), specifier);
    // Node.js's reason for a file that is not there ends with the importing file, which
    // here is this one and means nothing to the user.
    // The check's own failure, such as a refusal, names the path and is reported as it is.
    if (!(await exists(named)) || !(await stat(named)).isFile())
      throw new Error(`no file at ${named}`);
    return pathToFileURL(named).href;
  }
  // Loaded only here, so that a run that names no package does not pay for the resolver.
  const { moduleResolve } = await import("import-meta-resolve");
  try {
    // The module is imported, so its name is resolved as an import written in the
    // configuration file would be: a package's `import` entry wins over its `require` entry.
    return moduleResolve(specifier, pathToFileURL(file), importConditions()).href;
  } catch (error) {
    // CommonJS resolution finds what an import does not: an entry that is only declared for
    // `require`, a file named without its extension, a directory, and NODE_PATH.
    try {
      return pathToFileURL(createRequire(file).resolve(specifier)).href;
    } catch {
      throw error;
    }
  }
}

async function loadPlugin(specifier: string, file: string): Promise<Plugin> {
  let plugin: unknown;
  try {
    plugin = ((await import(await locatePlugin(specifier, file))) as { default?: unknown }).default;
  } catch (error) {
    throw new Error(`Cannot load plugin "${specifier}" named in ${file}: ${errorMessage(error)}`, {
      cause: error,
    });
  }
  if (
    !plugin ||
    typeof plugin !== "object" ||
    !("name" in plugin) ||
    typeof plugin.name !== "string"
  )
    throw new Error(
      `Invalid plugin "${specifier}" named in ${file}: its default export must be an object with a string "name".`,
    );
  if (plugin.name === reservedPluginName)
    throw new Error(
      `Invalid plugin "${specifier}" named in ${file}: its name, ${reservedPluginName}, is reserved for the engine's own diagnostics.`,
    );
  return plugin as Plugin;
}
