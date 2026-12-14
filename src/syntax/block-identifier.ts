import type { Nodes, Text } from "mdast";
import type { Document } from "../core/types.js";
import { hasSyntaxPlugins, range } from "./parse.js";

/**
 * An Obsidian block identifier as the source writes it, as the Obsidian help
 * defines one: a `^` followed by Latin letters, digits, and hyphens, after a
 * space at the end of a block, or alone on the block's last line, such as
 * after a list or a quote.
 */
const blockIdentifierSource = /(?:^|[ \t\r\n])\^([A-Za-z0-9-]+)[ \t]*$/;

/**
 * The block identifier that ends a paragraph or heading, without its `^`, and
 * the text node that holds it; undefined when the block ends otherwise. An
 * identifier must end the block, so `^id` before other inline content, such
 * as emphasis or a link, is text, and so is an escaped `\^id`.
 */
export function blockIdentifier(
  document: Document,
  node: Nodes,
): { id: string; node: Text } | undefined {
  if (node.type !== "paragraph" && node.type !== "heading") return undefined;
  const last = node.children.at(-1);
  if (last?.type !== "text") return undefined;
  // The built-in grammar keeps every `^` of a text node's source in its value,
  // so most blocks are settled without slicing the source, which rules and
  // Obsidian's anchors do for every paragraph and heading; measured with the
  // anchor shortcuts that `htmlViewText` describes. Recheck if a built-in
  // construct drops characters from text. A plugin's text node may hold other
  // text than its source.
  if (!last.value.includes("^") && !hasSyntaxPlugins(document)) return undefined;
  const match = blockIdentifierSource.exec(document.source.slice(...range(last)));
  return match ? { id: match[1]!, node: last } : undefined;
}
