import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Workflows look for the app's own words and file names. They only run in CI or
// on release day, so a rename that misses one is caught here first.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

it.each([
  ["Corso Speech.app", ".github/workflows/release.yml", "electron/build-speech-helper.mjs"],
  ["Another Corso home is already running on this volume. No data was changed.", ".github/workflows/docker.yml", "server/cloud-home-start.ts"],
  ["No Corso server is running here", ".github/workflows/npm-package.yml", "server/cli.ts"],
])("%s is what both the workflow and the app say", (text, workflow, source) => {
  expect(read(workflow)).toContain(text);
  expect(read(source)).toContain(text);
});
