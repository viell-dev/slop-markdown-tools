import { Minimatch } from "minimatch";

/**
 * The matchers of a configuration's file patterns: `ignore`, the `files` of
 * overrides, also of Prettier's, and a code formatter's `exclude`. Compiling a
 * pattern for each document costs several times as much as matching it.
 */
const compiledPatterns = new Map<string, (file: string) => boolean>();
export function compiledPattern(pattern: string): (file: string) => boolean {
  let matches = compiledPatterns.get(pattern);
  if (!matches) {
    // A process that loads many configurations keeps only recent patterns.
    if (compiledPatterns.size >= 1000) compiledPatterns.clear();
    const matcher = new Minimatch(pattern, { dot: true });
    matches = (file) => matcher.match(file);
    compiledPatterns.set(pattern, matches);
  }
  return matches;
}
