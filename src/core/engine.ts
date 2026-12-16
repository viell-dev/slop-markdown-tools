import {
  compatibilityParts,
  inCompatibility,
  sourceChecks,
  type AttributedFinding,
} from "./source-checks.js";
import { configuredComments, competitorComments } from "./competitor-comments.js";
import { diagnostic, sortDiagnostics } from "./diagnostics.js";
import { protectedVitePress } from "../syntax/vitepress/projection.js";
import { setting } from "../config/resolve.js";
import { shown } from "../config/problems.js";
import { parse, splitByteOrderMark } from "../syntax/parse.js";
import type { ParseOptions } from "../syntax/parse.js";
import { resolveFrom, sharedParsed } from "../workspace/parsed.js";
import { ambiguousObsidianEdit } from "../syntax/obsidian-boundaries.js";
import { lineIndex, lineStarts } from "../syntax/source.js";
import { suppressions } from "./directives.js";
import { checkRanges, covers, holds, moved, shifted, validRange, widen } from "./scope.js";
import { builtInRules, phases, prepare } from "./rule-registry.js";
import { divergence, semanticFingerprint } from "./semantics.js";
import { protectedEdit } from "./protection-edits.js";
import { convertReferences } from "./reference-conversion.js";
import { splice } from "./splice.js";
import type {
  Diagnostic,
  Document,
  Edit,
  Finding,
  FormatResult,
  ProcessOptions,
  ResolvedConfig,
  Rule,
  SourceRange,
  Workspace,
} from "./types.js";

// Keep the engine's established public and internal entry points stable.
export { builtInRules, reservedPluginName, ruleRegistry } from "./rule-registry.js";
export { semanticFingerprint, semanticFingerprintWithCode } from "./semantics.js";

/** Diagnostics of the engine itself; they concern the whole document. */
const fromEngine = (item: Diagnostic) => item.rule.startsWith("engine/");
/** Why `value` is not an offset from `from` to `to`, or undefined when it is one. */
function offsetProblem(what: string, value: unknown, from: number, to: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= from && value <= to
    ? undefined
    : `${what} is ${shown(value)}, not an offset from ${from} to ${to}`;
}
/**
 * What is wrong with the findings that a rule returned for a source of
 * `length` UTF-16 units, as the rest of a sentence about the rule, or
 * undefined when every finding can be reported and every edit applied.
 */
function findingsProblem(findings: unknown, length: number): string | undefined {
  if (!Array.isArray(findings)) return `returned ${shown(findings)} instead of a list of findings`;
  for (const finding of findings as unknown[]) {
    if (!finding || typeof finding !== "object")
      return `returned a finding that is ${shown(finding)}, not an object`;
    const { message, start, end, edit } = finding as Record<string, unknown>;
    const problem =
      (typeof message === "string"
        ? undefined
        : `whose message is ${shown(message)}, not a string`) ??
      offsetProblem("whose start", start, 0, length) ??
      (end === undefined ? undefined : offsetProblem("whose end", end, start as number, length)) ??
      (edit === undefined || (edit && typeof edit === "object")
        ? undefined
        : `whose edit is ${shown(edit)}, not an object`);
    if (problem) return `returned a finding ${problem}`;
    if (edit === undefined) continue;
    const { start: from, end: to, text } = edit as Record<string, unknown>;
    const invalid =
      offsetProblem("whose start", from, 0, length) ??
      offsetProblem("whose end", to, from as number, length) ??
      (typeof text === "string" ? undefined : `whose text is ${shown(text)}, not a string`);
    if (invalid) return `returned an edit ${invalid}`;
  }
  return undefined;
}
/**
 * The workspace of a run as the engine and its rules use it, and the errors
 * that it threw. Such an error is the host's, such as a file that could not be
 * read, and neither a rule's nor a refusal to format: it stops the run.
 */
interface Host {
  workspace?: Workspace;
  errors: Set<unknown>;
}
/** `document` is the one that the run starts with, whose text the workspace's files hold. */
function host(workspace: Workspace | undefined, document: Document): Host {
  const errors = new Set<unknown>();
  return workspace ? { workspace: guarded(workspace, document, errors), errors } : { errors };
}
/**
 * `workspace` as rules see it. What its `resolve` throws is added to `errors`:
 * such an error is the host's, such as a file that could not be read, and not
 * the rule's. Rules still see it as it was thrown.
 */
function guarded(workspace: Workspace, document: Document, errors: Set<unknown>): Workspace {
  const resolve: Workspace["resolve"] = (...query) => {
    try {
      return resolveFrom(document, () => workspace.resolve(...query));
    } catch (error) {
      errors.add(error);
      throw error;
    }
  };
  // Other members, such as a host's own, reach the workspace itself.
  return new Proxy(workspace, {
    get(target, key) {
      if (key === "resolve") return resolve;
      const value: unknown = Reflect.get(target, key);
      return typeof value === "function" ? (value as () => unknown).bind(target) : value;
    },
  });
}
/**
 * What `rule` returns for `document` with `options`. Under compatibility,
 * built-in rules attribute their findings to source checks; nothing of that
 * reaches the options or findings plugins see.
 */
function runCheck(
  rule: Rule,
  document: Document,
  options: Readonly<Record<string, unknown>>,
  workspace: Workspace | undefined,
  compatibility: boolean,
): unknown {
  const check = () =>
    rule.check({ document, options: { ...options }, ...(workspace ? { workspace } : {}) });
  const returned: unknown = compatibility ? inCompatibility(check) : check();
  // A directly returned Promise is invalid, but its later rejection must
  // not escape the synchronous rule failure. Do not await eventual findings.
  if (!Array.isArray(returned)) void Promise.resolve(returned).catch(() => undefined);
  return returned;
}
/** A thrown value as text, without letting it throw again. */
function failure(error: unknown): string {
  try {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  } catch {
    return "a value that cannot be shown";
  }
}
/**
 * The diagnostics of the enabled rules that `include` selects. A rule that
 * throws, or returns something that is not a list of valid findings, is
 * skipped for the document and reported as `engine/rule-error` instead. An
 * error of the workspace itself, such as a file that could not be read, is
 * not the rule's and is thrown on. Suppressed findings are left out, and so
 * are findings whose edits would change text that the parser read in place of
 * a list, or the blocks that renderers read inside that list: the finding
 * describes what the parser read, and following it by hand would make the
 * change too.
 */
function inspect(
  document: Document,
  config: ResolvedConfig,
  rules: Record<string, Rule>,
  { workspace, errors: hostErrors }: Host,
  include: (rule: Rule) => boolean = () => true,
  options: ProcessOptions = {},
): Diagnostic[] {
  const result: Diagnostic[] = [];
  const suppressed = suppressions(document);
  const competitor = competitorComments(document, options);
  const misread = protectedEdit(document);
  const starts = lineStarts(document.source);
  for (const [name, value] of Object.entries(config.rules)) {
    const enabled = setting(value);
    const rule = rules[name]!;
    if (enabled.severity === "off" || !include(rule)) continue;
    let findings: (Finding & { variant?: typeof value })[] = [];
    let problem: string | undefined;
    try {
      const returned = runCheck(
        rule,
        document,
        enabled.options,
        workspace,
        Boolean(options.compatibility),
      );
      problem = findingsProblem(returned, document.source.length);
      if (!problem) {
        findings = [...(returned as Finding[])];
        for (const alternative of competitor.variants[name] ?? []) {
          const variant = setting(alternative);
          if (variant.severity === "off") continue;
          const extra = runCheck(rule, document, variant.options, workspace, true);
          problem = findingsProblem(extra, document.source.length);
          if (problem) break;
          findings.push(
            ...(extra as Finding[]).map((finding) => ({ ...finding, variant: alternative })),
          );
        }
      }
    } catch (error) {
      if (hostErrors.has(error)) throw error;
      problem = `failed (${failure(error)})`;
    }
    if (problem) {
      result.push(
        diagnostic([0], "engine/rule-error", "error", {
          start: 0,
          message: `Rule ${name} ${problem}; the rule was skipped for this document.`,
        }),
      );
      continue;
    }
    competitor.prepare(name, findings);
    const selected = options.compatibility
      ? findings.flatMap(({ variant, ...finding }) =>
          compatibilityParts(finding).map((part) => ({ ...part, variant })),
        )
      : findings;
    for (const { variant, ...original } of selected) {
      const compatibleFinding = competitor(name, original, variant);
      if (!compatibleFinding) continue;
      const { compatibilitySeverity, ...finding } = compatibleFinding;
      delete (finding as AttributedFinding)[sourceChecks];
      if (suppressed(name, original) || protectedVitePress(document, name, original)) continue;
      if (
        original.edit &&
        (ambiguousObsidianEdit(document, name, original.edit) || misread(original.edit))
      ) {
        if (document.dialect === "obsidian" && rule.kind === "style") {
          const retained = { ...finding };
          delete retained.edit;
          retained.message = `Left as written to preserve Obsidian rendering: ${finding.message}`;
          result.push(
            diagnostic(starts, name, compatibilitySeverity ?? enabled.severity, retained),
          );
        }
        continue;
      }
      result.push(diagnostic(starts, name, compatibilitySeverity ?? enabled.severity, finding));
    }
  }
  return result.sort(sortDiagnostics);
}
/**
 * Locate diagnostics of a document that `parse` read without the byte order
 * marks it starts with in the text as given, so that their edits apply to that
 * text. Lines and columns stay as they are: the marks are invisible.
 */
function located(diagnostics: Diagnostic[], mark: string): Diagnostic[] {
  if (!mark) return diagnostics;
  const by = mark.length;
  return diagnostics.map((item) => ({
    ...item,
    start: item.start + by,
    ...(item.end !== undefined ? { end: item.end + by } : {}),
    ...(item.edit
      ? { edit: { ...item.edit, start: item.edit.start + by, end: item.edit.end + by } }
      : {}),
  }));
}
/** How `parse` reads the document of `options` under the configuration resolved from them. */
export function parseOptions(options: ProcessOptions, config: ResolvedConfig): ParseOptions {
  return {
    dialect: config.dialect,
    path: options.path,
    plugins: options.plugins,
    vitepress: config.vitepress,
  };
}
/**
 * `options` with the configuration that compatibility mode derives from the
 * other tools' comments in `text`, which has no byte order marks.
 */
function configuredOptions(text: string, options: ProcessOptions): ProcessOptions {
  if (!options.compatibility) return options;
  return configuredComments(text, options, () =>
    parse(text, parseOptions(options, prepare(options).config)),
  );
}
/**
 * The document of `text`, which has no byte order marks, to lint or format. A
 * link check of the same run may have parsed it before.
 */
function opened(text: string, parsing: ParseOptions, workspace: Workspace | undefined): Document {
  const { dialect, path = "document.md", plugins } = parsing;
  const ahead = sharedParsed(workspace)?.take(text, dialect, path);
  // Link checks parse without plugins, whose syntax extensions read a document differently.
  return ahead && !plugins?.some((plugin) => plugin.syntax !== undefined)
    ? ahead
    : parse(text, parsing);
}
/**
 * The diagnostics of the enabled rules for `source`, sorted by position. A rule
 * that fails is skipped and reported as `engine/rule-error`. An invalid
 * configuration, an unknown rule, invalid rule options, an invalid plugin, and
 * an error that the workspace throws are thrown.
 */
export function lint(source: string, options: ProcessOptions = {}): Diagnostic[] {
  if (options.ranges) checkRanges(options.ranges, source);
  const [mark, text] = splitByteOrderMark(source);
  options = configuredOptions(text, options);
  const { config, rules } = prepare(options);
  const document = opened(text, parseOptions(options, config), options.workspace);
  const hosted = host(options.workspace, document);
  const diagnostics = inspect(document, config, rules, hosted, undefined, options);
  // Ranges count the marks, and the document's positions do not.
  const scope =
    options.ranges && widen(document.tree, document.source, shifted(options.ranges, -mark.length));
  return located(
    scope
      ? diagnostics.filter((item) => fromEngine(item) || covers(scope, item.start))
      : diagnostics,
    mark,
  );
}
/**
 * `source` with `edits` applied, which are `{ start, end, text }` replacements
 * at UTF-16 offsets into it. Repeats of one edit count once; an edit outside
 * the source, or one that overlaps another, is an error.
 */
export function applyEdits(source: string, edits: readonly Edit[]): string {
  return splice(source, acceptedEdits(source, edits));
}
/**
 * The edits that `applyEdits` applies, sorted by position and without repeats
 * of the same edit. An edit outside the source, or overlapping another one, is
 * an error.
 */
function acceptedEdits(source: string, edits: readonly Edit[]): Edit[] {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  let previous: Edit | undefined;
  const accepted: Edit[] = [];
  for (const edit of sorted) {
    if (!validRange(edit.start, edit.end, source.length))
      throw new Error("Rule returned an invalid edit range.");
    if (
      previous &&
      edit.start === previous.start &&
      edit.end === previous.end &&
      edit.text === previous.text
    )
      continue;
    if (previous && (edit.start < previous.end || edit.start === previous.start))
      throw new Error(
        "Enabled rules proposed overlapping edits; disable one of the conflicting rules.",
      );
    accepted.push(edit);
    previous = edit;
  }
  return accepted;
}
/**
 * Format a document: apply the edits of the enabled style rules, in passes
 * until nothing changes, leaving out the edits of a rule that would change the
 * document's meaning. Byte order marks that it starts with stay in the output
 * and are not part of what the rules see. Errors are thrown as by `lint`.
 */
export function format(source: string, options: ProcessOptions = {}): FormatResult {
  if (options.ranges) checkRanges(options.ranges, source);
  const [mark, text] = splitByteOrderMark(source);
  // Ranges count the marks, and the document's positions do not.
  const result = formatText(text, options, options.ranges && shifted(options.ranges, -mark.length));
  return {
    output: mark + result.output,
    changed: result.changed,
    diagnostics: located(result.diagnostics, mark),
    ...(result.scope ? { scope: shifted(result.scope, mark.length) } : {}),
  };
}
/** An edit that a rule proposed, with the rule's ID. */
interface Proposal extends Edit {
  rule: string;
}
const byPosition = (a: Edit, b: Edit) => a.start - b.start || a.end - b.end;
/**
 * The proposals to apply together, in the order of the source. An edit that
 * overlaps one before it, or repeats it, is left out; the next pass, which
 * runs the rules again on the changed text, reconsiders it.
 */
function compatible(proposals: readonly Proposal[]): Proposal[] {
  const result: Proposal[] = [];
  let previous: Proposal | undefined;
  for (const edit of [...proposals].sort(byPosition)) {
    if (previous && (edit.start < previous.end || edit.start === previous.start)) continue;
    result.push(edit);
    previous = edit;
  }
  return result;
}
/** Rule IDs as a list in prose. */
function listed(names: Iterable<string>): string {
  const items = [...names];
  return items.length < 3
    ? items.join(" and ")
    : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}
/**
 * Format a document without byte order marks, limited to `ranges` in its
 * positions. Each phase applies the edits of its rules together when the
 * result means what the original document means. Otherwise it adds the rules'
 * edits one rule at a time and leaves out the edits of each rule that would
 * change the meaning; the result reports each such rule with the place where
 * the meaning would first differ. Passes repeat until one changes nothing;
 * formatting that does not settle leaves the whole document unchanged.
 */
function formatText(
  source: string,
  options: ProcessOptions,
  ranges: SourceRange[] | undefined,
): FormatResult {
  options = configuredOptions(source, options);
  const { config, rules } = prepare(options);
  let output = source;
  const parsing = parseOptions(options, config);
  let document = opened(source, parsing, options.workspace);
  // What the workspace throws stops formatting, as it stops `lint`.
  const hosted = host(options.workspace, document);
  const { workspace } = hosted;
  // Where edits may apply, in the positions of the current output.
  const initial = ranges && widen(document.tree, source, ranges);
  let scope = initial;
  // Engine findings concern the whole document and are always reported.
  const reported = (items: Diagnostic[]) =>
    scope ? items.filter((item) => fromEngine(item) || covers(scope!, item.start)) : items;
  const unchanged = (message: string): FormatResult => ({
    output: source,
    changed: false,
    diagnostics: [diagnostic([0], "engine/unsafe-format", "error", { start: 0, message })],
    ...(initial ? { scope: initial } : {}),
  });
  // The original fingerprint is only needed once an edit produces a candidate.
  let fingerprint: string | undefined;
  /** `candidate` parsed, and whether it means what the original document means. */
  const check = (candidate: string) => {
    const parsed = parse(candidate, parsing);
    // Every document accepted so far means what the original means, so the current one serves.
    fingerprint ??= semanticFingerprint(document, workspace);
    return {
      document: parsed,
      safe: semanticFingerprint(parsed, workspace) === fingerprint,
    };
  };
  const seen = new Set([source]);
  /** The rules whose edits changed the document in the latest pass. */
  let applied = new Set<string>();
  try {
    for (let pass = 0; pass < 8; pass++) {
      const before = output;
      const findings: Diagnostic[] = [];
      applied = new Set();
      /** The rules whose edits this pass left out, with the document before and after them. */
      const refused: { rule: string; before: Document; after: Document }[] = [];
      const accept = (edits: Proposal[], text: string, parsed: Document) => {
        output = text;
        // Rules consume the document without mutating it. Reuse the validated
        // tree until another phase changes its source, including final diagnostics.
        document = parsed;
        if (scope) scope = moved(scope, edits);
        for (const edit of edits) applied.add(edit.rule);
      };
      for (const phase of phases) {
        const diagnostics = inspect(
          document,
          config,
          rules,
          hosted,
          (rule) => rule.kind === "style" && (rule.phase ?? "inline") === phase,
          options,
        );
        for (const diagnostic of diagnostics) findings.push(diagnostic);
        // With ranges, an edit that reaches outside them is not applied. One
        // that changes nothing need not be tried, and must not hold others back.
        const proposals: Proposal[] = [];
        for (const { edit, rule } of diagnostics)
          if (
            edit &&
            (!scope || holds(scope, edit)) &&
            output.slice(edit.start, edit.end) !== edit.text
          )
            proposals.push({ start: edit.start, end: edit.end, text: edit.text, rule });
        // The rules of this phase whose edits would change the meaning.
        const excluded = new Set<string>();
        for (;;) {
          const edits = compatible(proposals.filter((edit) => !excluded.has(edit.rule)));
          if (!edits.length) break;
          const candidate = splice(output, edits);
          if (candidate === output) break;
          const tried = check(candidate);
          if (tried.safe) {
            accept(edits, candidate, tried.document);
            break;
          }
          // Taken only when a phase fails, so the usual path parses each candidate once.
          let kept: Proposal[] = [];
          let keptOutput = output;
          let keptDocument = document;
          for (const rule of new Set(edits.map((edit) => edit.rule))) {
            const trial = [...kept, ...edits.filter((edit) => edit.rule === rule)].sort(byPosition);
            // All the edits together are already known to fail.
            const whole = trial.length === edits.length;
            const text = whole ? candidate : splice(output, trial);
            const result = whole ? tried : check(text);
            if (result.safe) {
              kept = trial;
              keptOutput = text;
              keptDocument = result.document;
            } else {
              excluded.add(rule);
              refused.push({ rule, before: document, after: result.document });
            }
          }
          if (keptOutput !== output) {
            accept(kept, keptOutput, keptDocument);
            break;
          }
          // Nothing was kept: the edits that overlapped refused ones get their turn.
        }
        // This built-in operation has a narrower, independently verified equivalence
        // proof. No ordinary rule or plugin can opt out of the exact fingerprint.
        const notation = "links/allowed-notation";
        const conversion = setting(config.rules[notation] ?? "off");
        if (
          phase === "document" &&
          conversion.severity !== "off" &&
          conversion.options.fixTo === "full"
        ) {
          const candidates = inspect(
            document,
            config,
            rules,
            hosted,
            (rule) => rule === builtInRules[notation],
            options,
          );
          const suppressed = suppressions(document);
          const protectedSource = protectedEdit(document);
          const plan = convertReferences(
            document,
            candidates.filter((item) => item.rule === notation),
            (edit) =>
              (!scope || holds(scope, edit)) &&
              !suppressed(notation, {
                start: edit.start,
                end: edit.end,
                message: "Convert reference",
                edit,
              }) &&
              !protectedSource(edit) &&
              !ambiguousObsidianEdit(document, notation, edit) &&
              !protectedVitePress(document, notation, {
                start: edit.start,
                message: "Convert reference",
                edit,
              }),
            options.plugins,
            workspace,
          );
          if (plan) {
            accept(
              plan.edits.map((edit) => ({ ...edit, rule: notation })),
              plan.document.source,
              plan.document,
            );
            // The verified conversion establishes the next exact baseline. Other edits
            // must preserve that baseline, including every reference definition.
            fingerprint = undefined;
          }
        }
      }
      if (output === before) {
        // No phase changed the document, so every style finding of this pass
        // describes the final document; only the non-style rules still need to run.
        const remaining = inspect(
          document,
          config,
          rules,
          hosted,
          (rule) => rule.kind !== "style",
          options,
        );
        // A refusal of this pass was tried on the final text, unless one
        // phase undid what an earlier one did.
        const starts = refused.length ? lineStarts(output) : [];
        const refusals = refused.map(({ rule, before: tried, after }) => {
          const start = tried.source === output ? divergence(tried, after, workspace) : 0;
          const line = lineIndex(starts, start) + 1;
          return diagnostic(starts, "engine/unsafe-format", "error", {
            start,
            message: `${rule} would change the parsed meaning at line ${line}; none of its edits were applied.`,
          });
        });
        return {
          output,
          changed: output !== source,
          diagnostics: reported([...findings, ...remaining, ...refusals]).sort(sortDiagnostics),
          ...(scope ? { scope } : {}),
        };
      }
      if (seen.has(output))
        return unchanged(
          `Formatting by ${listed(applied)} oscillates; the document was left unchanged.`,
        );
      seen.add(output);
    }
    return unchanged(
      `Formatting by ${listed(applied)} did not converge in eight passes; the document was left unchanged.`,
    );
  } catch (error) {
    if (hosted.errors.has(error)) throw error;
    return unchanged(error instanceof Error ? error.message : String(error));
  }
}
