import type { Lead } from "./types.js";
import type { LeadStore } from "./store.js";

export interface CompanyFacts {
  sector?: string | null;
  city?: string | null;
}

/** Enrichment port. Real providers (APIs, paid data) implement this same interface. */
export interface EnrichmentProvider {
  name: string;
  lookup(domain: string): CompanyFacts | null;
}

/**
 * Parses a CSV lookup table with header: domain,sector,city
 * Simple split on commas: no quoted fields. Good enough for a controlled lookup table.
 */
export function csvLookupProvider(name: string, csv: string): EnrichmentProvider {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const cols = (header ?? "").split(",").map((c) => c.trim().toLowerCase());
  const idx = (c: string) => cols.indexOf(c);
  const table = new Map<string, CompanyFacts>();
  for (const line of lines) {
    const cells = line.split(",").map((c) => c.trim());
    const domain = cells[idx("domain")]?.toLowerCase();
    if (!domain) continue;
    table.set(domain, {
      sector: cells[idx("sector")] || null,
      city: cells[idx("city")] || null,
    });
  }
  return {
    name,
    lookup: (domain) => table.get(domain.toLowerCase()) ?? null,
  };
}

const FIELDS = ["sector", "city"] as const;

/**
 * Fills blank fields on a lead from the provider. Never overwrites a value already set.
 * Every decision is written to the enrichment log: applied, skipped (no match), or failed (provider error).
 */
export function enrichLead(store: LeadStore, lead: Lead, provider: EnrichmentProvider): void {
  if (!lead.org_domain) return;

  let facts: CompanyFacts | null;
  try {
    facts = provider.lookup(lead.org_domain);
  } catch (err) {
    store.logEnrichment({
      lead_id: lead.id,
      provider: provider.name,
      field: "organisation",
      old_value: null,
      new_value: null,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    });
    return;
  }

  if (!facts) {
    store.logEnrichment({
      lead_id: lead.id,
      provider: provider.name,
      field: "organisation",
      old_value: null,
      new_value: null,
      status: "skipped",
      error: "no_match",
    });
    return;
  }

  const patch: Partial<Lead> = {};
  for (const f of FIELDS) {
    const current = lead[f];
    const incoming = facts[f];
    if (current !== null && current !== undefined) continue;
    if (!incoming) continue;
    (patch as Record<string, unknown>)[f] = incoming;
    store.logEnrichment({
      lead_id: lead.id,
      provider: provider.name,
      field: f,
      old_value: null,
      new_value: String(incoming),
      status: "applied",
      error: null,
    });
  }
  if (Object.keys(patch).length > 0) {
    store.updateLead(lead.id, patch);
  }
}
