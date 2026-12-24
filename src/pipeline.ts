import type { LeadStore } from "./store.js";
import type { EnrichmentProvider } from "./enrichment.js";
import { enrichLead } from "./enrichment.js";
import { scoreLead, DEFAULT_SCORING, type ScoringConfig } from "./scoring.js";
import { routeLead, firstTouchDueAt } from "./routing.js";
import { runRules, type Rule, type AutomationContext } from "./automation.js";
import { openCounts } from "./followups.js";
import type { ECellConfig } from "./config.js";

export interface PipelineContext {
  store: LeadStore;
  config: ECellConfig;
  enrichment: EnrichmentProvider;
  rules: Rule[];
  scoring?: ScoringConfig;
  sendWebhook?: AutomationContext["sendWebhook"];
  now?: () => string;
}

/**
 * Processes one lead: enrich, score, assign, set the first-touch deadline, then run automation.
 * Idempotent: a lead that already has a score is skipped, so re-running the pipeline is safe.
 */
export async function processLead(ctx: PipelineContext, leadId: string): Promise<boolean> {
  const before = ctx.store.getLead(leadId);
  if (!before || before.score !== null) return false;

  enrichLead(ctx.store, before, ctx.enrichment);
  const lead = ctx.store.getLead(leadId)!;

  const { score, reasons } = scoreLead(lead, ctx.scoring ?? DEFAULT_SCORING);
  const owner_id = routeLead(lead.kind, ctx.config.members, openCounts(ctx.store.listLeads()));
  const first_touch_due_at = firstTouchDueAt(score, lead.created_at, ctx.config.sla);

  ctx.store.updateLead(leadId, { score, score_reasons: reasons, owner_id, first_touch_due_at });

  await runRules(ctx.rules, "lead_scored", leadId, {
    store: ctx.store,
    sendWebhook: ctx.sendWebhook,
    now: ctx.now,
  });
  return true;
}

/** Runs the pipeline over every lead that has not been scored yet and returns how many it processed. */
export async function runPipeline(ctx: PipelineContext): Promise<number> {
  let processed = 0;
  for (const lead of ctx.store.listLeads().filter((l) => l.score === null)) {
    if (await processLead(ctx, lead.id)) processed++;
  }
  return processed;
}
