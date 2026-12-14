import path from "node:path";
import { describe, expect, it } from "vitest";
import { pathWithin } from "../../src/workspace/paths.js";

describe("pathWithin", () => {
  const root = path.resolve("workspace");

  it("uses forward slashes and accepts names starting with two dots", () => {
    expect(pathWithin(root, path.join(root, "..x", "file.md"))).toBe("..x/file.md");
  });

  it("rejects the parent and a sibling of the root", () => {
    expect(pathWithin(root, path.join(root, ".."))).toBeUndefined();
    expect(pathWithin(root, path.join(root, "..", "workspace-other"))).toBeUndefined();
  });

  it.skipIf(process.platform !== "win32")("rejects an absolute path on another drive", () => {
    expect(pathWithin("C:/workspace", "D:/workspace/file.md")).toBeUndefined();
  });

  it("represents the root itself with an empty path", () => {
    expect(pathWithin(root, root)).toBe("");
  });
});
