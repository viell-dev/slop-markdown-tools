import { blockSpacing } from "./block-spacing.js";
import { codeBlock } from "./code-block.js";
import { markerRule } from "./emphasis.js";
import { heading } from "./heading.js";
import { inlineCode } from "./inline-code.js";
import { finalNewline, lineEndingRule } from "./line-ending.js";
import { definitionSpacing, linkTitle } from "./link-format.js";
import { noTabs, proseSpace } from "./prose-whitespace.js";
import { table } from "./table.js";
import { wrap } from "./wrap.js";
import type { Rule } from "../core/types.js";

const styleRules: Record<string, Rule> = {
  "style/line-ending": lineEndingRule,

  "style/code-block": codeBlock,
  "style/link-title": linkTitle,
  "style/definition-spacing": definitionSpacing,
  "style/wrap": wrap,
  "style/no-tabs": noTabs,
  "style/prose-space": proseSpace,
  "style/inline-code": inlineCode,
  "style/emphasis": markerRule("emphasis", "_"),
  "style/strong": markerRule("strong", "*"),
  "style/table": table,
  "style/final-newline": finalNewline,
  "style/heading": heading,
  "style/block-spacing": blockSpacing,
};
export { styleRules };
