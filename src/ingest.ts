import { randomUUID } from "node:crypto";
import type { IngestOutcome, IngestSummary, RawLead, Lead } from "./types.js";
import type { LeadStore } from "./store.js";
import { validateLead, type ValidateOptions } from "./validate.js";
import { findDuplicate, mergeFillBlanks } from "./dedupe.js";

export interface IngestOptions extends ValidateOptions {
  now?: () => string;
}

/**
 * Processes one raw record: validate, dedupe, then insert, merge, or quarantine.
 * Invalid records are never dropped silently; they go to quarantine with a reason.
 */
export function ingestLead(store: LeadStore, raw: RawLead, options: IngestOptions = {}): IngestOutcome {
  const result = validateLead(raw, options);
  if (!result.ok) {
    store.quarantine(raw, result.reason);
    return { kind: "quarantined", reason: result.reason, raw };
  }

  const candidate = result.lead;
  const match = findDuplicate(candidate, store.listLeads());
  if (match) {
    const patch = mergeFillBlanks(match.existing, candidate);
    const merged = Object.keys(patch);
    if (merged.length > 0) store.updateLead(match.existing.id, patch);
    return { kind: "duplicate", existing: store.getLead(match.existing.id)!, matchedOn: match.matchedOn, merged };
  }

  const lead: Lead = {
    ...candidate,
    id: randomUUID(),
    status: "new",
    score: null,
    score_reasons: null,
    owner_id: null,
    first_touch_due_at: null,
    first_touched_at: null,
    next_follow_up_at: null,
    checklist: null,
    created_at: options.now?.() ?? new Date().toISOString(),
  };
  store.insertLead(lead);
  return { kind: "inserted", lead };
}

/** Processes a batch and returns counts, including why records were quarantined. */
export function ingestBatch(store: LeadStore, rows: RawLead[], options: IngestOptions = {}): IngestSummary {
  const summary: IngestSummary = { inserted: 0, duplicates: 0, quarantined: 0, quarantineReasons: {} };
  for (const row of rows) {
    const outcome = ingestLead(store, row, options);
    if (outcome.kind === "inserted") summary.inserted++;
    else if (outcome.kind === "duplicate") summary.duplicates++;
    else {
      summary.quarantined++;
      summary.quarantineReasons[outcome.reason] = (summary.quarantineReasons[outcome.reason] ?? 0) + 1;
    }
  }
  return summary;
}
