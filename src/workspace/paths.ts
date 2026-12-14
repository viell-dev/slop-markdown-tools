import path from "node:path";

/** Convert native separators, preserving literal backslashes where they can be filenames. */
export function posixPath(native: string): string {
  return native.split(path.sep).join("/");
}

/** Whether a normalized slash-separated path traverses above its starting directory. */
export function escapesRoot(name: string): boolean {
  return name === ".." || name.startsWith("../");
}

/** A forward-slash relative path (empty for the root itself), or undefined outside. */
export function pathWithin(root: string, file: string): string | undefined {
  const relative = path.relative(root, file);
  const name = posixPath(relative);
  return path.isAbsolute(relative) || escapesRoot(name) ? undefined : name;
}
