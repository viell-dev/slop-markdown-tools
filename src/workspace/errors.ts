export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function errorCode(error: unknown): string | undefined {
  const code =
    typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return typeof code === "string" ? code : undefined;
}

export function isMissing(error: unknown, { loop = false } = {}): boolean {
  const code = errorCode(error);
  return code === "ENOENT" || code === "ENOTDIR" || (loop && code === "ELOOP");
}
