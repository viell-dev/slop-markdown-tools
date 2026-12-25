import MarkdownIt from "markdown-it";
import { componentPlugin } from "@mdit-vue/plugin-component";
import { expect, it } from "vitest";
import { components } from "../../src/syntax/vitepress/components.js";
import { readVitePress } from "../../src/syntax/vitepress/reader.js";

const reader = new MarkdownIt({ html: true }).use(components);
const plugin = new MarkdownIt({ html: true }).use(componentPlugin);
const noBreak = "\u00a0";
const ideographic = "\u3000";

it.each([
  "Text <b>bold</b> and <Badge type='tip' />.",
  "<Foo :a='1' @click=run />\n\nText",
  "<Foo>one line</Foo>",
  "<div class=a>\n\n*text*\n\n</div>",
  "<b>text\n\n<!-- comment -->\n\n<?php ?>",
  `<Foo${noBreak}a=1>\n\n</Foo>`,
  `Text <b${`${ideographic}a`.repeat(10)}>.`,
  `Text <b title="${noBreak.repeat(50)}" lang='${ideographic.repeat(50)}'>.`,
  `Text <b> ${`word${ideographic}`.repeat(50)}`,
])("reads the tags of %j as the component plugin does", (source) => {
  expect(reader.parse(source, {})).toEqual(plugin.parse(source, {}));
});

it("reads a tag with more than ten spaces outside ASCII as text", () => {
  const tag = `<b${`${noBreak}a`.repeat(11)}>`;
  expect(plugin.renderInline(tag)).toBe(tag);
  expect(reader.renderInline(tag)).toBe(reader.utils.escapeHtml(tag));
  const types = readVitePress(`Text ${tag}`)[1]!.children!.map((token) => token.type);
  expect(types).toEqual(["text"]);
});

// Each no-break space doubles the plugin's time: without the limit, one of these takes minutes.
it.each(["Text <b", "<b", "<Foo", "[<b"])(
  "reads %j with an unfinished tag without trying each combination of its spaces",
  (start) => {
    const source = `${start}${` a=x${noBreak}y`.repeat(30)} zz=foo=bar>`;
    expect(reader.parse(source, {}).map((token) => token.type)).toEqual([
      "paragraph_open",
      "inline",
      "paragraph_close",
    ]);
  },
);
