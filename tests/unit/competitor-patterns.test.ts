import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { loadCompetitorConfig } from "../../src/config/competitors.js";

/** Converts a markdownlint-cli2 configuration in a new folder for `destination`, given that folder. */
async function converted(cli2: object, destination: (folder: string) => string) {
  const folder = await mkdtemp(path.join(os.tmpdir(), "mdrefine-competitor-"));
  try {
    await writeFile(path.join(folder, ".markdownlint-cli2.jsonc"), JSON.stringify(cli2));
    const report = await loadCompetitorConfig({
      directories: [folder],
      destination: destination(folder),
    });
    return { report, file: path.join(folder, ".markdownlint-cli2.jsonc") };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** A destination on another drive. No file is read from it, so the drive need not exist. */
const otherDrive = (folder: string) => (/^z:/i.test(folder) ? "Y:\\workspace" : "Z:\\workspace");
/** A destination beside the folder, which neither holds the other. */
const sibling = (folder: string) => `${folder}-workspace`;

it.skipIf(process.platform !== "win32")(
  "leaves out the patterns of a configuration on another drive than the destination",
  async () => {
    const { report, file } = await converted({ ignores: ["drafts/**"] }, otherDrive);
    expect(report?.config.ignore).toBeUndefined();
    expect(report?.omitted).toContain(
      `${file}: pattern drafts/** not carried over: unrelated source directory.`,
    );
  },
);

it.each([
  ...(process.platform === "win32" ? [["on another drive", otherDrive] as const] : []),
  ["beside the destination", sibling] as const,
])(
  "leaves out the selection of a configuration %s instead of selecting nothing",
  async (_where, destination) => {
    const { report, file } = await converted({ globs: ["docs/**/*.md"] }, destination);
    expect(report?.config.ignore).toBeUndefined();
    expect(report?.omitted).toContain(
      `${file}: pattern docs/**/*.md not carried over: unrelated source directory.`,
    );
  },
);

it("selects nothing in a destination that a selection holds no part of", async () => {
  const { report } = await converted({ globs: ["docs/**/*.md"] }, (folder) =>
    path.join(folder, "other"),
  );
  expect(report?.config.ignore).toEqual(["**"]);
  expect(report?.omitted.filter((line) => line.includes("docs/**/*.md"))).toEqual([]);
});
