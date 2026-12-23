// Writes server/drivers/npm-builds.ts: the Claude and ChatGPT (Codex) builds Corso downloads itself on a Mac without npm.
// Run it before every release, so a new person gets the current ones: node scripts/pin-ai-builds.mjs
// Each is the vendor's own platform package on npm: it is downloaded, checked against the SHA-512 npm publishes for it,
// and its program must carry the vendor's Developer ID. The versions pinned before stay in previousPrograms, so a copy
// installed by an earlier Corso keeps working until it updates. macOS only: it needs codesign.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { ENGINE_VERSIONS, LATEST } from "../server/engine-versions.ts";

const OUT = join(fileURLToPath(new URL("..", import.meta.url)), "server", "drivers", "npm-builds.ts");
const TRIPLE = { arm64: "aarch64-apple-darwin", x64: "x86_64-apple-darwin" };
const AIS = [
  { constant: "CLAUDE_STANDALONE", name: "Claude", engine: "claude", driverKind: "claudeAgent", pkg: "@anthropic-ai/claude-code", team: "Q6L2SF6YDW",
    platform: (version, arch) => ["@anthropic-ai/claude-code-darwin-" + arch, version], executable: () => "package/claude",
    extra: { runEnv: { DISABLE_AUTOUPDATER: "1" } } },
  { constant: "CODEX_STANDALONE", name: "ChatGPT", engine: "codex", driverKind: "codex", pkg: "@openai/codex", team: "2DC432GLL2",
    platform: (version, arch) => ["@openai/codex", `${version}-darwin-${arch}`], executable: (arch) => `package/vendor/${TRIPLE[arch]}/bin/codex`,
    extra: { launcher: true } },
];

const registry = async (pkg, version) => {
  const answer = await fetch(`https://registry.npmjs.org/${pkg.replace("/", "%2f")}/${version}`);
  if (!answer.ok) throw new Error(`npm answered ${answer.status} for ${pkg}@${version}`);
  return answer.json();
};
const hash = (algorithm, data, encoding = "hex") => createHash(algorithm).update(data).digest(encoding);

async function pin(ai, arch, version, work) {
  const { dist } = await registry(...ai.platform(version, arch));
  const archive = Buffer.from(await (await fetch(dist.tarball)).arrayBuffer());
  if (dist.integrity !== `sha512-${hash("sha512", archive, "base64")}`) throw new Error(`${ai.name} ${arch}: not the file npm published`);
  const folder = mkdtempSync(join(work, `${ai.engine}-${arch}-`));
  writeFileSync(join(folder, "build.tgz"), archive);
  const executable = ai.executable(arch);
  execFileSync("tar", ["-xzf", join(folder, "build.tgz"), "-C", folder, executable]);
  const program = join(folder, executable);
  execFileSync("codesign", ["--verify", "--strict", `-R=anchor apple generic and certificate leaf[subject.OU] = "${ai.team}"`, program]);
  return { url: dist.tarball, archive: "tar.gz", executable, approxBytes: archive.length, sha256: hash("sha256", archive), executableSha256: hash("sha256", readFileSync(program)) };
}

const before = existsSync(OUT) ? await import(OUT) : {};
const work = mkdtempSync(join(tmpdir(), "pin-ai-"));
try {
  const releases = await Promise.all(AIS.map(async (ai) => {
    // The version Corso keeps its npm copy at (server/engine-versions.ts), so both kinds of install run the same one.
    const { target } = ENGINE_VERSIONS[ai.driverKind];
    const { version } = await registry(ai.pkg, target === LATEST ? "latest" : target);
    const [arm64, x64] = await Promise.all(["arm64", "x64"].map((arch) => pin(ai, arch, version, work)));
    const assets = { "darwin-arm64": arm64, "darwin-x64": x64 };
    const old = before[ai.constant];
    const previousPrograms = Object.fromEntries(Object.keys(assets).map((key) => {
      const known = [...(old?.previousPrograms?.[key] ?? []), ...(old?.assets?.[key] ? [old.assets[key].executableSha256] : [])];
      return [key, [...new Set(known)].filter((sha) => sha !== assets[key].executableSha256)];
    }));
    console.log(`${ai.name} ${version}`);
    return `export const ${ai.constant}: StandaloneRelease = ${JSON.stringify({ name: ai.name, engine: ai.engine, version, hosts: ["registry.npmjs.org"], macTeamId: ai.team, withoutNpm: true, ...ai.extra, previousPrograms, assets }, null, 2)};\n`;
  }));
  writeFileSync(OUT, `// Written by scripts/pin-ai-builds.mjs before each release; don't edit by hand.\nimport type { StandaloneRelease } from "../contracts.ts";\n\n${releases.join("\n")}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
