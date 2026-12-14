import { InvalidArgumentError } from "commander";
import type { Severity } from "../core/types.js";

/**
 * One `--rule`: a rule's severity, or the value of one of its options. Which
 * it is depends on the rules there are, because a rule ID can hold a dot too.
 */
export interface RuleChange {
  /** The argument as it was written, to name in messages. */
  readonly text: string;
  /** What precedes the first `=`: a rule ID, or an ID, a dot, and an option name. */
  readonly key: string;
  /** What follows the first `=`, as written. */
  readonly written: string;
}

/** Whether `value` is a rule severity as `--rule` writes it. */
export function isSeverity(value: string): value is Severity {
  return value === "off" || value === "warn" || value === "error";
}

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

/** Why `written` is not a severity, with how to set an option instead. */
export const severityProblem = (written: string) =>
  `The severity is off, warn, or error, not ${JSON.stringify(written)}; set an option with <id>.<option>=<value>`;
/**
 * The rule ID that `key` seems to name when no rule matches it: up to the
 * first dot after the slash, since the IDs of the built-in rules hold no dot.
 */
export const writtenId = (key: string) => key.split(/(?<=\/[^.]*)\./, 1)[0]!;
/**
 * One `--rule`, added to the earlier ones, which apply first. A key without a
 * dot after the slash can only be a rule ID, so its value must be a severity.
 */
export function ruleChange(text: string, previous: readonly RuleChange[] = []): RuleChange[] {
  const equals = text.indexOf("=");
  const key = equals < 0 ? text : text.slice(0, equals);
  const slash = key.indexOf("/");
  const id = writtenId(key);
  if (equals < 0 || slash <= 0 || slash === id.length - 1 || key.endsWith("."))
    throw new InvalidArgumentError(
      "Write <id>=<severity> or <id>.<option>=<value>, as in style/emphasis=off or style/wrap.width=100.",
    );
  const written = text.slice(equals + 1);
  if (id === key && !isSeverity(written))
    throw new InvalidArgumentError(`${severityProblem(written)}.`);
  return [...previous, { text, key, written }];
}

/** "a", "a and b", or "a, b, and c". */
export function listed(items: readonly string[]): string {
  return items.length > 2
    ? `${items.slice(0, -1).join(", ")}, and ${items.at(-1)!}`
    : items.join(" and ");
}
