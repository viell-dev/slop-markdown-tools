import type { Dialect, DialectName } from "../core/types.js";

/**
 * Alias names that select an existing dialect, mapped to that dialect:
 * Codeberg runs Forgejo's renderer. The table is frozen.
 */
export const dialectAliases: Readonly<Record<Exclude<DialectName, Dialect>, Dialect>> =
  Object.freeze({ codeberg: "forgejo" });
/** The dialects, in the order the documentation lists them. The list is frozen. */
export const dialects: readonly Dialect[] = Object.freeze([
  "commonmark",
  "github",
  "forgejo",
  "gitea",
  "obsidian",
  "vitepress",
]);
/**
 * The dialect assumed when nothing names one and the caller knows no better.
 * GitHub's syntax is the common base of the Forgejo, Gitea, and Obsidian
 * dialects, so a table or a footnote written for any of them is not read as an
 * ordinary paragraph and reflowed.
 */
export const fallbackDialect: Dialect = "github";
/**
 * The dialect that `name` stands for: an alias's dialect, or `name` itself.
 * A name that is neither is returned as it is.
 */
export function canonicalDialect(name: DialectName): Dialect {
  return Object.hasOwn(dialectAliases, name)
    ? dialectAliases[name as keyof typeof dialectAliases]
    : (name as Dialect);
}
/** The dialect that `name` stands for, or an error that says what was named. */
export function knownDialect(name: DialectName, what = "dialect"): Dialect {
  const dialect = canonicalDialect(name);
  if (!dialects.includes(dialect)) throw new Error(`Unknown ${what}: ${String(name)}`);
  return dialect;
}

/** The other names that select `dialect`, as `codeberg` for `forgejo`. */
export function aliasesOf(dialect: Dialect): string[] {
  return Object.entries(dialectAliases).flatMap(([alias, of]) => (of === dialect ? [alias] : []));
}
