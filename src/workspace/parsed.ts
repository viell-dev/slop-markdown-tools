import type { Document, Workspace } from "../core/types.js";
import { hasSyntaxPlugins, splitByteOrderMark } from "../syntax/parse.js";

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
 * How much source text the documents kept for later turns may have in all, in
 * characters. A parsed document takes about 12 bytes for each in prose and 18
 * in a list of links, so this many take 50 to 75 MB. A document that does not
 * fit is parsed again on its turn.
 */
const keptLength = 4_000_000;
/** For a run that processes every one of `names` once. */
export function parsedAhead(names: readonly string[], limit = keptLength): ParsedAhead {
  const waiting = new Set(names);
  const kept = new Map<string, Document>();
  let length = 0;
  return {
    keep(document) {
      const { path, source } = document;
      if (!waiting.has(path) || kept.has(path) || length + source.length > limit) return;
      kept.set(path, document);
      length += source.length;
    },
    take(source, dialect, path) {
      waiting.delete(path);
      const document = kept.get(path);
      if (!document) return undefined;
      kept.delete(path);
      length -= document.source.length;
      return reads(document, source, dialect, path) ? document : undefined;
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
