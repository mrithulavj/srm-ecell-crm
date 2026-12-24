import type { CleanLead, Lead } from "./types.js";
import { normalizeCompanyName } from "./normalize.js";

export type DuplicateMatch = { matchedOn: "email" | "org_and_name"; existing: Lead };

/**
 * Finds an existing lead for the candidate, within the same kind (one person can be a founder and a mentor).
 *  1. Same normalized email is always a duplicate.
 *  2. Same organisation (domain or name) AND same person name is a duplicate.
 *     The organisation alone is not enough: one startup has several founders.
 */
export function findDuplicate(candidate: CleanLead, existing: Lead[]): DuplicateMatch | null {
  const sameKind = existing.filter((l) => l.kind === candidate.kind);
  const byEmail = sameKind.find((l) => l.email === candidate.email);
  if (byEmail) return { matchedOn: "email", existing: byEmail };

  if (!candidate.first_name || !candidate.last_name) return null;
  const name = `${candidate.first_name}|${candidate.last_name}`.toLowerCase();
  const org = normalizeCompanyName(candidate.org_name);
  const byName = sameKind.find(
    (l) =>
      `${l.first_name}|${l.last_name}`.toLowerCase() === name &&
      ((candidate.org_domain !== null && l.org_domain === candidate.org_domain) ||
        (org !== null && normalizeCompanyName(l.org_name) === org)),
  );
  return byName ? { matchedOn: "org_and_name", existing: byName } : null;
}

const MERGE_FIELDS = [
  "first_name",
  "last_name",
  "title",
  "org_name",
  "org_domain",
  "sector",
  "city",
  "stage",
  "team_size",
  "pitch",
] as const;

/** Returns the blank fields the new record can fill. Never overwrites a value (first write wins). */
export function mergeFillBlanks(existing: Lead, incoming: CleanLead): Partial<Lead> {
  const patch: Record<string, unknown> = {};
  for (const f of MERGE_FIELDS) {
    if (existing[f] === null && incoming[f] !== null) patch[f] = incoming[f];
  }
  return patch as Partial<Lead>;
}
