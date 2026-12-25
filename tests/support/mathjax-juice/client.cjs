"use strict";
/* global module */

// The one juice function that markdown-it-mathjax3 4 calls, for the tests' VitePress reference.
// The package appends MathJax's stylesheet to each rendered formula and has juice move its rules
// into style attributes. The tests compare documents rendered the same way, so this leaves the
// stylesheet out instead: VitePress cannot compile a page with a <style> element. It replaces
// juice's cheerio chain, whose domutils has no fixed version; internals/dependencies.md says when
// to remove it.
module.exports = function juice(html) {
  const stylesheet = html.lastIndexOf("<style");
  if (stylesheet < 0) throw new Error("markdown-it-mathjax3 no longer appends a stylesheet");
  return html.slice(0, stylesheet);
};
