import { lineIndex } from "../syntax/source.js";
import type { Diagnostic, Finding } from "./types.js";

/** Locate one finding with the source's physical line index. */
export function diagnostic(
  starts: number[],
  rule: string,
  severity: "warn" | "error",
  finding: Finding,
): Diagnostic {
  const line = lineIndex(starts, finding.start);
  return { ...finding, rule, severity, line: line + 1, column: finding.start - starts[line]! + 1 };
}

/** Order tied rule IDs by UTF-16 code units, independent of locale. */
export const sortDiagnostics = (a: Diagnostic, b: Diagnostic) =>
  a.start - b.start || (a.rule === b.rule ? 0 : a.rule < b.rule ? -1 : 1);
