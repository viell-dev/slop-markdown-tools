// Documents for the Obsidian check (scripts/obsidian-check.mjs), besides the generated ones:
// Obsidian's own syntax, which the HTML renderers of tests/unit/renderers.test.ts do not know,
// the cases where one of Obsidian's views showed what the HTML renderers did not (#15, #306,
// #391, #395, #397, #398, #399, #404, #405, #407, #408, #409, #411, #414,
// #428, #429, #433, #434, #435, #436, #437, #438, #439, #441, #1008), and those that the check
// has to read with care (#385, #400, #401, #403, #406, #410, #421). Each paragraph is long enough
// that formatting at 30 or 80 columns reflows it, unless the tool leaves it as written. Every word
// is synthetic.

import { boundaryFixtures } from "./obsidian-boundaries.mjs";
import { referenceFixture, sentenceFixture, tabSuppressionFixture } from "./common.mjs";

/** @type {{ name: string, source: string, wrapMode?: string, referenceLinks?: boolean }[]} */
export const fixtures = [
  {
    ...referenceFixture,
    // Live Preview shows new definitions and misreads reference images. Only
    // Body links with an existing used definition convert; the heading, callout
    // title and sized image stay inline.
    source:
      '# [The guide](https://example.com/setup "Setup")\n\n> [!note] See [the guide](https://example.com/setup "Setup")\n> A body line.\n\nRead [the guide](https://example.com/setup "Setup") and [the existing link][guide].\n\n![The picture|100](https://example.com/picture.png "Picture")\n\n[guide]: https://example.com/setup "Setup"\n',
  },
  sentenceFixture,
  tabSuppressionFixture,
  ...boundaryFixtures,
  {
    // #682: one space after quote markers; a tag and a callout's marker keep theirs.
    name: "quote marker spacing",
    source:
      ">  Some *words* in a quote, enough for the text to wrap at thirty columns.\n\n>Some *words* without a space, enough for the text to wrap at thirty columns.\n\n>#tag stays text directly after the marker, enough to wrap at thirty columns.\n\n>  [!tip] Two spaces keep this text\n> Some *words* below it.\n",
  },
  {
    // #713: prefixes where both views stay the same, and the held lazy lines.
    name: "lazy continuation lines",
    source:
      "> Some *words* in a quote, enough for the text\nto wrap at thirty columns.\n\n- Some *words* in an item, enough for the text\nto wrap at thirty columns.\n\n> - Some *words* in a quoted item, enough\n> to wrap at thirty columns.\n\nA note[^1].\n\n[^1]: Some *words* in a footnote, enough\nto wrap at thirty columns.\n\n> > Some *words* in a nested quote, enough\n> to wrap at thirty columns.\n",
  },
  {
    // #441: the empty marker needs a separator to retain Live Preview's list styling.
    name: "empty bullet marker before lazy text",
    source: "- \nSome *words* after the marker, enough for the text to wrap at thirty columns.\n",
  },
  {
    name: "empty ordered marker before indented text",
    source:
      "1.  \n   Some *words* inside the item, enough for the text to wrap at thirty columns.\n",
  },
  {
    name: "nested empty bullet marker with a tab",
    source:
      "- Parent\n\n  +\t\n  Some *words* after the marker, enough for the text to wrap at thirty columns.\n",
  },
  {
    name: "long empty ordered marker",
    source:
      "1234567890. \nSome *words* after the marker, enough for the text to wrap at thirty columns.\n",
  },
  {
    name: "empty bullet marker at the document end",
    source: "- \t",
  },
  {
    // #411: definition-like container continuations hide any destination token.
    name: "reference-like start introduced in a list",
    source: "1. words before [a]: <https://example.com/x> **after**\n",
  },
  {
    name: "reference-like start introduced in a quote",
    source: "> words before [a]: https://example.com/x **after**\n",
  },
  {
    name: "existing reference-like container line",
    source: "> words before\n> [a]: relative.md\n> words after\n",
  },
  {
    name: "reference destination after a blank quote line",
    source: "> before\n> [a]:\n>\n> ordinary *after*\n",
  },
  {
    name: "split reference-like label in a quote",
    source: "> before\n> [a\n> b]: https://example.com/x ordinary after\n",
  },
  {
    name: "tab after an inline reference-like label",
    source: "> before [a]:\thttps://example.com/x ordinary after\n",
  },
  {
    name: "nested opening bracket in a reference-like label",
    source: "> before [a[b]: https://example.com/x ordinary after\n",
  },
  {
    // #428: Reading view and Live Preview continue HTML past a lazy container end.
    name: "HTML continued outside a list",
    source: "* <div> a\n*b*\n</div>\n*c*\n\nAfter *d*.\n",
  },
  {
    // #762: both views read a lazy line that could start a type 7 HTML block as more of the
    // container's paragraph, as CommonMark does.
    name: "lazy type 7 HTML lines in containers",
    source:
      "- Some *words* in an item, enough for the text to wrap at thirty columns,\n<span>\nmore *words* after the tag, also enough to wrap.\n</span>\n\n1. Some *words* in an ordered item, enough to wrap at thirty columns,\n<i>\nmore *words*.\n</i>\n- Another *item* follows it here.\n\n- > Some *words* in a quoted item, enough to wrap at thirty columns,\n<b>\nmore *words*.\n</b>\n\n> - Some *words* in a listed quote, enough to wrap at thirty columns,\n<i>\nmore *words*.\n</i>\n",
  },
  {
    name: "unclosed HTML continued outside a quote",
    source: "> <div> a\n*b*\n\nAfter *c*.\n",
  },
  {
    name: "raw HTML terminated outside a list",
    source: "- <pre>\n*b*\n</pre>\n*c*\n\nAfter *d*.\n",
  },
  {
    name: "void HTML followed by literal list text",
    source: "- <hr>\n*b*\n\nAfter *c*.\n",
  },
  {
    name: "contained HTML opener inside an earlier HTML reading",
    source: "- <hr>\n> <div>\n\n*b*\n</div>\n\nAfter *c*.\n",
  },
  {
    name: "consecutive HTML roots in a list",
    source: "- <hr><div>\n\n*b*\n</div>\n\nAfter *c*.\n",
  },
  {
    name: "closed HTML roots before an independent paragraph",
    source: "- <hr><div></div>\n\n*b*\n\nAfter *c*.\n",
  },
  {
    name: "generic HTML root after an explicit comment closer",
    source: "- <!-- c --> <div>\n\n*b*\n</div>\n\nAfter *c*.\n",
  },
  {
    name: "code after a void HTML root before an independent paragraph",
    source: "- <hr> `<div>`\n\n*b*\n\nAfter *c*.\n",
  },
  {
    name: "short code runs on separate lines between HTML roots",
    source: "- <hr> `\n  <div>\n  `\n\n*b*\n</div>\n\nAfter *c*.\n",
  },
  {
    name: "escaped backtick closing code between HTML roots",
    source: "- <hr> `a\\` <div> `\n\n*b*\n</div>\n\nAfter *c*.\n",
  },
  {
    name: "URL autolink after a void HTML root",
    source: "- <hr> <https://example.com>\n\nAfter *c*.\n",
  },
  {
    name: "email autolink after a void HTML root",
    source: "- <hr> <a@example.org>\n\nAfter *c*.\n",
  },
  {
    // #433: Live Preview starts an unfinished fence inside the parser's HTML block.
    name: "unfinished code after contained HTML",
    source: "- <hr> ```\n  <div>\n  ```\n\n*b*\n</div>\n\nAfter *c*.\n",
  },
  {
    name: "confirmed inline code end after contained HTML",
    source: "- <hr> ```\n  <div>\n  words ```\n\n*b*\n</div>\n\nAfter *c*.\n",
  },
  {
    // #429: only continuation lines receive the quote styling in Live Preview.
    name: "quote opened on an ordered list marker line",
    source: "1. > words inside a block quote on a list marker line\n",
  },
  {
    name: "quote opened on an unordered list marker line",
    source: "- > first words\n  > other words on a quote continuation\n",
  },
  {
    name: "quote nested on a quoted list marker line",
    source: "> - > words inside a nested quote on the list marker line\n",
  },
  {
    // #306: Live Preview shows a link whose text spans lines as its Markdown source.
    name: "link text",
    source:
      "Some words before [a link whose text is long enough to wrap](https://example.com/page) and some words after it.\n",
  },
  {
    // #15: a code span that spans lines.
    name: "code span",
    source:
      "Some words before `a code span with several words inside it` and some words after the span.\n",
  },
  {
    name: "wikilink with an alias",
    source:
      "Some words before [[Some Note|an alias with several words in it]] and [[Other Note#Heading]] after.\n",
  },
  {
    name: "embed",
    source:
      "Some words before ![[picture.png|100]] and ![[Some Note#Heading]] and more words after.\n",
  },
  {
    name: "highlight",
    source:
      "Some words before ==a highlight with several words in it== and some more words after it.\n",
  },
  {
    name: "comment",
    source: "Some words before %%a comment with several words in it%% and some more words after.\n",
  },
  {
    name: "tags",
    source: "Some words with #tag and #nested/tag-name in the middle and some more words after.\n",
  },
  {
    name: "math",
    source:
      "Some words before $a + b = c$ and $$x^2$$ inline and a sum of $5 and $6 after it all.\n",
  },
  {
    name: "callout",
    source:
      "> [!note] A title with several words\n> A body line with enough words to be reflowed at a narrow width, and more.\n",
  },
  {
    name: "folded callout",
    source:
      "> [!tip]- Folded title\n> A body line with enough words to be reflowed at a narrow width, and more.\n",
  },
  {
    name: "footnote",
    source:
      "Some words with a footnote[^1] and an inline one^[with words inside] after.\n\n[^1]: The footnote's text with enough words to be reflowed at a narrow width.\n",
  },
  {
    name: "task list",
    source:
      "- [ ] A task with enough words to be reflowed at a narrow width, and more\n- [x] A done task with enough words to be reflowed at a narrow width\n",
  },
  {
    name: "block identifier",
    source:
      "A paragraph with enough words to be reflowed at a narrow width, and more. ^block-id\n\nSee [[#^block-id]] here.\n",
  },
  {
    name: "strikethrough and emphasis",
    source:
      "Some words with ~~struck words in a row~~ and *emphasis with words* and **strong words** after.\n",
  },
  {
    name: "nested list",
    source:
      "1. An item with enough words to be reflowed at a narrow width\n   - A nested item with enough words to be reflowed too\n2. Another item\n",
  },
  {
    // #385: Live Preview shows the list's indentation on a code block's lines, and the list
    // rules change it.
    name: "code block opening a list item",
    source:
      "  1. An item with enough words to be reflowed at a narrow width\n     + ```js\n         let a = 1;\n       let b = 2;\n       ```\n",
  },
  {
    name: "code block later in a list item",
    source:
      "  - An item with enough words to be reflowed at a narrow width\n\n    ```js\n      let a = 1;\n    let b = 2;\n    ```\n",
  },
  {
    name: "literal URL",
    source:
      "Some words before https://example.com/a/rather/long/path/to/a/page and some words after.\n",
  },
  {
    name: "heading and paragraph",
    source:
      "# A heading with *emphasis*\nA paragraph directly below it with enough words to be reflowed.\n",
  },
  {
    // #391: Live Preview styles a paragraph line that starts with `[`, a label, and `]:` as a
    // link reference definition, so the paragraph stays as written but for its emphasis.
    name: "definition line in a paragraph",
    source:
      'Some words with *emphasis* before the line, enough of them to be reflowed at a narrow width.\n[ref]: https://example.com/page "A title with several words"\nSome words after the line, enough of them to be reflowed at a narrow width too.\n',
  },
  {
    // #395: Reading view shows a line break at the end of the note as one more line of a code
    // block that nothing closes, so `style/final-newline` adds none; only the fence changes.
    name: "unclosed code block ending the note",
    source:
      "Some words before the code block, enough of them to be reflowed at a narrow width.\n\n~~~\nconst a = 1;",
  },
  {
    // #400: a line of spaces below a list item is a list line to Live Preview, and the text
    // below it is not part of the item; `style/trailing-space` empties the line.
    name: "blank list line of spaces",
    source:
      "- An item with enough words to be reflowed at a narrow width, and more\n  \nA paragraph below the line, with enough words to be reflowed at a narrow width.\n",
  },
  {
    // #401: with the cursor on a table's first line, Live Preview shows an empty row line next
    // to the table's widget, whose class names the leading pipe that `style/table` adds.
    name: "table at the start of the note",
    source:
      "Name | Value\n--- | ---\nA cell | Another cell\n\nA paragraph below the table, with enough words to be reflowed at a narrow width.\n",
  },
  {
    // #710: tables in lists, block quotes and callouts keep each row's container prefix.
    name: "table in a block quote",
    source:
      "> | Name | Value |\n> | :-- | --: |\n> | *First* | 1 |\n>| `a \\| b` | 漢字 |\n\nA paragraph below the quote, with enough words to be reflowed at a narrow width.\n",
  },
  {
    name: "table on a list item's marker line",
    source:
      "- | Name | Value |\n  |---|---|\n  | x | y |\n- An item with enough words to be reflowed at a narrow width, and more.\n",
  },
  {
    name: "table below a paragraph in a list item",
    source:
      "1. A step with enough words to be reflowed at a narrow width, and more of them.\n\n   Name | Value\n   --- | :-:\n   longer | z\n",
  },
  {
    name: "table in a callout",
    source: "> [!note] A title\n>\n> | a | b |\n> |---|---|\n> | ccc | d |\n",
  },
  {
    name: "table directly below a callout title",
    source: "> [!tip]\n> | a | b |\n> |---|---|\n> | ccc | d |\n",
  },
  {
    // #759: these tables start their own block, unlike a paragraph continuation.
    name: "table below a titled collapsible callout",
    source: "> [!NOTE]+ Title\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n",
  },
  {
    name: "table starting a nested list item below parent text",
    source: "- parent\n  - | a | b |\n    |---|---|\n    | 1 | 2 |\n",
  },
  {
    name: "table starting an ordered nested item below parent text",
    source: "1. parent\n   1. | a | b |\n      |---|---|\n      | 1 | 2 |\n",
  },
  {
    // Reading view shows the literal rows as indented code; padding must stay.
    name: "table with a Tab after its quote marker",
    source: ">\t| a | b |\n>\t|---|---|\n>\t| 1 | 2 |\n",
  },
  {
    name: "table continuing a callout body paragraph",
    source: "> [!NOTE] Title\n> body text\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n",
  },
  {
    // #883: extra spaces keep the marker as paragraph text, not a callout title.
    name: "table below a callout-like marker after two spaces",
    source: ">  [!NOTE] Title\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n",
  },
  {
    name: "table below a callout-like marker after a Tab",
    source: ">\t[!NOTE] Title\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n",
  },
  {
    name: "table below a nested callout-like marker after two spaces",
    source: ">>  [!NOTE] Title\n>> | a | b |\n>> |---|---|\n>> | 1 | 2 |\n",
  },
  {
    name: "table in a quoted list item",
    source: "> - An item\n>\n>   | a | b |\n>   |---|---|\n>   | ccc | d |\n",
  },
  {
    // #403: after an HTML tag that nothing closes, Live Preview shows the source as written,
    // a callout's type included, which the callout rule writes in lowercase.
    name: "callout after an open HTML tag",
    source:
      "Some words <b> before a callout, enough of them to be reflowed at a narrow width.\n\n> [!TIP] A title\n> A body line with enough words to be reflowed at a narrow width, and more.\n",
  },
  {
    // #406: blank space at the end of a heading's line in a list item is inside the heading's
    // styled run, and `style/trailing-space` removes it.
    name: "heading in an item with trailing space",
    source:
      "- ## A heading in an item ~~~ \n  A line below it in the item, with enough words to be reflowed at a narrow width.\n",
  },
  {
    // #410: the first line of a block quote in a list item carries the item's classes and the
    // lines after it only the quote's; wrapping makes more lines of it.
    name: "quote in a nested item",
    source:
      "+ An item\n  1) A nested item\n  > A quote inside the nested item with enough words to be reflowed at a narrow width\n",
  },
  {
    // #397/#434: Live Preview reads the underline as text below a reference-like line.
    // Keep the underline and its following paragraph boundary.
    name: "underlined heading with a definition-like line",
    source:
      "[ref]: a heading that starts like a link reference definition\n===\nSome words below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #434: indentation or quote markers do not restore heading syntax in Live Preview.
    name: "indented reference-like underlined heading",
    source:
      " [ref]: a b\n===\nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    name: "quoted reference-like underlined heading",
    source:
      "> [ref]: a b\n> ===\n> Some *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #434: Reading view reads all of a multiline reference-like heading as paragraph text.
    name: "multiline reference-like underlined heading",
    source:
      "[ref]: a b\nMore heading words\n===\nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #434: a reference-like later line also leaves the underline in paragraph text.
    name: "underlined heading with a later reference-like line",
    source:
      "Heading\n[ref]: a b\n===\nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    name: "quoted underlined heading with a later reference-like line",
    source:
      "> Heading\n> [ref]: a b\n> ===\n> Some *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #434: Reading view reads any multiline level-1 heading as paragraph text.
    name: "ordinary multiline level-1 heading",
    source:
      "Heading\nMore words\n===\nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #383/#434: trailing space or overindentation leaves the underline in Reading view's text.
    name: "underlined heading with trailing space on its underline",
    source:
      "Heading\n=== \nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    name: "underlined heading with an overindented underline",
    source:
      "Heading\n  ===\nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #383/#434: Live Preview reads the lone dash and the following lines as paragraph text.
    name: "underlined heading with a lone dash underline",
    source:
      "Heading\n-\nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #435: Live Preview keeps raw HTML state beyond an inline opener and original blank.
    name: "inline HTML continued into a later list",
    source: "Words <b> *literal words*\n\nMore *literal words*\n1. Still *literal words*\n",
  },
  {
    // #435: closing the tag restores ordinary Markdown below its source line.
    name: "closed inline HTML before ordinary blocks",
    source:
      "Words <b> *literal words*\n</b>\n# Later heading\nSome *words* below the heading, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #436: headings and lists inside ordinary quotes remain literal inline source in LP.
    name: "quoted heading directly above paragraph text",
    source:
      "> # Heading\n> Some *words* below it, enough of them to be reflowed at a narrow width.\n",
  },
  {
    name: "quoted paragraph directly above a literal list marker",
    source:
      "> Some paragraph words\n> - Some *words* below them, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #437: without a blank, Reading view keeps the quote in the last list item.
    name: "unindented quote directly below a list",
    source:
      "- An item\n> Some *quoted words* below it, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #438: Reading view takes the unindented text as the empty marker's content.
    name: "empty list marker directly above text",
    source: "-\nSome *words* below the marker, enough of them to be reflowed at a narrow width.\n",
  },
  {
    name: "empty list marker after a table-like paragraph",
    source:
      "Words\n--:\nMore words\n-\nSome *words* below the marker, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #439: the tab continues Reading view's raw HTML through the list and heading.
    name: "HTML tab continuation across a list and heading",
    source: "<div>\nLiteral HTML\n</div>\n\t\n1. *Literal list*\n# *Literal heading*\n",
  },
  {
    // #440: both actual marker families remain separate lists even without a blank.
    name: "adjacent ordered and unordered lists",
    source:
      "1. Some *words* in the ordered item, enough of them to be reflowed at a narrow width.\n- Some *words* in the unordered item, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #398: Reading view reads the tab line as more of the paragraph and the table below it as
    // text, so the table and the paragraph after it stay as written.
    name: "table and paragraph below a tab line",
    source:
      "Some words with *emphasis* above the tab line, enough of them to be reflowed at a narrow width.\n\t\n| Name | Value |\n| - | - |\n| a | b |\n\t\nSome *words* below the table, enough of them to be reflowed at a narrow width too.\n",
  },
  {
    // #399: Reading view keeps the HTML block inside the item and would continue the list with a
    // matching marker below it, so both lists keep their markers.
    name: "HTML block inside a list item",
    source:
      "* An item with enough words to be reflowed at a narrow width, and more words\n<div>\nSome words inside the block\n</div>\n\n- Another item with enough words to be reflowed at a narrow width\n",
  },
  {
    // #404: Live Preview reads an unclosed opening YAML fence as source through the note's end.
    name: "unclosed YAML front matter",
    source:
      "---\n# Heading\n\nSome *words* and a #tag with enough words after it to be reflowed at a narrow width.\n",
  },
  {
    // #407: Obsidian reads TOML as paragraph text, continued by the table below its closing fence.
    name: "table directly below TOML front matter",
    source: "+++\ntitle = 1\n+++\n| a | b |\n| --: | - |\n| c | d |\n",
  },
  {
    // #408: Live Preview restores quote/list styling only after the comment closer's line.
    name: "inline HTML comment across a quoted list",
    source:
      "Some words <!-- an open comment\n\n> - Words --> followed by enough more words to be reflowed at a narrow width.\n>   More words on the next line.\n\nIndependent *text* below the comment.\n",
  },
  {
    // #408: a setext heading's underline is comment-styled too, and must not be removed.
    name: "inline HTML comment opened in an underlined heading",
    source:
      "Heading <!-- an open comment\n================\n\n> Words --> followed by enough more words to be reflowed at a narrow width.\n> More words on the next line.\n",
  },
  {
    // #408: an ATX heading carries the same comment state out into the following blocks.
    name: "inline HTML comment opened in an ATX heading",
    source:
      "# Heading <!-- an open comment\n\n- Words --> followed by enough more words to be reflowed at a narrow width.\n  More words on the next line.\n",
  },
  {
    // #408: the table widget does not stop the editor's comment state at the table boundary.
    name: "inline HTML comment opened in a table cell",
    source:
      "| A | B |\n| - | - |\n| Words <!-- an open comment | value |\n\n> Words --> followed by enough more words to be reflowed at a narrow width.\n> More words on the next line.\n",
  },
  {
    // #411: at 30 columns, the line would break before `[a]:`, and Live Preview would style the
    // new line as a link reference definition; the word stays on the line before it.
    name: "label inside a paragraph",
    source:
      "Some words before the label [a]: tail words after it, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #1008: at 80 columns in the first list and quote and at 30 in the second, a line would start
    // with math before `>`, which Live Preview shows as a quote; the math stays on the line before.
    name: "math before a greater-than sign in containers",
    source:
      "- The estimate holds for every sample in the set because the bounded value is $x$ > 5 and stays within it.\n\nBetween the lists.\n\n1. The estimate holds for now $x$> 5 and stays within it.\n   - The bounded value here $x$ $z$ > 5 and stays.\n\n> The estimate holds for every sample in the set because the bounded value is $x$ > 5 and stays within it.\n\nBetween the quotes.\n\n> The estimate holds for now a $x$ >= 5 and stays within it.\n\n> [!note] Title\n> The estimate holds for now a $x$ > 5 and stays within it.\n",
  },
  {
    // #1008: at 80 columns, the first paragraph's line would start with math, below which Live
    // Preview shows the last paragraph as a quote.
    name: "math line introduced above a greater-than sign",
    source:
      "The estimate holds for every sample in the set because the bounded value there $y$ stays within the limit that was given above.\n\n- A list between them.\n\n$x$ > 5 holds for the rest.\n",
  },
  {
    // #1008: the same at 30 columns, above a paragraph that keeps its lines.
    name: "math line introduced above a hard break",
    source:
      "The estimate holds for now and $y$ stays within the limit.\n\nWords before a hard break  \n$x$ > 5 holds for the rest.\n",
  },
  {
    // #1008: joining the first paragraph's lines would show the last paragraph as text again.
    name: "only math line above a greater-than sign",
    source:
      "The bounded value\n$y$ stays within the limit that was given.\n\n$x$ > 5 holds for the rest, with enough *words* to be reflowed at a narrow width.\n",
  },
  {
    // #1008: the lines that Live Preview already shows as quotes, and the text around them.
    name: "existing lines of math before a greater-than sign",
    source:
      "- The bounded value\n  $x$ > 5 holds for the rest.\n- Some *words* in an item, enough for the text to wrap at thirty columns.\n\n> $x$ > 5 holds for the rest, with enough words to be reflowed at a narrow width.\n\n$y$ leads.\n\nThe bounded value\n$x$ > 5 holds for the rest.\n\n- A second paragraph\n\n  $x$ > 5 holds for the rest, with enough words to be reflowed at a narrow width.\n\n$x$ > 5 holds for the rest, with enough *words* to be reflowed at a narrow width.\n",
  },
  {
    // #1008: controls, whose lines start with math at 80 and at 30 columns.
    name: "math lines without a greater-than sign after them",
    source:
      "- The estimate holds for every sample in the set because the bounded value there $x$, > 5, stays within it.\n- The estimate holds for now a $x$ < 5 and stays within it.\n- The estimate holds for now a $x > 5$ and stays within it.\n\nThe estimate holds for every sample in the set because the bounded value there $y$ stays within the limit.\n\nThe estimate holds for now and $y$ stays within the limit.\n\nThe bounded value $x$ > 5 holds, and so does $x$ for the rest.\n",
  },
  {
    // #1008: controls, where no line above or a line that stays in place decides about the `>`.
    name: "math lines around a greater-than sign that shows the same",
    source:
      "Some words\n$z$ leads.\n\n$$\nz\n$$\n\nThe estimate holds for every sample in the set because the bounded value there $y$ stays within the limit.\n\nThe bounded value\n$y$ stays.\n\n$x$ > 5 holds for the rest, with enough *words* to be reflowed at a narrow width.\n",
  },
  {
    name: "unaffected line of math before a greater-than sign",
    source: "The bounded value\n$x$ > 5 holds for the rest, enough words to be reflowed.\n",
  },
  {
    // #409: at 30 columns, the line would break before `#glacier`, which Live Preview reads as
    // text directly after `>`; the tag stays on the line before it.
    name: "tag in a quote without a space after the marker",
    source:
      ">Some words with a long line x #glacier and more words after it, enough of them to be reflowed at a narrow width.\n",
  },
  {
    // #414: joining the continuation would turn text after a bare `>` into a tag in Live Preview.
    name: "tag-like text after a bare quote marker",
    source:
      ">Some words before the next line, enough of them to be reflowed at a narrow width.\n>#glacier and more words after it.\n",
  },
  {
    // #405: Reading view shows the space at the end of the footnote's text before the
    // backreference, so it stays while the text is reflowed.
    name: "footnote ending in a space",
    source:
      "Some words with a footnote[^1] and enough of them to be reflowed at a narrow width.\n\n[^1]: The footnote's text with enough words to be reflowed at a narrow width. \n",
  },
  {
    // #1063: Reading view ends the footnote at the link reference definition, so the space
    // above it shows before the backreference too.
    name: "footnote ending in a space above a link reference definition",
    source:
      "Some words with a footnote[^1] and [a link][ref], enough of them to be reflowed at a narrow width.\n\n[^1]: The footnote's text. \n[ref]: https://example.com/a\n",
  },
  {
    // #1063: the parser reads the indented block as the footnote's, below the paragraph that
    // holds the definition; Reading view ends the footnote above it all the same.
    name: "footnote ending above a link reference definition with an indented block below",
    source:
      "Some words with a footnote[^1] and [a link][ref], enough of them to be reflowed at a narrow width.\n\n[^1]: The footnote's text. \n[ref]: https://example.com/a\n\n    const example = 1;\n",
  },
  {
    // #421: an inline-code span at the end of a soft line keeps its trailing spaces when
    // wrapping moves the next word onto the line.
    name: "padded inline code at a soft line break",
    source:
      "Words before `code  `\nneighbor words after the code span, enough text to wrap at thirty columns.\n",
  },
  {
    // #421: control without trailing spaces inside the inline-code span at a soft line break.
    name: "unpadded inline code at a soft line break",
    source:
      "Words before `code`\nneighbor words after the code span, enough text to wrap at thirty columns.\n",
  },
  {
    // #421: a double-backtick inline-code span with a literal backtick and trailing spaces at
    // the end of a soft line keeps its padding when wrapping moves the next word onto the line.
    name: "padded double-backtick inline code at a soft line break",
    source:
      "Words `` code `   ``\nneighbor words after the code span, enough text to wrap at thirty columns.\n",
  },
  {
    // #421: control double-backtick inline-code span whose single surrounding spaces strip.
    name: "unpadded double-backtick inline code at a soft line break",
    source:
      "Words `` code ` ``\nneighbor words after the code span, enough text to wrap at thirty columns.\n",
  },
];
