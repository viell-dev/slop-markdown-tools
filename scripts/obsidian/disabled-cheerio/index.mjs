// The one cheerio function that webdriverio 9.33.1 imports, only when a test calls getHTML().
// The harness reads pages with browser.execute() instead, so the parser stays uninstalled.
// Reason, verification and removal conditions: ../README.md.
export function load() {
  throw new Error(
    "Obsidian harness: WebdriverIO's getHTML() is disabled, because its cheerio dependency is " +
      "not installed; read the page with browser.execute().",
  );
}
