import type { Nodes } from "mdast";
import { textContent } from "../syntax/parse.js";
import { decodeNamedCharacterReference } from "decode-named-character-reference";
import { decodeHTMLAttribute } from "entities/decode";

/** An HTML open tag with its attributes, by CommonMark's grammar for raw HTML. */
const openTag =
  /<([A-Za-z][A-Za-z0-9-]*)((?:[ \t\r\n]+[A-Za-z_:][\w.:-]*(?:[ \t\r\n]*=[ \t\r\n]*(?:"[^"]*"|'[^']*'|[^ \t\r\n"'=<>`]+))?)*)[ \t\r\n]*\/?>/y;

const closeTag = /<\/([A-Za-z][A-Za-z0-9-]*)[ \t\r\n]*>/y;

/** The name of a complete inline CommonMark tag at the beginning of raw HTML. */
function htmlTagName(html: string): string | undefined {
  openTag.lastIndex = closeTag.lastIndex = 0;
  const tag = openTag.exec(html) ?? closeTag.exec(html);
  // A raw flow tag may span a blank line; an inline HTML token cannot.
  return tag && !/\n[ \t]*\n/.test(tag[0].replace(/\r\n?/g, "\n"))
    ? tag[1]?.toLowerCase()
    : undefined;
}

const attribute =
  /([A-Za-z_:][\w.:-]*)(?:[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)'|([^ \t\r\n"'=<>`]+)))?/g;

/**
 * Elements whose unfiltered content HTML reads as text. Renderer-specific
 * escaping belongs in htmlView(), before browser tokenization. Forgejo/Gitea
 * retain this default handling; `<plaintext>` has no end.
 */
const rawText = new Set([
  "iframe",
  "noembed",
  "noframes",
  "plaintext",
  "script",
  "style",
  "textarea",
  "title",
  "xmp",
]);

/** How a renderer serializes raw HTML before the browser reads it. */
export interface HtmlViewOptions {
  /** GFM escapes these tag starts, exposing their content as ordinary HTML. */
  tagfilter?: "github";
  /** Flow HTML filters every matching start; inline HTML filters one raw node. */
  flow?: boolean;
}

// Flow HTML is serialized with a final newline, even at source EOF. Keep
// that boundary in the filter without adding text bytes to the source view.
const githubTagfilterStart = String.raw`<(\/?)(iframe|noembed|noframes|plaintext|script|style|title|textarea|xmp)`;
const githubFlowTagfilter = new RegExp(
  githubTagfilterStart + String.raw`(?=[\t\n\f\r >]|/>|$)`,
  "gi",
);
const githubInlineTagfilter = new RegExp(
  "^" + githubTagfilterStart + String.raw`(?=[\t\n\f\r >]|/>)`,
  "i",
);
// Raw flow can contain spellings outside the inline HTML grammar. GitHub
// suppresses child headings for these, but its API modes differ in HTML.
// Decline exact anchors instead of treating their contents as ordinary tags.
const githubUnsupportedRawText = new RegExp(githubTagfilterStart + String.raw`(?:/(?!>)|\v)`, "i");

/** A tag that becomes an element, or the text between tags. */
type HtmlToken =
  | { name: string; attributes: string; close: boolean; selfClosing?: true }
  | { name?: undefined; text: string };

/**
 * HTML as a browser tokenizes it, in one forward pass: comments, which run to
 * the end when unterminated, declarations, and raw-text elements with their
 * content are left out, and a tag is read whole, so a `<!--` or `<h2>` inside
 * a quoted attribute value is part of the value.
 */
function htmlTokens(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const lower = html.toLowerCase();
  let copied = 0;
  const text = (end: number) => {
    if (end > copied) tokens.push({ text: html.slice(copied, end) });
  };
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at)) {
    let end: number;
    if (html.startsWith("<!--", at)) {
      const close = html.indexOf("-->", at + 4);
      end = close < 0 ? html.length : close + 3;
      text(at);
    } else if (html[at + 1] === "!" || html[at + 1] === "?") {
      const close = html.indexOf(">", at);
      end = close < 0 ? html.length : close + 1;
      text(at);
    } else {
      openTag.lastIndex = closeTag.lastIndex = at;
      const open = openTag.exec(html);
      const tag = open ?? closeTag.exec(html);
      if (!tag) {
        // A `<` that starts no tag is text.
        at++;
        continue;
      }
      const name = tag[1]!.toLowerCase();
      // An unquoted value may consume the slash. Only the suffix after the
      // attribute capture can contain the tag's actual self-closing marker.
      const selfClosing = open && tag[0].slice(1 + name.length + open[2]!.length).endsWith("/>");
      end = at + tag[0].length;
      text(at);
      if (!open) tokens.push({ name, attributes: "", close: true });
      else if (!rawText.has(name))
        tokens.push({
          name,
          attributes: tag[2]!,
          close: false,
          ...(selfClosing ? { selfClosing: true as const } : {}),
        });
      else {
        const close = name === "plaintext" ? -1 : lower.indexOf(`</${name}`, end);
        const after = close < 0 ? -1 : html.indexOf(">", close);
        end = after < 0 ? html.length : after + 1;
      }
    }
    copied = at = end;
  }
  text(html.length);
  return tokens;
}

/**
 * The anchors that HTML in a document adds: the `id` of any element and the
 * `name` of an `<a>`, with character references decoded once as HTML attribute
 * values. GitHub, Forgejo, and Gitea keep both on allowed elements and add their
 * `user-content-` prefix to them unless it is
 * already there, as they do to a link's fragment, so an `id` written with the
 * prefix is recorded without it. Every value of a repeated attribute counts:
 * Forgejo 16 and Gitea 1.26 keep the first, Gitea 1.25 the last.
 */
function htmlAnchors(tokens: HtmlToken[]): string[] {
  const anchors: string[] = [];
  for (const token of tokens) {
    if (token.name === undefined || token.close) continue;
    for (const match of token.attributes.matchAll(attribute)) {
      const attributeName = match[1]!.toLowerCase();
      if (attributeName !== "id" && !(token.name === "a" && attributeName === "name")) continue;
      const value = decodeHTMLAttribute(match[2] ?? match[3] ?? match[4] ?? "").replace(
        /^user-content-/,
        "",
      );
      if (value) anchors.push(value);
    }
  }
  return anchors;
}

/**
 * A character reference, which HTML decodes in an element's text. A numeric one
 * needs no semicolon, and one that names no character becomes U+FFFD.
 */
const characterReference = /&(?:#(\d+);?|#[xX]([0-9a-fA-F]+);?|([A-Za-z][A-Za-z\d]*);)/g;

function decodeReferences(text: string): string {
  return text.replace(
    characterReference,
    (
      reference: string,
      decimal: string | undefined,
      hex: string | undefined,
      name: string | undefined,
    ) => {
      if (name) return decodeNamedCharacterReference(name) || reference;
      const code = Number.parseInt((decimal ?? hex)!, decimal ? 10 : 16);
      const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
      return valid ? String.fromCodePoint(code) : "�";
    },
  );
}

/** Rendered text, with character references decoded once within each text token. */
function htmlText(tokens: HtmlToken[]): string {
  let text = "";
  for (const token of tokens) if (token.name === undefined) text += decodeReferences(token.text);
  return text;
}

const headingTag = /^h[1-6]$/;

/**
 * Headings written as HTML, as GitHub and Gitea 1.26 and later see them when
 * they generate anchors: the text content with inner tags removed and character
 * references decoded, and whether the tag sets its own `id`. As in HTML, a
 * heading's start tag also ends an open heading, and any heading's end tag
 * closes it. A heading left open at the end is not reported: the renderers
 * continue it through the Markdown that follows, which is not modeled.
 */
function htmlHeadings(tokens: HtmlToken[], closeAtEnd = false): { text: string; hasId: boolean }[] {
  const headings: { text: string; hasId: boolean }[] = [];
  let open: { text: string; hasId: boolean } | undefined;
  const close = () => {
    if (open) headings.push({ text: open.text, hasId: open.hasId });
    open = undefined;
  };
  for (const token of tokens) {
    if (token.name === undefined) {
      if (open) open.text += decodeReferences(token.text);
    } else if (headingTag.test(token.name)) {
      close();
      if (!token.close)
        open = {
          text: "",
          hasId: [...token.attributes.matchAll(attribute)].some(
            (item) => item[1]!.toLowerCase() === "id",
          ),
        };
    }
  }
  if (closeAtEnd) close();
  return headings;
}

/**
 * A paragraph as HTML, for headings that are written inline: the HTML tags as
 * written around the text that the renderers put between them, with the text's
 * own `<` and `&` escaped so that only real tags are read.
 */
function htmlView(node: Nodes, options: HtmlViewOptions = {}): string {
  if (node.type === "html")
    return options.tagfilter === "github"
      ? node.value.replace(options.flow ? githubFlowTagfilter : githubInlineTagfilter, "&lt;$1$2")
      : node.value;
  if (node.type === "break") return "\n";
  if ("children" in node)
    return node.children.map((child) => htmlView(child, { ...options, flow: false })).join("");
  return textContent(node).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
}

/** Whether a node is raw HTML or holds any. */
function containsHtml(node: Nodes): boolean {
  if (node.type === "html") return true;
  return "children" in node && node.children.some(containsHtml);
}

/**
 * The text of a node's HTML view as rendered:
 * `htmlText(htmlTokens(htmlView(node, options)))`. Without raw HTML in the
 * node, the view holds no tags, only its text with each `&` and `<` escaped,
 * which `htmlText` decodes again, so the text is read from the nodes without
 * the view. Serializing and tokenizing every Markdown heading, with the scans
 * that `containsHtml` and a source without `<` spare in the anchor code, took
 * 3-5% of profiles of linting and formatting; sparing them made formatting a
 * 501-file workspace about 4% faster. Keep `plainText` in step with
 * `htmlView` for nodes other than raw HTML.
 */
function htmlViewText(node: Nodes, options: HtmlViewOptions = {}): string {
  return containsHtml(node) ? htmlText(htmlTokens(htmlView(node, options))) : plainText(node);
}

/** What `htmlView` writes for a node without raw HTML, before escaping. */
function plainText(node: Nodes): string {
  if (node.type === "break") return "\n";
  if ("children" in node) return node.children.map(plainText).join("");
  return textContent(node);
}

/** Whether a raw HTML node is serialized as flow rather than inline HTML. */
function htmlFlow(node: Nodes, parent?: Nodes): boolean {
  return (
    node.type === "html" &&
    (parent?.type === "root" ||
      parent?.type === "blockquote" ||
      parent?.type === "listItem" ||
      parent?.type === "footnoteDefinition")
  );
}

/**
 * Escaping an inline filtered tag can expose markup inside its old attributes.
 * Raw-flow slash/VT spellings also have unsupported sanitizer behavior. Do not
 * guess anchors for either case or filter the assembled view a second time.
 */
function htmlViewUncertain(node: Nodes, options: HtmlViewOptions = {}): boolean {
  if (options.tagfilter !== "github") return false;
  if (node.type === "html")
    return options.flow
      ? githubUnsupportedRawText.test(node.value)
      : githubInlineTagfilter.test(node.value) && node.value.indexOf("<", 1) >= 0;
  return (
    "children" in node &&
    node.children.some((child) => htmlViewUncertain(child, { ...options, flow: false }))
  );
}
export {
  containsHtml,
  htmlTagName,
  htmlTokens,
  htmlAnchors,
  htmlHeadings,
  htmlText,
  htmlView,
  htmlViewText,
  htmlFlow,
  htmlViewUncertain,
};
