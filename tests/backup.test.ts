import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, listBackups } from "../src/backup.js";

let root = "";
let data = "";
let out = "";
const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ecell-backup-"));
  data = join(root, "db.json");
  out = join(root, "backups");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("backup", () => {
  it("saves once a day and skips files that do not exist yet", () => {
    expect(backup([data], out, 14, day(1))).toBe("nothing-to-save");
    writeFileSync(data, '{"v":1}');
    expect(backup([data, join(root, "auth.json")], out, 14, day(1))).toBe("saved");
    writeFileSync(data, '{"v":2}');
    expect(backup([data], out, 14, day(1))).toBe("already-done");
    expect(readFileSync(join(out, "2026-01-01", "db.json"), "utf8")).toBe('{"v":1}');
  });

  it("keeps only the newest days", () => {
    writeFileSync(data, "{}");
    for (const n of [1, 2, 3, 4]) backup([data], out, 2, day(n));
    expect(listBackups(out)).toEqual(["2026-01-03", "2026-01-04"]);
  });

  it("keeps good backups when the data file is damaged", () => {
    writeFileSync(data, "{}");
    backup([data], out, 1, day(1));
    writeFileSync(data, '{"cut off');
    expect(() => backup([data], out, 1, day(2))).toThrow();
    expect(listBackups(out)).toEqual(["2026-01-01"]);
  });
});
