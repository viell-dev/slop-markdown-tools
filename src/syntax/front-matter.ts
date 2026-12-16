import type { Literal } from "mdast";

/**
 * TOML front matter, between `+++` lines, which every dialect but VitePress
 * reads. YAML front matter is mdast's own `Yaml`. `value` is the text between
 * the lines.
 */
export interface Toml extends Literal {
  type: "toml";
}
declare module "mdast" {
  interface RootContentMap {
    toml: Toml;
  }
  interface FrontmatterContentMap {
    toml: Toml;
  }
}
