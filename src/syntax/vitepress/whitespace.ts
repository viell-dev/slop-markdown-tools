import type Token from "markdown-it/lib/token.mjs";

/** Whether a token can border a whitespace-only Vue text node. */
export function inlineElement(token: Token, closing: boolean): boolean {
  if (token.nesting === (closing ? -1 : 1)) return true;
  if (
    ["code_inline", "image", "math_inline", "checkbox_input", "footnote_ref"].includes(token.type)
  )
    return true;
  if (token.type !== "html_inline") return false;
  return closing
    ? /^<\//.test(token.content) ||
        /\/>$/.test(token.content) ||
        /^<(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)\b/i.test(
          token.content,
        )
    : /^<[^/!]/.test(token.content);
}
export function onlyWhitespace(token: Token): boolean {
  return token.type === "softbreak" || (token.type === "text" && /^[ \t\n]+$/.test(token.content));
}
/**
 * The run of whitespace-only tokens that starts at `index`: the index of its
 * last token, whether it holds a newline, and whether it lies between two
 * inline elements, where Vue treats a newline differently from a space.
 */
export function whitespaceRun(
  tokens: readonly Token[],
  index: number,
): { last: number; newline: boolean; elementGap: boolean } {
  const before = tokens[index - 1];
  let last = index;
  let newline = false;
  for (;;) {
    const token = tokens[last]!;
    newline ||= token.type === "softbreak" || /\n/.test(token.content);
    if (last + 1 >= tokens.length || !onlyWhitespace(tokens[last + 1]!)) break;
    last++;
  }
  const after = tokens[last + 1];
  const elementGap = Boolean(
    before && after && inlineElement(before, true) && inlineElement(after, false),
  );
  return { last, newline, elementGap };
}
/** Adding or removing a newline in one of these gaps changes Vue's output. */
export function hasVueElementGap(tokens: readonly Token[]): boolean {
  for (let index = 0; index < tokens.length; index++) {
    if (!onlyWhitespace(tokens[index]!)) continue;
    const run = whitespaceRun(tokens, index);
    if (run.elementGap) return true;
    index = run.last;
  }
  return false;
}
