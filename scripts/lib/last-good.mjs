// Last-known-good copy of a private config, written by the loader that read
// the real file. The private file in catchem-data-private stays the single
// source. This copy exists so one bad night there (a missing or invalid
// file) cannot silently switch a lane off: the loader falls back to the
// last values the private file itself supplied, and says so loudly.
// The copy holds the validated shape only, and recall re-validates it, so
// a damaged copy is ignored rather than trusted.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export function lastGoodPath(root, name) {
  return join(root, "data", "derived", "last-good", `${name}.json`);
}

export async function rememberLastGood(root, name, value) {
  try {
    const path = lastGoodPath(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
  } catch { /* a fallback that can fail the run is worse than none */ }
}

export async function recallLastGood(root, name, valid) {
  try {
    return valid(JSON.parse(await readFile(lastGoodPath(root, name), "utf8"))) || null;
  } catch { return null; }
}
