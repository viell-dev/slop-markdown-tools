export {
  lint,
  format,
  applyEdits,
  semanticFingerprint,
  builtInRules,
  ruleRegistry,
} from "./core/engine.js";
export {
  resolveConfig,
  validateConfig,
  configSchema,
  presets,
  dialects,
  dialectAliases,
  canonicalDialect,
} from "./config/resolve.js";
export { parse, range, textContent } from "./syntax/parse.js";
export type { ParseOptions } from "./syntax/parse.js";
export { createWorkspace } from "./workspace/index.js";
export { unifiedDiff } from "./cli/diff.js";
export type { LookupResult, WorkspaceOptions, WorkspaceSource } from "./workspace/index.js";
export type {
  Dialect,
  VitePressOptions,
  DialectName,
  Severity,
  RuleSetting,
  JsonSchema,
  JsonSchemaObject,
  Edit,
  Finding,
  Diagnostic,
  Document,
  LinkResolution,
  Workspace,
  RuleContext,
  Phase,
  Rule,
  Plugin,
  Override,
  CodeFormatter,
  ResolveOptions,
  Config,
  ResolvedConfig,
  ResolveConfigOptions,
  ProcessOptions,
  SourceRange,
  FormatResult,
} from "./core/types.js";
export type { Toml } from "./syntax/front-matter.js";
export type { ObsidianComment, ObsidianHighlight, WikiLink } from "./syntax/obsidian.js";

export { convertConfig, competitorMappings } from "./config/convert.js";
export type {
  ConversionReport,
  CompetitorMapping,
  CompetitorCompatibility,
} from "./config/convert.js";
