import type { Literal } from "mdast";
import { markdownLineEnding, markdownSpace } from "micromark-util-character";
import type { Extension, State, TokenizeContext, Tokenizer } from "micromark-util-types";
import type { Extension as TreeExtension } from "mdast-util-from-markdown";

/** An Obsidian wikilink, `[[target|label]]`, or embed, `![[target]]`, in the Obsidian dialect. */
export interface WikiLink extends Literal {
  type: "wikiLink";
  /** The text between the brackets, with `\|` read as `|`. */
  value: string;
  /** Whether it is an embed, written with `!` before the brackets. */
  embed: boolean;
  /** The part before the first `|`: a note name or path, and an optional `#heading` or `#^block`. */
  target: string;
  /** The part after the first `|`, when there is one. */
  label?: string;
}
/**
 * An Obsidian comment in the Obsidian dialect. `value` is the text between the
 * `%%` markers of a comment in running text, and the whole source of a comment
 * that stands as a block of its own, markers included.
 */
export interface ObsidianComment extends Literal {
  type: "obsidianComment";
}
/** An Obsidian highlight, `==text==`, in the Obsidian dialect. `value` is the text between the markers. */
export interface ObsidianHighlight extends Literal {
  type: "obsidianHighlight";
}
declare module "mdast" {
  interface RootContentMap {
    wikiLink: WikiLink;
    obsidianComment: ObsidianComment;
    obsidianHighlight: ObsidianHighlight;
  }
  interface PhrasingContentMap {
    wikiLink: WikiLink;
    obsidianComment: ObsidianComment;
    obsidianHighlight: ObsidianHighlight;
  }
  interface BlockContentMap {
    obsidianComment: ObsidianComment;
  }
}
declare module "micromark-util-types" {
  interface TokenTypeMap {
    obsidianLiteral: "obsidianLiteral";
    obsidianBlockComment: "obsidianBlockComment";
    obsidianCommentData: "obsidianCommentData";
  }
}

// The markers' character codes, by the names of micromark-util-symbol's
// `codes`. The compiled source imports its dependencies at runtime and that
// package is not one of them, so the codes are spelled out, as in math.ts.
const exclamationMark = 33;
const percentSign = 37;
const equalsTo = 61;
const leftSquareBracket = 91;

// Each text tokenizer keeps its own immutable source offsets. The extension
// is shared across parses, so a single global range would suppress unrelated
// documents. Failed scans retain no source, events or tree through this key.
const barrenWiki = new WeakMap<TokenizeContext, [from: number, to: number]>();

/** A tokenizer, not a pre-parse replacement: code, escapes, and fenced blocks stay opaque. */
const tokenize: Tokenizer = function (effects, ok, nok) {
  const opened = this.now().offset;
  let opening = "";
  let closing = "";
  let index = 0;
  let previous: number | null = null;
  let count = 0;
  const start: State = (code) => {
    opening =
      code === exclamationMark
        ? "![["
        : code === leftSquareBracket
          ? "[["
          : code === percentSign
            ? "%%"
            : "==";
    closing = opening.endsWith("[[") ? "]]" : opening;
    if (opening.endsWith("[[")) {
      const barren = barrenWiki.get(this);
      if (barren && opened >= barren[0] && opened < barren[1]) return nok(code);
    }
    effects.enter("obsidianLiteral");
    effects.enter("obsidianCommentData");
    return open(code);
  };
  const open: State = (code) => {
    if (code !== opening.charCodeAt(index)) return nok(code);
    effects.consume(code);
    index++;
    return index === opening.length ? body : open;
  };
  const body: State = (code) => {
    if (code === null || (opening !== "%%" && markdownLineEnding(code))) {
      // Only a scan that found no closing pair proves the later suffix
      // barren. Empty closed literals such as `[[]]` fail elsewhere.
      if (opening.endsWith("[[")) barrenWiki.set(this, [opened, this.now().offset]);
      return nok(code);
    }
    if (markdownLineEnding(code)) {
      // Micromark subtokenizes each physical line separately. Expose every
      // line ending so a multiline inline comment can span more than two chunks.
      effects.exit("obsidianCommentData");
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      previous = null;
      count++;
      return resume;
    }
    effects.consume(code);
    count++;
    if (code === closing.charCodeAt(1) && previous === closing.charCodeAt(0)) {
      // `====` and `[[]]` are text, while Obsidian hides an empty comment, `%%%%`.
      if (count <= 2 && opening !== "%%") return nok(code);
      effects.exit("obsidianCommentData");
      effects.exit("obsidianLiteral");
      return ok;
    }
    previous = code;
    return body;
  };
  const resume: State = (code) => {
    effects.enter("obsidianCommentData");
    return body(code);
  };
  return start;
};

// Standalone comment blocks may cross blank lines. Keep their complete source opaque.
// Obsidian reads a comment as inline wherever a paragraph is open, so one that
// would interrupt a paragraph, or that text follows on the line where it
// closes, is left to the inline construct and continues the paragraph (#357).
const tokenizeBlockComment: Tokenizer = function (effects, ok, nok) {
  const interrupt = this.interrupt;
  let opened = 0;
  let previous: number | null = null;
  let closed = false;
  const start: State = (code) => {
    if (code !== percentSign || interrupt) return nok(code);
    if (opened === 0) {
      effects.enter("obsidianBlockComment");
      effects.enter("obsidianCommentData");
    }
    effects.consume(code);
    opened++;
    return opened === 2 ? body : start;
  };
  const body: State = (code) => {
    if (code === null || (closed && markdownLineEnding(code))) {
      effects.exit("obsidianCommentData");
      effects.exit("obsidianBlockComment");
      return ok(code);
    }
    if (markdownLineEnding(code)) {
      effects.exit("obsidianCommentData");
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      previous = null;
      return before;
    }
    // Only blank space may follow the closing `%%` on its line.
    if (closed && !markdownSpace(code)) return nok(code);
    effects.consume(code);
    if (code === percentSign && previous === percentSign) closed = true;
    previous = code;
    return body;
  };
  const before: State = (code) => {
    if (code === null) {
      effects.exit("obsidianBlockComment");
      return ok(code);
    }
    if (markdownLineEnding(code)) {
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      return before;
    }
    effects.enter("obsidianCommentData");
    return body(code);
  };
  return start;
};

export const obsidianSyntax: Extension = {
  flow: {
    [percentSign]: { name: "obsidianBlockComment", tokenize: tokenizeBlockComment, concrete: true },
  },
  text: Object.fromEntries(
    [exclamationMark, leftSquareBracket, percentSign, equalsTo].map((code) => [
      code,
      { name: "obsidianLiteral", tokenize },
    ]),
  ),
};
export const obsidianTree: TreeExtension = {
  enter: {
    obsidianBlockComment(token) {
      this.enter({ type: "obsidianComment", value: this.sliceSerialize(token) }, token);
    },
    obsidianLiteral(token) {
      const raw = this.sliceSerialize(token);
      const wiki = raw.startsWith("[[") || raw.startsWith("![[");
      const embed = raw.startsWith("!");
      const value = raw.slice(wiki && embed ? 3 : 2, -2).replaceAll("\\|", "|");
      const divider = value.indexOf("|");
      const node: WikiLink | ObsidianComment | ObsidianHighlight = wiki
        ? {
            type: "wikiLink",
            value,
            embed,
            target: divider < 0 ? value : value.slice(0, divider),
            ...(divider >= 0 ? { label: value.slice(divider + 1) } : {}),
          }
        : { type: raw.startsWith("%%") ? "obsidianComment" : "obsidianHighlight", value };
      this.enter(node, token);
    },
  },
  exit: {
    obsidianBlockComment(token) {
      this.exit(token);
    },
    obsidianLiteral(token) {
      this.exit(token);
    },
  },
};
