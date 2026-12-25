import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

/** Every file under `root` that holds `needle`, as a sorted path from `root`; links are not followed.
 * A running server replaces its files by writing a temporary one and renaming it, so a listed name can be gone
 * when it is read. The search then starts over: skipping the name could miss the file it was renamed to. */
export function filesHolding(root: string, needle: string, skip: (file: { path: string; name: string; size: number }) => boolean = () => false): string[] {
  const search = (folder: string): string[] => readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    const info = lstatSync(path);
    if (info.isDirectory()) return search(path);
    return info.isFile() && !skip({ path, name, size: info.size }) && readFileSync(path).includes(needle) ? [relative(root, path)] : [];
  });
  for (let attempt = 1; ; attempt++) {
    try {
      return search(root).sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || attempt === 20) throw error;
    }
  }
}
