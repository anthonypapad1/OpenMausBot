// The standing instructions and memory notes other AI tools keep on this computer. Only the paths named in noteFiles are
// read, only as small Markdown files, and only inside the tool's own folder: a link that leads out of it is not followed.
import { basename, join, relative, isAbsolute } from "node:path";

import type { NotesSource } from "../shared/setup-import.ts";
import { cleanNoteLines, newNotes, addNotes, type NoteSection } from "./imported-notes.ts";
import { locateInHome, secretName, setupPaths, utf8, within, type SetupMachine } from "./setup-import.ts";

export const NOTE_LIMITS = { fileBytes: 64 * 1024, sourceBytes: 512 * 1024, files: 150, projects: 200, filesPerFolder: 60 } as const;

export const NOTE_SOURCES: Readonly<Record<NotesSource, { name: string; topic: string }>> = {
  claudeCode: { name: "Claude Code", topic: "from-claude-code.md" },
  codex: { name: "Codex", topic: "from-codex.md" },
  gemini: { name: "Gemini CLI", topic: "from-gemini-cli.md" },
};
const SOURCES = Object.keys(NOTE_SOURCES) as NotesSource[];

interface NoteFile { path: string; title: string; kind: "standing" | "memory" }

const isMarkdown = (name: string) => /\.md$/i.test(name) && !name.startsWith(".") && !secretName(name);

/** Markdown files in a folder that is a real folder, newest first; a linked folder is not listed. */
function markdownIn(machine: SetupMachine, folder: string): string[] {
  if (!machine.fs.lstat(folder)?.isDirectory()) return [];
  return (machine.fs.readdir(folder) ?? []).filter(isMarkdown).map((name) => ({ name, at: machine.fs.lstat(join(folder, name))?.mtimeMs ?? 0 }))
    .sort((a, b) => b.at - a.at || a.name.localeCompare(b.name)).slice(0, NOTE_LIMITS.filesPerFolder).map(({ name }) => join(folder, name));
}

const named = (path: string) => basename(path).replace(/\.md$/i, "").replace(/[-_]+/g, " ").trim();

function noteFiles(machine: SetupMachine, source: NotesSource): { root: string; files: NoteFile[] } {
  const standing = (path: string, title: string): NoteFile => ({ path, title, kind: "standing" });
  const memory = (path: string): NoteFile => ({ path, title: named(path), kind: "memory" });
  if (source === "claudeCode") {
    const root = join(machine.home, ".claude"), projects = join(root, "projects");
    const folders = machine.fs.lstat(projects)?.isDirectory() ? (machine.fs.readdir(projects) ?? []).filter((name) => !name.startsWith("."))
      .map((name) => join(projects, name)).filter((path) => machine.fs.lstat(path)?.isDirectory())
      .map((path) => ({ path, at: machine.fs.lstat(join(path, "memory"))?.mtimeMs ?? 0 })).filter(({ at }) => at > 0)
      .sort((a, b) => b.at - a.at).slice(0, NOTE_LIMITS.projects) : [];
    return { root, files: [
      standing(join(root, "CLAUDE.md"), "Standing instructions"),
      ...markdownIn(machine, join(root, "rules")).map((path) => standing(path, named(path))),
      ...folders.flatMap(({ path }) => {
        const files = markdownIn(machine, join(path, "memory"));
        // MEMORY.md is the index of the others: alone it is the notes, beside them it only repeats them.
        const own = files.filter((file) => basename(file).toLowerCase() !== "memory.md");
        return (own.length ? own : files).map(memory);
      }),
    ] };
  }
  if (source === "codex") {
    const root = setupPaths(machine).codexHome, override = join(root, "AGENTS.override.md");
    return { root, files: [
      // Codex reads the override instead of AGENTS.md when it is there.
      standing(machine.fs.lstat(override) ? override : join(root, "AGENTS.md"), "Standing instructions"),
      memory(join(root, "memories", "MEMORY.md")), memory(join(root, "memories", "memory_summary.md")),
    ] };
  }
  const root = join(machine.home, ".gemini");
  return { root, files: [standing(join(root, "GEMINI.md"), "Standing instructions")] };
}

/** One note file, when it is a small regular Markdown file whose real place is in the tool's real folder. */
function readNote(machine: SetupMachine, root: string, path: string): string | null {
  const home = locateInHome(machine, root), file = locateInHome(machine, path);
  if (!home?.info.isDirectory() || !file?.info.isFile() || !within(home.path, file.path) || !isMarkdown(basename(file.path))) return null;
  const inside = relative(home.path, file.path);
  if (!inside || isAbsolute(inside)) return null;
  const bytes = machine.fs.read(file.path, NOTE_LIMITS.fileBytes, false, true);
  return bytes ? utf8(bytes) : null;
}

const GEMINI_MEMORIES = /^#{1,3}\s*Gemini Added Memories\s*$/im;

interface FoundNotes { source: NotesSource; standing: NoteSection[]; memories: NoteSection[]; secrets: number; access: number }

function findNotes(machine: SetupMachine, source: NotesSource): FoundNotes {
  const found: FoundNotes = { source, standing: [], memories: [], secrets: 0, access: 0 };
  const { root, files } = noteFiles(machine, source);
  let budget: number = NOTE_LIMITS.sourceBytes;
  const keep = (kind: NoteFile["kind"], title: string, text: string) => {
    const clean = cleanNoteLines(text);
    found.secrets += clean.secrets;
    found.access += clean.access;
    if (clean.lines.length) found[kind === "standing" ? "standing" : "memories"].push({ title, lines: clean.lines });
  };
  for (const file of files.slice(0, NOTE_LIMITS.files)) {
    const text = readNote(machine, root, file.path);
    if (text === null || Buffer.byteLength(text) > budget) continue;
    budget -= Buffer.byteLength(text);
    const split = source === "gemini" ? GEMINI_MEMORIES.exec(text) : null;
    if (!split) { keep(file.kind, file.title, text); continue; }
    keep("standing", file.title, text.slice(0, split.index));
    keep("memory", "Memories", text.slice(split.index + split[0].length));
  }
  return found;
}

/** Per AI, whether its standing instructions and how many of its memory notes hold something not here yet. Counts only. */
export function detectNotes(machine: SetupMachine, botId: string): Array<{ source: NotesSource; standing: number; memories: number }> {
  return SOURCES.flatMap((source) => {
    const found = findNotes(machine, source);
    const { topic } = NOTE_SOURCES[source];
    const standing = newNotes(botId, topic, found.standing).sections.length, memories = newNotes(botId, topic, found.memories).sections.length;
    return standing || memories ? [{ source, standing, memories }] : [];
  });
}

export interface NotesImported { added: number; present: number; leftOut: number; secrets: number; access: number; failed: NotesSource[] }

export function importNotes(machine: SetupMachine, botId: string, wanted: (source: NotesSource) => boolean): NotesImported {
  const total: NotesImported = { added: 0, present: 0, leftOut: 0, secrets: 0, access: 0, failed: [] };
  for (const source of SOURCES.filter(wanted)) {
    try {
      const found = findNotes(machine, source), { name, topic } = NOTE_SOURCES[source];
      const result = addNotes(botId, topic, name, [...found.standing, ...found.memories]);
      total.added += result.added;
      total.present += result.present;
      total.leftOut += result.leftOut;
      if (result.added) { total.secrets += found.secrets; total.access += found.access; }
    } catch {
      total.failed.push(source);
    }
  }
  return total;
}
