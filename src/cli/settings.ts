import { InvalidArgumentError } from "commander";
import { parseDocument } from "yaml";
import { yamlOptions } from "../config/load.js";
import { availablePresets, baseRules, patchSetting, setting } from "../config/resolve.js";
import { ruleRegistry, settingProblem } from "../core/rule-registry.js";
import type { Config, DialectName, Plugin, RuleSetting, Severity } from "../core/types.js";

/** One `--rule`: a rule's severity, or the value of one of its options. */
export interface RuleChange {
  /** The argument as it was written, to name in messages. */
  readonly text: string;
  readonly id: string;
  readonly severity?: Severity;
  readonly option?: string;
  readonly value?: unknown;
}
/** The settings that the command line changes in the configuration in effect. */
export interface Adjustments {
  readonly extends?: readonly string[];
  readonly dialect?: DialectName;
  readonly rules?: readonly RuleChange[];
}
const severities: readonly string[] = ["off", "warn", "error"];
/** A JSON number, which is how a number is written on the command line too. */
const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
/** The presets of an `--extends`: comma-separated names, added to those of earlier ones. */
export function presetNames(text: string, previous: readonly string[] = []): string[] {
  return [
    ...previous,
    ...text
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean),
  ];
}
/**
 * The value of an option as `--rule` writes it: a number, `true`, `false`, or
 * `null` as written; a quoted string, a list, or a mapping when the text starts
 * as one and reads as YAML, which JSON is too; and otherwise the text itself,
 * so that markers such as `*` and `-` need no quotes.
 */
export function optionValue(text: string): unknown {
  if (number.test(text)) return Number(text);
  if (text === "true" || text === "false") return text === "true";
  if (text === "null") return null;
  if (/^["'[{]/.test(text)) {
    const document = parseDocument(text, yamlOptions);
    if (!document.errors.length && !document.warnings.length)
      return document.toJS({ maxAliasCount: 100 }) as unknown;
  }
  return text;
}
/** One `--rule`, added to the earlier ones, which apply first. */
export function ruleChange(text: string, previous: readonly RuleChange[] = []): RuleChange[] {
  const equals = text.indexOf("=");
  const key = equals < 0 ? text : text.slice(0, equals);
  const slash = key.indexOf("/");
  // Rule IDs hold a slash and option names follow a dot, so the first dot after the slash ends the ID.
  const dot = key.indexOf(".", slash + 1);
  const id = dot < 0 ? key : key.slice(0, dot);
  if (equals < 0 || slash <= 0 || slash === id.length - 1 || dot === key.length - 1)
    throw new InvalidArgumentError(
      "Write <id>=<severity> or <id>.<option>=<value>, as in style/emphasis=off or style/wrap.width=100.",
    );
  const written = text.slice(equals + 1);
  if (dot >= 0)
    return [...previous, { text, id, option: key.slice(dot + 1), value: optionValue(written) }];
  if (!severities.includes(written))
    throw new InvalidArgumentError(
      `The severity is off, warn, or error, not ${JSON.stringify(written)}; set an option with <id>.<option>=<value>.`,
    );
  return [...previous, { text, id, severity: written as Severity }];
}
/** "a", "a and b", or "a, b, and c". */
export function listed(items: readonly string[]): string {
  return items.length > 2
    ? `${items.slice(0, -1).join(", ")}, and ${items.at(-1)!}`
    : items.join(" and ");
}
/**
 * `config` with the command line's adjustments: `--extends` replaces its
 * presets, `--dialect` its dialect, and each `--rule` patches one rule's
 * setting as `ruleUpdates` does, on top of the presets and the configuration's
 * own rules. The result keeps the configuration's overrides, which still apply
 * after these settings. `rules` holds the patched settings, and `notices` the
 * lines to print about them. An unknown preset or rule and invalid options for
 * an enabled rule are errors that name the option.
 */
export function adjust(
  config: Config,
  adjustments: Adjustments,
  plugins: readonly Plugin[],
): { config: Config; rules: Record<string, RuleSetting>; notices: string[] } {
  let result: Config = config;
  if (adjustments.extends) {
    const available = Object.keys(availablePresets(plugins));
    for (const name of adjustments.extends)
      // Names such as `toString` are found on every object; only defined presets count.
      if (!available.includes(name))
        throw new Error(
          `--extends: unknown preset ${JSON.stringify(name)}; the presets are ${listed(available)}`,
        );
    result = { ...result, extends: [...adjustments.extends] };
  }
  if (adjustments.dialect) result = { ...result, dialect: adjustments.dialect };
  const rules: Record<string, RuleSetting> = {};
  const notices: string[] = [];
  const changes = adjustments.rules ?? [];
  if (!changes.length) return { config: result, rules, notices };
  const registry = ruleRegistry(plugins);
  for (const change of changes)
    if (!Object.hasOwn(registry, change.id))
      throw new Error(
        `--rule ${change.text}: unknown rule ${change.id}; mdrefine rules lists the rules`,
      );
  const base = baseRules(result, plugins);
  for (const change of changes) {
    const previous = Object.hasOwn(rules, change.id)
      ? rules[change.id]
      : Object.hasOwn(base, change.id)
        ? base[change.id]
        : undefined;
    rules[change.id] = patchSetting(
      previous,
      change.option === undefined
        ? { severity: change.severity! }
        : { options: { [change.option]: change.value } },
    );
  }
  for (const [id, value] of Object.entries(rules)) {
    const named = changes.filter((change) => change.id === id);
    const problem = settingProblem(registry, id, value);
    if (problem)
      throw new Error(`${named.map((change) => `--rule ${change.text}`).join(", ")}: ${problem}`);
    const options = named.filter((change) => change.option !== undefined);
    if (options.length && setting(value).severity === "off")
      notices.push(
        `${options.map((change) => `--rule ${change.text}`).join(", ")}: ${id} is off, so the option takes effect only where the rule is turned on, as with --rule ${id}=warn`,
      );
  }
  return { config: { ...result, rules: { ...result.rules, ...rules } }, rules, notices };
}
