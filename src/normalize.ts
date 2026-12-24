/** Free email providers say nothing about a company, so their domain is not a company identity. */
export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com",
  "proton.me", "protonmail.com", "aol.com", "live.com", "rediffmail.com",
]);

const EMAIL_RE = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$/;

export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const email = raw.trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

export function domainFromEmail(email: string): string {
  return email.slice(email.indexOf("@") + 1);
}

/** Turns 'https://www.Acme.com/about' or 'acme.com' into 'acme.com'. */
export function normalizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toLowerCase();
  if (!s) return null;
  if (!s.includes("://")) s = `https://${s}`;
  try {
    const host = new URL(s).hostname.replace(/^www\./, "");
    return /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** Collapses case, punctuation, and legal suffixes so 'ACME Pvt. Ltd.' matches 'Acme'. */
export function normalizeCompanyName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .toLowerCase()
    .replace(/[.,'"()&]/g, " ")
    .replace(/\b(pvt|private|ltd|limited|inc|llc|llp|corp|corporation|co|gmbh)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || null;
}

export function titleCase(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s) return null;
  return s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase());
}

export function normalizeStage(raw: string | null | undefined): import("./types.js").StartupStage | null {
  const s = raw?.trim().toLowerCase();
  if (!s) return null;
  if (s === "idea" || s === "ideation") return "idea";
  if (s === "prototype" || s === "poc") return "prototype";
  if (s === "mvp") return "mvp";
  if (s === "revenue" || s === "revenue generating" || s === "scaling") return "revenue";
  return null;
}

export function normalizeTeamSize(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(String(raw).trim());
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null;
}
