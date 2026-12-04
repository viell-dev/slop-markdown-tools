# Configuration

One configuration controls both `lint` and `format`. Without an mdrefine
configuration file, the settings of a markdownlint or Prettier configuration
apply, [converted](#fallback-to-markdownlint-and-prettier); without one of those
either, the `recommended` preset applies. Either way, the dialect is
[assumed](dialects.md#the-assumed-dialect). The command line can also give the
configuration or change some of its settings without a file; see [settings on
the command line](#settings-on-the-command-line).

## Configuration files

The file is named `mdrefine.config.jsonc`, `mdrefine.config.json`,
`mdrefine.config.mjs`, `mdrefine.config.js`, or `mdrefine.config.cjs`. The CLI
finds it this way:

1. `--config` names the file; nothing is searched. `--no-config`,
   `--config-inline`, and `--config-stdin` use no file; see [choose the
   configuration](#choose-the-configuration).
2. Otherwise, it starts in the directory that `--root` names, or else the
   current directory.
3. It looks in that directory and then in each one above, and stops at the first
   directory that is a Git repository (holds `.git`) or an Obsidian vault (a
   notes folder holding `.obsidian`), the starting one included, or at the
   filesystem root.

Two configuration files in one directory are an error. Configuration files do
not cascade: a file in a subdirectory is not merged with one above it. The
directory of the file that is found is usually the [workspace
root](cli.md#the-workspace-root).

Outside a Git repository or an Obsidian vault, the search goes on up to the
filesystem root, so a configuration in a parent folder, such as your home
directory, applies. So does a markdownlint or Prettier configuration there, such
as `~/.prettierrc`, through the
[fallback](#fallback-to-markdownlint-and-prettier). To stop the search at your
documents, create a configuration there or make the folder a Git repository.

### Fallback to markdownlint and Prettier

When no mdrefine configuration is found, the CLI converts the markdownlint and
Prettier configurations that the same search finds, in memory, and uses the
result in place of the `recommended` preset. The result uses no preset: it
enables what those tools check. `--no-competitor-config` turns this fallback
off; the options that [choose the configuration](#choose-the-configuration) also
bypass it. Converted ignores, file selections and overrides use the [workspace
root](cli.md#the-workspace-root), including an explicit `--root`. The Node API's
`loadConfig(start, explicit, competitorFallback, workspaceRoot)` accepts `false`
as its third argument to turn the fallback off, and an optional fourth argument
to set the workspace root. Portable `convertConfig({ markdownlint, prettier })`
converts objects without reading files. Neither changes dialect detection.

JavaScript, TypeScript, TOML, and JSON5 configurations contribute nothing, and
neither does a Prettier configuration whose `.prettierignore` excludes all
Markdown. When no file found can be used, the `recommended` preset applies. The
CLI names each file that it uses or leaves out on stderr; see [fallback
notices](cli.md#fallback-notices). `mdrefine config convert --write` saves the
converted configuration as a file; see [convert a
configuration](cli.md#convert-a-configuration).
[Integrations](integrations.md#configuration-conversion-and-fallback) describes
what is converted, which files are read, and how markdownlint's and Prettier's
comments apply during the fallback.

### File contents

JSONC allows comments and trailing commas. A JSON or JSONC file may start with a
byte order mark, and a syntax error in one is reported with its line and column.
A JavaScript file exports the configuration as its default export, or as
`module.exports` in CommonJS; Node.js reads an `.mjs` file as an ES module, a
`.cjs` file as CommonJS, and a `.js` file as the nearest `package.json` declares
with `type`, or by its syntax when none does. JavaScript configuration and
plugins run with your permissions, so load only code you trust. Unknown keys,
rule IDs, and preset names are errors, and so are rule options that the rule
does not accept; the message names the setting, as in
`"extends[1]" must be a preset name, not 5`.

```jsonc
{
  "extends": ["recommended", "github"],
  "ignore": ["generated/**"],
  "rules": { "style/wrap": ["warn", { "width": 100 }] },
  "overrides": [
    { "files": ["vault/**/*.md"], "rules": { "style/emphasis": "off" } },
  ],
}
```

For smaller prose diffs, `style/wrap` also offers
[`mode: "sentences"`](rules/style/wrap.md), which wraps long sentences
independently and starts recognized sentences on separate lines.

| Key              | Value                                          | Purpose                                                              |
| ---------------- | ---------------------------------------------- | -------------------------------------------------------------------- |
| `$schema`        | A string                                       | Ignored by the tool; gives an editor the [JSON Schema](#json-schema) |
| `extends`        | A preset name or a list of them                | [Presets](#presets) to start from                                    |
| `dialect`        | A [dialect](dialects.md) name                  | The renderer whose syntax documents are read in                      |
| `rules`          | Rule IDs and settings                          | [Rules and severity](#rules-and-severity)                            |
| `overrides`      | Objects with `files` and settings              | [Settings for some files](#overrides)                                |
| `codeFormatters` | Command entries, or `false`                    | [Opt-in code formatting](#code-formatters)                           |
| `vitepress`      | Renderer options                               | [VitePress syntax, source directory, and anchors](vitepress.md)      |
| `ignore`         | Path patterns                                  | [Documents not to process](#ignored-files-and-link-targets)          |
| `resolve`        | `{ "gitIgnored": …, "nestedRepositories": … }` | [More link targets](#ignored-files-and-link-targets)                 |
| `plugins`        | Files or package names                         | [Plugins](#plugins) to load                                          |

### JSON Schema

The configuration's JSON Schema lets an editor that reads JSON Schemas, such as
Visual Studio Code, complete and check the settings. The package ships it as
`config.schema.json`, matching the installed version; name it with `$schema`,
relative to the configuration file:

```jsonc
{
  "$schema": "./node_modules/mdrefine/config.schema.json",
  "extends": ["recommended", "github"],
}
```

The documentation site serves the schema of the version it documents at
`https://viell-dev.github.io/slop-markdown-tools/config.schema.json`, an address
that stays the same. In a JavaScript configuration file, a type annotation in a
comment gives an editor the same help:

```js
/** @type {import("mdrefine").Config} */
export default { extends: ["recommended", "github"] };
```

The schema describes the form of each setting. Rule IDs, preset names, and rule
options are checked when the tool runs, against the rules and presets of the
loaded plugins. The library exports the same schema as
[`configSchema`](api.md#other-exports).

## Presets

A **preset** is a named set of rule settings. The **dialect** is a separate
setting: it names the renderer whose syntax documents are read in, such as
GitHub's or Obsidian's, and so decides what counts as a table, a link, or a line
break. Each preset except `recommended` also sets a dialect. The
[rules](rules.md) page shows which presets enable each rule.

Presets are starting points with opinionated defaults, not a fixed style. Every
rule can be turned off or given another severity, and a rule whose choice
documents reasonably differ on, such as the emphasis marker or the wrapping
width, takes options for it; the [rules](rules.md) list them with their
defaults.

| Preset        | Sets the dialect | For                                                                                                             |
| ------------- | ---------------- | --------------------------------------------------------------------------------------------------------------- |
| `recommended` | No               | Any document: wrapping at 80 columns, markers, blank space, tables, valid links, problems that show on the page |
| `github`      | `github`         | Documents rendered by GitHub                                                                                    |
| `forgejo`     | `forgejo`        | Documents rendered by Forgejo, such as on Codeberg                                                              |
| `codeberg`    | `forgejo`        | The `forgejo` preset under another name                                                                         |
| `gitea`       | `gitea`          | Documents rendered by Gitea                                                                                     |
| `obsidian`    | `obsidian`       | An Obsidian vault                                                                                               |
| `vitepress`   | `vitepress`      | VitePress 2 pages; see [renderer options](vitepress.md#renderer-options)                                        |

Without `extends`, the configuration starts from `recommended`. `extends` names
one preset or lists several, and replaces that default, so name both, as in
`["recommended", "github"]`; `"extends": "github"` starts from `github` alone,
and `"extends": []` enables no rules. Presets apply in the order listed, then
the configuration's own settings, then each matching override in order. A later
setting for a rule replaces an earlier one as a whole, options included. A
plugin's presets are named with the plugin's name as a prefix, such as
`sample/recommended`, and presets may extend other presets; a cycle is an error.

### What `recommended` does

`recommended` sets no dialect, so it suits any document. Its rules report at
`warn`, except broken links, at `error`. `format` fixes everything in the first
five points:

- Wraps prose at 80 columns.
- Writes emphasis as `_text_`, strong text as `**text**`, bullets as `- item`,
  and ordered lists with `.`, numbered consistently, and indents list items
  consistently.
- Writes headings with `#`, code fences with backticks, thematic breaks as
  `---`, and one space after a block quote's `>`, also on lines that continue a
  quote without it.
- Aligns tables.
- Removes trailing spaces and repeated blank lines, puts a blank line around
  headings, lists, code fences, and tables where that is safe, and ends every
  file with a line break.
- Reports local links whose file or heading does not exist.
- Reports problems that show on the rendered page: a reference without a
  definition, a definition that nothing uses, an empty link, a skipped heading
  level, an image without alternative text, and a table row with the wrong
  number of cells.

The [rules](rules.md) index lists each of these rules. To leave one out, turn it
off under `rules`, such as `"rules": { "style/block-spacing": "off" }` for
compact spacing.

## Rules and severity

A rule's setting is its severity, `"off"`, `"warn"`, or `"error"`, or a list of
the severity and the rule's options, as in `["warn", { "width": 100 }]`; a list
of the severity alone, `["warn"]`, keeps the rule's default options. The [rules
reference](rules.md) lists every rule and its options.

`format` applies the edits of every enabled style rule, whether its severity is
`warn` or `error`. Problem rules only report. Errors make `lint` and `format`
exit with code `1`; warnings do so only beyond `--max-warnings`.

## Dialect

`dialect` sets the dialect of every document, and an override can set another
for some of them. `codeberg` is accepted as another name for `forgejo`.
`--dialect` on the command line replaces the dialect of the configuration and
its presets, though not one set by a matching override; the other [settings on
the command line](#change-settings) apply at the same point. When neither the
configuration, its presets and overrides, nor `--dialect` names one, the dialect
is [assumed](dialects.md#the-assumed-dialect).

## Code formatters

`codeFormatters` lets `format` send fenced code and selected front matter to
commands you choose. Install those tools yourself; no preset enables one. `lint`
checks Markdown rules, so use `format --check` to check code formatting. The
portable, synchronous library `format` never executes commands; library hosts
use [`formatWithCode`](api.md#formatting-embedded-code) from `mdrefine/node`.

```jsonc
{
  "codeFormatters": [
    {
      "id": "javascript",
      "languages": ["js", "javascript"],
      "command": "prettier",
      "args": ["--stdin-filepath", "{filepath}.js"],
    },
    {
      "id": "rust",
      "languages": ["rs", "rust"],
      "command": "rustfmt",
      "args": ["--emit", "stdout"],
    },
  ],
  "overrides": [{ "files": ["drafts/**"], "codeFormatters": false }],
}
```

Each entry has a unique lowercase `id`, an explicit `languages` array, an
executable `command`, and an `args` array. Languages are decoded fence names,
matched case-sensitively; aliases are listed explicitly. Indented code and
fences without a usable language are left as written. A single `["*"]` entry can
provide a fallback for other named languages. Duplicate language routes or IDs,
and more than one fallback, are configuration errors.

Arguments substitute only `{filepath}`, the absolute document filename. Append a
suffix when a tool chooses its parser from the extension, as the Prettier
example does. Code goes through stdin; the complete stdout becomes the code
body. The working directory is the workspace root, and its `node_modules/.bin`
comes before `PATH`, including Windows command shims. The selected tool
discovers its own configuration from that directory and filename. Commands are
passed as executable names and argument arrays.

Optional entry settings:

| Setting          | Meaning                                                                                                                                                           |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exclude`        | Document globs relative to the workspace root, with the same case-sensitive matching as overrides. An excluded exact route does not fall through to the fallback. |
| `timeoutMs`      | Invocation deadline in milliseconds, from 1 to 2,147,483,647. Default: 10,000.                                                                                    |
| `maxOutputBytes` | Maximum stdout bytes, from 1 to 1,073,741,824. Default: 1,048,576 (1 MiB).                                                                                        |

An array replaces inherited formatter entries; `false` disables them. Both forms
work in presets and overrides. A suppression such as
`<!-- mdrefine-disable engine/code-formatter -->`, a suppression for all rules,
or `mdrefine-disable-next-line` before the opening fence skips a block.

Markdown is formatted first, then selected code blocks in document order.
Container prefixes, metadata, the document's line endings, and safe fence
lengths are preserved. A guard approves only the requested code-body change and
checks the surrounding Markdown and alternative parser readings. It does not
prove that a tool preserves programming-language semantics.

A failed, missing, timed-out, non-UTF-8, oversized, or unsafe tool result keeps
that block's content and reports `engine/code-formatter`. The CLI exits with
`2`, and other safe edits remain available. Partial stdout is never inserted.

When a tool exceeds its timeout or output limit, mdrefine tries to end it and
the processes it started: on Unix it sends `SIGKILL` to the tool's process
group, and on Windows it runs `taskkill /T /F`. It reports the failure once that
attempt has succeeded and the tool has exited and closed its output. When the
attempt fails, or this does not happen within 10 seconds, the diagnostic instead
says that the tool's processes may still be running. When `taskkill` fails, the
diagnostic quotes its exit code and any message it printed, which names a
process that it could not end. On Windows, the diagnostic says instead that the
tool had already exited when mdrefine saw the tool exit before it started
`taskkill`, or when `taskkill` reports only that the tool's own process was not
found and the tool has since exited, as a tool that writes too much and then
exits can: the processes it started can then no longer be found from it, so they
may not have been stopped. A successful attempt does not reach processes that
detach themselves from the tool: on Unix, those that leave its process group,
and on Windows, those whose parent has already exited. On Unix it can also miss
processes that you are not permitted to signal.

Configured commands, including commands in JSON files, run with your
permissions; use configurations and tools you trust.

### Front matter formatters

An entry's optional `frontMatter` array selects `"yaml"`, `"toml"`, or both,
independently of its fence `languages`. Use `languages: []` for metadata only; a
fence fallback never selects metadata. Duplicate front matter routes are
configuration errors.

```jsonc
{
  "codeFormatters": [
    {
      "id": "yaml-properties",
      "languages": [],
      "frontMatter": ["yaml"],
      "command": "prettier",
      "args": ["--parser", "yaml", "--stdin-filepath", "{filepath}.yaml"],
    },
  ],
}
```

The tool receives the body without delimiters, including comments and Obsidian
properties, and returns the complete body on stdout. mdrefine preserves the
opening and closing delimiters and their position, restoring the document's line
endings. Configure a TOML-capable formatter with `frontMatter: ["toml"]` to
handle TOML; mdrefine bundles no YAML or TOML printer. VitePress recognizes YAML
front matter only, so TOML-like text there is not sent to a formatter. Front
matter whose closing delimiter would fall inside a code block, an HTML block, or
display math is not sent either, outside VitePress: renderers disagree whether
it is metadata, so it stays as written.

The same exclusions, range selection, suppressions, timeouts, output limits, and
failure diagnostics apply as for fenced code. The guard permits only the
selected metadata value to change, and checks the surrounding Markdown and
alternative readings. TOML also renders as ordinary Markdown in several hosts: a
tool result that changes that reading is refused. Delimiter injection and
changes to the boundary are refused. The guard cannot prove that a formatter
preserves YAML or TOML meaning, comments, property types, or
application-specific metadata semantics; select a formatter that preserves them.
Ordinary Markdown formatting still compares metadata exactly. Only the Node host
executes these commands; the portable entry never does.

## Overrides

Each entry of `overrides` applies its `dialect`, `rules`, `ruleUpdates`, and
`codeFormatters` to the documents that match one of its `files` patterns:

```jsonc
{
  "extends": ["recommended", "github"],
  "overrides": [
    {
      "files": ["CHANGELOG.md", "generated/**"],
      "rules": { "style/wrap": "off" },
    },
  ],
}
```

`ruleUpdates` patches individual rules: it keeps their severity unless specified
and merges the named options into their current options.

```jsonc
{
  "extends": ["recommended", "github"],
  "overrides": [
    {
      "files": ["docs/**/*.md"],
      "ruleUpdates": { "style/wrap": { "options": { "width": 72 } } },
    },
  ],
}
```

Below `docs/`, this wraps at 72 columns, with the severity and the other options
that `recommended` gives `style/wrap`. The same override under `rules` would
replace the whole setting, so it would have to repeat the severity.

A patch can also prepare a rule that is off: its options are stored without
turning it on, and a later override can turn it on with `"severity": "warn"`. A
rule absent so far starts off. Setting severity to `off` keeps its options, so a
later patch can enable it again. Options merge shallowly: a nested object
replaces the earlier nested object. Each override applies its `rules` first as
whole-setting replacements, then its `ruleUpdates`. Matching overrides run in
order, with presets' overrides before local overrides. Enabled rules validate
the final merged options when they run; a partial patch need not supply every
required option by itself.

Patterns are globs, such as `docs/**/*.md`, matched against paths relative to
the workspace root, with forward slashes. A pattern matches files whose names
start with a dot, too. Patterns match letter case exactly on every system, so
that a configuration selects the same files in CI on Linux as on Windows or
macOS, where patterns on the command line and, in most repositories,
`.gitignore` files [ignore case](cli.md#which-files-are-processed).

## Ignored files and link targets

`ignore` lists path patterns, written like those of overrides, for documents
that are never linted or formatted. They remain link targets, so links to them
are still checked.

The CLI also leaves out what Git ignores, decided [as Git decides
it](cli.md#which-files-are-processed), nested Git repositories, symbolic links,
and the directories `.git`, `.obsidian`, `node_modules`, `dist`, and `coverage`.
`resolve` makes two of these available as link targets, without ever selecting
them for linting or formatting:

```jsonc
{
  "resolve": { "gitIgnored": true, "nestedRepositories": true },
}
```

Both default to `false`. The Markdown files of such a target are read only when
a link's fragment needs checking.

The directories that the CLI does not visit, and the targets of symbolic links
and junctions, are still link targets: a link that names a path in or through
them is checked on disk. A path whose real location lies outside the workspace
root is not read and is reported as not checkable. A Git-ignored directory stays
out unless `resolve.gitIgnored` asks for it, whatever its name, and an Obsidian
search by note name does not look in these directories.

## Plugins

`plugins` lists plugins to load, as strings:

```jsonc
{
  "plugins": ["./rules.mjs", "sample-plugin"],
  "extends": ["recommended", "local/recommended"],
  "rules": { "sample/no-placeholder": "error" },
}
```

An entry that starts with `.` or is an absolute path names a file, relative to
the configuration file's directory. Any other entry names a package, found from
the configuration file as Node.js finds an `import`. A plugin adds rules and
presets, named with the plugin's name as a prefix: above, the file's plugin
calls itself `local` and the package's plugin `sample`. Only a configuration
file can name plugins; the CLI has no option for them.

A plugin runs with your permissions when the configuration is loaded. A plugin
that cannot be loaded stops the command with exit code `2`.
[Plugins](plugins.md) describes how to write one and how a package is found.

## Suppression comments

markdownlint's and Prettier's comments apply only during the
[fallback](#fallback-to-markdownlint-and-prettier). A hand-written mdrefine
configuration or one written by `config convert` ignores all markdownlint and
Prettier comments and pragmas. The [conversion
guide](integrations.md#coming-from-prettier-or-markdownlint) describes their
scopes and how shared rules behave. There is no configuration setting that
enables their comments.

```markdown
<!-- mdrefine-disable style/wrap -->

Keep the wrapping in this region.

<!-- mdrefine-enable style/wrap -->

<!-- mdrefine-disable-next-line style/emphasis -->
Keep *this* delimiter.
```

`mdrefine-disable` turns rules off from the comment on, and `mdrefine-enable`
turns them on again; without rule names, they apply to every rule. A named
enable also removes that rule's suppression after an all-rule disable, leaving
other rules suppressed. It does not enable a rule that the configuration turns
off. `mdrefine-disable-next-line` applies to the next line only, even when it is
blank, so place it directly above the line. A suppressed rule reports nothing
there and changes nothing that touches the region, so a paragraph that crosses
into it is left as written. Each comment takes effect in source order, including
adjacent comments on one line. A next-line directive applies to the physical
line after its closing `-->`. Directives inside code examples or quoted HTML
attributes do nothing. HTML code and raw-text content is opaque within each
parsed HTML node; it does not hide directives in later Markdown blocks.

**In VitePress:** keep a directive in a separate Markdown block, with a blank
line between it and a Vue component. Comments within an opaque component or
literal VitePress block do not control rules.

## Settings on the command line

The command line can supply the whole configuration without a file, or change a
few settings of the configuration in effect. `npx mdrefine` then works with the
settings you want in any project, or on a single file, and a script can carry
its own settings:

```sh
npx mdrefine format --write --extends recommended,github --rule style/wrap.width=100
npx mdrefine lint --no-config notes/draft.md
npx mdrefine lint --config-inline "{extends: [recommended, github], rules: {style/emphasis: off}}"
generate-settings | npx mdrefine format --write --config-stdin
```

### Choose the configuration

These options each choose the whole configuration, and combining two of them is
an error:

| Option                       | Configuration                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| None of these                | The file that the [search](#configuration-files) finds, or the [fallback](#fallback-to-markdownlint-and-prettier) |
| `--config <file>`            | That file                                                                                                         |
| `--config-inline <document>` | The configuration that the document holds                                                                         |
| `--config-stdin`             | The configuration that the document read from stdin holds                                                         |
| `--no-config`                | None: the defaults, as in a directory without any configuration                                                   |

A configuration from the command line replaces any that the search would find;
it is never merged with one. A document holds the same settings as a
configuration file, in YAML or JSON. Like a file, a document without `extends`
starts from `recommended`, so `--config-inline "{}"` has the same effect as
`--no-config`. `--no-config`, `--config-inline`, and `--config-stdin` look for
no configuration file and convert no markdownlint or Prettier settings. The
[workspace root](cli.md#the-workspace-root) is then found as without a
configuration file: the Git repository or Obsidian vault where the upward search
stops, else the current directory, unless `--root` names it. The patterns of the
document's `overrides` and `ignore` match paths from that root.

YAML's flow style, which looks like JSON without the double quotes around names
and words, survives shells that remove double quotes from an argument. On
Windows, npm's `.cmd` launchers and Windows PowerShell 5.1 do:

```sh
npx mdrefine lint --config-inline "{rules: {style/wrap: [warn, {width: 100}]}}"
```

Keep a `--config-inline` document on one line, in flow style as above. On
Windows, npm's `.cmd` launchers, which `npx` runs, pass an argument only up to
its first line break, so a document of several lines would be cut short. Pipe a
longer document to `--config-stdin` instead. A configuration file is still JSON,
JSONC, or JavaScript, and `--config` refuses a `.yaml` or `.yml` file; pipe that
to `--config-stdin` too:

```sh
cat settings.yaml | npx mdrefine lint --config-stdin
```

JSON is YAML too. A document that starts as a JSON object, with a quoted name or
a comment after the opening brace, is read as JSONC, as a `.jsonc` file is, so
its errors name the JSON syntax. A YAML name that holds a colon, such as
`width:100` in JSON that lost its quotes, is an error, since YAML needs a space
after the colon. A document is YAML 1.2, so a `%YAML 1.1` directive, under which
`off` would read as false, is an error, and so is an alias inside the node that
it names, whose value would never end. A document cannot name `plugins`, which
load from a configuration file's directory; use `--config` for them. It can set
everything else, code formatters included. `--config-stdin` cannot be combined
with a document read from [stdin](cli.md#read-from-stdin).

### Change settings

`--extends`, `--rule`, and `--dialect` change the configuration from any of
these sources, including the fallback's:

- `--extends <presets>` replaces the configuration's `extends`. Separate the
  presets with commas, repeat the option, or both:
  `--extends recommended,github` is the same as
  `--extends recommended --extends github`. Like `extends`, it replaces the
  default `recommended`, so `--extends github` alone starts from `github`, and
  `--extends ""` from no preset.
- `--rule <id>=<severity>` sets a rule's severity and keeps its options.
  `--rule <id>.<option>=<value>` sets one option and keeps the severity and the
  other options, as an override's [`ruleUpdates`](#overrides) does. Repeat it to
  change more; each applies to the result of the ones before it. A plugin's rule
  ID can hold a dot, so the longest rule ID that the text before `=` starts with
  names the rule: `--rule example/some.rule=off` turns off `example/some.rule`
  when that rule exists, and otherwise sets the option `rule` of `example/some`.
- `--dialect <dialect>` replaces the [dialect](#dialect).

They apply after the presets and the configuration's own settings, and before
its [overrides](#overrides), so the settings that a project made for some of its
files keep applying to them. With this configuration,
`npx mdrefine format --write --rule style/wrap.width=100` wraps every document
at 100 columns except the changelog, which is not wrapped:

```jsonc
{
  "overrides": [{ "files": ["CHANGELOG.md"], "rules": { "style/wrap": "off" } }],
}
```

An option's value is a number, `true`, `false`, or `null` as written. Text that
starts with `"`, `'`, `[`, or `{` and reads as YAML is that string, list, or
mapping, as in `--rule "example/rule.names=[a, b]"`. Anything else is the text
as written, so `--rule style/list-marker.marker=*` needs no quotes; quote a
string that would read as something else, as in
`--rule "example/rule.pattern='[a-z]+'"`.

An unknown preset or rule, a severity other than `off`, `warn`, or `error`, and
options that an enabled rule does not accept are errors that name the option. An
option set for a rule that stays off takes effect only where an override turns
the rule on, and a notice on stderr says so.

With the [fallback](#fallback-to-markdownlint-and-prettier), a rule that these
options turn on and that converts from no markdownlint or Prettier setting
reports as it does with an mdrefine configuration, at the severity given. A
severity that `--rule` gives holds too, where the fallback would report a
Prettier preference as a warning. A rule converted from markdownlint still
follows markdownlint's
[comments](integrations.md#configuration-conversion-and-fallback):
`markdownlint-disable` turns it off where it turns off the markdownlint check,
and a `markdownlint-configure-file` comment that changes a check's settings
replaces the command line's changes to the rules converted from that check in
that document. The command line's changes to other rules still apply there.

## Inspect the result

`config explain` prints, as JSON, the configuration in effect for one document:
the workspace `root`, the configuration file as `config` (or `null`), the
document's `path` from the root with forward slashes, and the `effective`
settings, with the dialect assumed for that document and the overrides that
match it. The document need not exist, but like an input of `lint` it must lie
inside the workspace.

```sh
npx mdrefine config explain notes/example.md
```

It reads the options that [choose](#choose-the-configuration) and
[change](#change-settings) the configuration, `--no-competitor-config`, and
`--root`, before or after `explain`. When the settings come from the
[fallback](#fallback-to-markdownlint-and-prettier), the JSON also has a
`conversion` object, with the converted settings, the files used and not used,
and what was not carried over; see [fallback notices](cli.md#fallback-notices).
When the command line gives or changes settings, the JSON also has a
`commandLine` object: the `document` of `--config-inline` or `--config-stdin`,
the `extends` of `--extends`, the `dialect` of `--dialect`, and the `rules` that
`--rule` set, as they stand before the overrides apply. Settings that `lint`
would refuse for the document, such as an unknown rule, are an error here too.
