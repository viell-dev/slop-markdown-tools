/** The text of a thrown value, for a message that adds where it happened. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The `code` of a system error, such as `ENOENT`, or undefined for any other value. */
export function errorCode(error: unknown): string | undefined {
  const code =
    typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return typeof code === "string" ? code : undefined;
}

/** The `path` of a system error, or undefined for an error that names none. */
export function errorPath(error: unknown): string | undefined {
  const file =
    typeof error === "object" && error !== null && "path" in error ? error.path : undefined;
  return typeof file === "string" ? file : undefined;
}

/**
 * Whether an error says that a path leads nowhere: nothing has its name, or a
 * part of it is not a directory, and with `loop`, a link that leads back.
 */
export function isMissing(error: unknown, { loop = false } = {}): boolean {
  const code = errorCode(error);
  return code === "ENOENT" || code === "ENOTDIR" || (loop && code === "ELOOP");
}
