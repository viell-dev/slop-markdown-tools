import { Minimatch } from "minimatch";

/**
 * Matches each brace alternative on its own. To save time, `Minimatch` merges
 * alternatives that differ in one path part, and minimatch 11.0.25 to 11.0.31
 * can merge the wrong ones, so that a pattern matches a path that none of its
 * alternatives does, or misses one (#1089). Only patterns with thousands of
 * alternatives take longer to match this way. Remove this class when the tests
 * of #1089 pass without it.
 */
class PatternMatcher extends Minimatch {
  override mergeRows(): void {
    // Merging is only an optimization: without it, every alternative stays.
  }
}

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
    const matcher = new PatternMatcher(pattern, { dot: true });
    matches = (file) => matcher.match(file);
    compiledPatterns.set(pattern, matches);
  }
  return matches;
}
