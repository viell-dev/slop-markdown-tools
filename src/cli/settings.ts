import { yamlValue } from "../config/load.js";
import { availablePresets, baseRules, patchSetting, setting } from "../config/resolve.js";
import { ruleRegistry, settingProblem } from "../core/rule-registry.js";
import type { Config, DialectName, Plugin, RuleSetting, Severity } from "../core/types.js";

import { isSeverity, listed, severityProblem, writtenId, type RuleChange } from "./flags.js";

export { listed, presetNames, ruleChange, type RuleChange } from "./flags.js";

/** A `--rule` with the rule that it names and its change to that rule's setting. */
type Patch = {
  readonly change: RuleChange;
  readonly id: string;
} & (
  | { readonly severity: Severity; readonly options?: never }
  | { readonly severity?: never; readonly options: Record<string, unknown> }
);
/** The settings that the command line changes in the configuration in effect. */
interface Adjustments {
  readonly extends?: readonly string[];
  readonly dialect?: DialectName;
  readonly rules?: readonly RuleChange[];
}
/** A JSON number, which is how a number is written on the command line too. */
const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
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
    const read = yamlValue(text);
    if ("value" in read) return read.value;
  }
  return text;
}
/**
 * What `change` does to which rule. A key that is a rule ID sets its severity.
 * Otherwise the longest rule ID that the key continues with a dot names the
 * rule, and the rest names its option, so that the IDs of plugin rules can
 * hold dots.
 */
function patch(change: RuleChange, ids: readonly string[]): Patch {
  const { text, key, written } = change;
  if (ids.includes(key)) {
    if (!isSeverity(written)) throw new Error(`--rule ${text}: ${severityProblem(written)}`);
    return { change, id: key, severity: written };
  }
  const id = ids
    .filter((candidate) => key.startsWith(`${candidate}.`))
    .reduce((longest, candidate) => (candidate.length > longest.length ? candidate : longest), "");
  if (!id)
    throw new Error(
      `--rule ${text}: unknown rule ${writtenId(key)}; mdrefine rules lists the rules`,
    );
  return { change, id, options: { [key.slice(id.length + 1)]: optionValue(written) } };
}
/**
 * `config` with the command line's adjustments: `--extends` replaces its
 * presets, `--dialect` its dialect, and each `--rule` patches one rule's
 * setting as `ruleUpdates` does, on top of the presets and the configuration's
 * own rules. The result keeps the configuration's overrides, which still apply
 * after these settings. `rules` holds the patched settings, `severities` the
 * IDs of the rules given a severity, and `notices` the lines to print about
 * them. An unknown preset or rule and invalid options for an enabled rule are
 * errors that name the option.
 */
export function adjust(
  config: Config,
  adjustments: Adjustments,
  plugins: readonly Plugin[],
): {
  config: Config;
  rules: Record<string, RuleSetting>;
  severities: string[];
  notices: string[];
} {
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
  if (!changes.length) return { config: result, rules, severities: [], notices };
  const registry = ruleRegistry(plugins);
  const ids = Object.keys(registry);
  const patches = changes.map((change) => patch(change, ids));
  const base = baseRules(result, plugins);
  for (const patch of patches) {
    const { id } = patch;
    const previous = Object.hasOwn(rules, id)
      ? rules[id]
      : Object.hasOwn(base, id)
        ? base[id]
        : undefined;
    rules[id] = patchSetting(previous, patch);
  }
  const flags = (named: readonly Patch[]) =>
    named.map(({ change }) => `--rule ${change.text}`).join(", ");
  for (const [id, value] of Object.entries(rules)) {
    const named = patches.filter((item) => item.id === id);
    const problem = settingProblem(registry, id, value);
    if (problem) throw new Error(`${flags(named)}: ${problem}`);
    const options = named.filter((item) => item.options);
    if (options.length && setting(value).severity === "off")
      notices.push(
        `${flags(options)}: ${id} is off, so the option takes effect only where the rule is turned on, as with --rule ${id}=warn`,
      );
  }
  const severities = [...new Set(patches.filter((item) => item.severity).map((item) => item.id))];
  return {
    config: { ...result, rules: { ...result.rules, ...rules } },
    rules,
    severities,
    notices,
  };
}
