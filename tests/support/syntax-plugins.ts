import type { Extension as MdastExtension } from "mdast-util-from-markdown";
import type { Construct, State } from "micromark-util-types";
import type { Plugin } from "../../src/index.js";

/**
 * A plugin that supplies syntax but adds none, so that a document parsed with
 * it takes every path that the parser and rules keep for plugins' syntax.
 */
export const emptySyntax: Plugin = {
  name: "empty-syntax",
  syntax: { micromark: {}, mdast: {} },
};

/**
 * A plugin whose `@…@` in text becomes the node that `node` makes of the text
 * between, positioned over the whole `@…@`. `name` names its tokens, such as
 * `atTag`, and in kebab case the plugin, such as `at-tag`.
 */
export function atPlugin(name: string, node: (inner: string) => object): Plugin {
  const construct: Construct = {
    name,
    tokenize(effects, ok, nok) {
      let size = 0;
      const inside: State = (code) => {
        if (code === 64) {
          if (!size) return nok(code);
          effects.consume(code);
          effects.exit(name as never);
          return ok;
        }
        if (code === null || code < 0) return nok(code);
        size++;
        effects.consume(code);
        return inside;
      };
      return (code) => {
        effects.enter(name as never);
        effects.consume(code);
        return inside;
      };
    },
  };
  const tree: MdastExtension = {
    enter: {
      [name](token) {
        this.enter(node(this.sliceSerialize(token).slice(1, -1)) as never, token);
      },
    },
    exit: {
      [name](token) {
        this.exit(token);
      },
    },
  };
  return {
    name: name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
    syntax: { micromark: { text: { 64: construct } }, mdast: tree },
  };
}
