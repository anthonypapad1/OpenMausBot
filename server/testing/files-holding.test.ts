import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { removeTempDir } from "./cleanup.ts";
import { filesHolding } from "./files-holding.ts";

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "omb-files-holding-")); });
afterEach(async () => { await removeTempDir(root); });

it("finds the text in any folder and leaves out what it is told to", () => {
  mkdirSync(join(root, "deep"));
  writeFileSync(join(root, "b.json"), "a secret");
  writeFileSync(join(root, "deep", "a.json"), "a secret");
  writeFileSync(join(root, "plain.json"), "nothing");
  expect(filesHolding(root, "secret")).toEqual(["b.json", join("deep", "a.json")]);
  expect(filesHolding(root, "secret", ({ name }) => name === "b.json")).toEqual([join("deep", "a.json")]);
});

it("still finds the text when its file is renamed during the search", () => {
  writeFileSync(join(root, "a.json"), "nothing");
  writeFileSync(join(root, "z.tmp"), "a secret");
  let renamed = false;
  const found = filesHolding(root, "secret", () => {
    if (!renamed) renameSync(join(root, "z.tmp"), join(root, "0.json"));
    renamed = true;
    return false;
  });
  expect(found).toEqual(["0.json"]);
});

it("says so when the folder itself is missing", () => {
  expect(() => filesHolding(join(root, "missing"), "secret")).toThrow("ENOENT");
});
