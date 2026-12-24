import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { backup, listBackups } from "../src/backup.js";

/*
 * npm run backup              make today's backup now, if there is none yet
 * npm run backup -- --watch   keep running and make one every day
 * npm run backup -- --check   exit with an error if the newest backup is too old
 */
const files = [process.env.ECELL_DATA ?? "data/db.json", process.env.ECELL_AUTH ?? "data/auth.json"];
const dir = process.env.ECELL_BACKUP_DIR ?? "backups";
const keep = Number(process.env.ECELL_BACKUP_KEEP ?? 14);
if (!Number.isInteger(keep) || keep < 1) throw new Error("ECELL_BACKUP_KEEP must be a whole number, 1 or more");

function run(): void {
  try {
    const result = backup(files, dir, keep);
    if (result === "saved") console.log(`Backup saved: ${listBackups(dir).at(-1)}`);
  } catch (err) {
    console.error("BACKUP FAILED:", (err as Error).message);
    if (!process.argv.includes("--watch")) process.exitCode = 1;
  }
}

if (process.argv.includes("--check")) {
  const newest = listBackups(dir).at(-1);
  const fresh = newest !== undefined && Date.now() - statSync(join(dir, newest)).mtimeMs < 26 * 3600_000;
  process.exit(fresh || !files.some((f) => existsSync(f)) ? 0 : 1);
} else {
  run();
  // Checked hourly rather than every 24 hours, so restarts do not shift or skip a day.
  if (process.argv.includes("--watch")) {
    setInterval(run, 3600_000);
    process.on("SIGTERM", () => process.exit(0));
  }
}
