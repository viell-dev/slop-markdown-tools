import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { loadCompetitorConfig } from "../../src/config/competitors.js";

it.skipIf(process.platform !== "win32")(
  "leaves out the patterns of a configuration on another drive than the destination",
  async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), "mdrefine-drives-"));
    try {
      await writeFile(
        path.join(folder, ".markdownlint-cli2.jsonc"),
        JSON.stringify({ ignores: ["drafts/**"] }),
      );
      // No file is read from the destination, so its drive need not exist.
      const destination = /^z:/i.test(folder) ? "Y:\\workspace" : "Z:\\workspace";
      const report = await loadCompetitorConfig([folder], false, destination);
      expect(report?.config.ignore).toBeUndefined();
      expect(report?.omitted).toContain(
        `${path.join(folder, ".markdownlint-cli2.jsonc")}: pattern drafts/** not carried over: unrelated source directory.`,
      );
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
);
