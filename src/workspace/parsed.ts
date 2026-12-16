import type { Document, Workspace } from "../core/types.js";
import { githubFileReading, hasSyntaxPlugins, splitByteOrderMark } from "../syntax/parse.js";
import { walk } from "../syntax/walk.js";

/**
 * A link with a fragment is checked against the anchors of its target, which
 * the workspace collects from the target's parsed document and keeps in the
 * document's place. The engine parses the same documents to lint and format
 * them, so this module hands a document from one to the other where both need
 * it, instead of parsing it twice (#1058). It hands over only a document that
 * the other side would read the same.
 */

/**
 * Whether parsing `source` at `path` for its anchors would give `document`.
 * A workspace reads targets without syntax plugins, and VitePress's anchors
 * from a reading of their own.
 */
function reads(document: Document, source: string, dialect: string, path: string): boolean {
  return (
    document.path === path &&
    document.dialect === dialect &&
    dialect !== "vitepress" &&
    !hasSyntaxPlugins(document) &&
    document.source === splitByteOrderMark(source)[1]
  );
}

/** The document whose links are being resolved; set only while a link is. */
let linking: Document | undefined;
/** Resolve a link of `document`, which serves as the target of a link to itself. */
export function resolveFrom<Result>(document: Document, resolve: () => Result): Result {
  const outer = linking;
  linking = document;
  try {
    return resolve();
  } finally {
    linking = outer;
  }
}
/** The document that a link is being resolved from, if it is also the target. */
export function linkingDocument(
  source: string,
  dialect: string,
  path: string,
): Document | undefined {
  return linking && reads(linking, source, dialect, path) ? linking : undefined;
}

/** Documents that a run parsed as link targets before their turn. */
export interface ParsedAhead {
  /** Keep a target's document until its turn, if that is still to come. */
  keep(document: Document): void;
  /** Start the turn of the document at `path`: the one kept for it, if it reads `source`. */
  take(source: string, dialect: string, path: string): Document | undefined;
}
/**
 * About how many bytes a parsed document takes in memory. Its tree decides,
 * whose nodes take 190 to 490 bytes each, and not the length of its text: prose
 * has a node for every 30 characters, and a table of short cells one for every
 * 2. Some documents take several times as much, such as one whose text is a
 * paragraph of thousands of lines, which the parser joins from pieces.
 */
function size(document: Document): number {
  let nodes = 0;
  const count = () => {
    nodes++;
  };
  walk(document.tree, count);
  // The anchors of GitHub's file view come from a second tree where the document has math.
  const file = githubFileReading(document.tree);
  if (file !== document.tree) walk(file, count);
  return 400 * nodes + 2 * document.source.length;
}
export interface ParsedAheadOptions {
  /** How many bytes the kept documents may take in all, as `size` estimates them. */
  limit?: number;
  /**
   * Whether the run is short of memory, which releases the kept documents. It
   * bounds what they take where the estimate falls short.
   */
  short?: () => boolean;
}
/**
 * For a run that processes every one of `names` once. A document that is not
 * kept is parsed again on its turn.
 */
export function parsedAhead(
  names: readonly string[],
  { limit = 60_000_000, short = () => false }: ParsedAheadOptions = {},
): ParsedAhead {
  const waiting = new Set(names);
  const kept = new Map<string, { document: Document; bytes: number }>();
  let total = 0;
  /** Release the kept documents when memory is short, and say whether it is. */
  const release = () => {
    if (!short()) return false;
    kept.clear();
    total = 0;
    return true;
  };
  return {
    keep(document) {
      const { path } = document;
      if (!waiting.has(path) || kept.has(path) || release()) return;
      const bytes = size(document);
      if (total + bytes > limit) return;
      kept.set(path, { document, bytes });
      total += bytes;
    },
    take(source, dialect, path) {
      waiting.delete(path);
      const own = kept.get(path);
      if (own) {
        kept.delete(path);
        total -= own.bytes;
      }
      release();
      return own && reads(own.document, source, dialect, path) ? own.document : undefined;
    },
  };
}

const runs = new WeakMap<Workspace, ParsedAhead>();
/** Let the engine take the documents that `ahead` keeps when it is given `workspace`. */
export function shareParsed(workspace: Workspace, ahead: ParsedAhead): void {
  runs.set(workspace, ahead);
}
/** The documents that links of `workspace` parsed ahead, where its host processes them all. */
export function sharedParsed(workspace: Workspace | undefined): ParsedAhead | undefined {
  return workspace && runs.get(workspace);
}
