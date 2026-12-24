import type { RawLead } from "./types.js";

/** Parses CSV with quoted fields, escaped quotes, and newlines inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

const COLUMNS: (keyof RawLead)[] = [
  "kind", "email", "first_name", "last_name", "title", "org_name", "website",
  "sector", "city", "stage", "team_size", "pitch", "source",
];

/** Maps a CSV with a header row to raw leads. Unknown columns are ignored; an email column is required. */
export function csvToRawLeads(text: string): RawLead[] {
  const [header, ...rows] = parseCsv(text);
  const cols = (header ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  if (!cols.includes("email")) throw new Error("CSV needs a header row with an 'email' column");
  return rows.map((r) => {
    const raw: Record<string, string> = {};
    for (const c of COLUMNS) {
      const i = cols.indexOf(c);
      if (i >= 0 && r[i]?.trim()) raw[c] = r[i]!.trim();
    }
    return raw as RawLead;
  });
}
