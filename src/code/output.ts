/** Use LF for formatter output and remove the final line terminator, if present. */
export function normalizeOutput(output: string): string {
  const normalized = output.replace(/\r\n|\r/g, "\n");
  return normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
}
