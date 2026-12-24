import { chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const DATED = /^\d{4}-\d{2}-\d{2}$/;

/** Dated backup folders, oldest first. Anything else in the directory is left alone. */
export function listBackups(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).filter((n) => DATED.test(n)).sort() : [];
}

/**
 * Copies the data files into <dir>/<YYYY-MM-DD>, once per day (UTC), then keeps the newest `keep` days.
 * A file that is not valid JSON throws before anything is written or removed, so a damaged data file
 * never pushes good backups out.
 */
export function backup(files: string[], dir: string, keep: number, now = new Date()): "saved" | "already-done" | "nothing-to-save" {
  const day = now.toISOString().slice(0, 10);
  const target = join(dir, day);
  if (existsSync(target)) return "already-done";

  const contents = files.filter((f) => existsSync(f)).map((f) => ({ name: basename(f), text: readFileSync(f, "utf8") }));
  if (contents.length === 0) return "nothing-to-save";
  for (const c of contents) JSON.parse(c.text);

  mkdirSync(dir, { recursive: true });
  // Hand the copies to whoever owns the backup folder, so they can be downloaded without root.
  const { uid, gid } = statSync(dir);
  const own = (path: string) => {
    if (process.getuid?.() === 0) chownSync(path, uid, gid);
  };

  // Built under another name and renamed, so a half-written backup is never mistaken for a whole one.
  const partial = `${target}.partial`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { mode: 0o700 });
  for (const c of contents) {
    const path = join(partial, c.name);
    writeFileSync(path, c.text, { mode: 0o600 });
    chmodSync(path, 0o600);
    own(path);
  }
  own(partial);
  renameSync(partial, target);

  for (const old of listBackups(dir).slice(0, -keep)) rmSync(join(dir, old), { recursive: true, force: true });
  return "saved";
}
