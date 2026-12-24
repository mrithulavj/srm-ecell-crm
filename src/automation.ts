import { randomUUID } from "node:crypto";
import type { Lead, LeadKind, LeadSource, LeadStatus, Task } from "./types.js";
import type { LeadStore } from "./store.js";

export interface RuleCondition {
  score_gte?: number;
  source_in?: LeadSource[];
  kind_in?: LeadKind[];
  status_eq?: LeadStatus;
}

export interface Rule {
  id: string;
  name: string;
  trigger: "lead_scored" | "stage_changed";
  condition: RuleCondition;
  action: "assign_owner" | "create_task" | "move_stage" | "webhook";
  action_args: Record<string, unknown>;
  enabled: boolean;
}

export interface AutomationContext {
  store: LeadStore;
  sendWebhook?: (url: string, body: unknown) => Promise<void>;
  maxAttempts?: number;
  now?: () => string;
}

export function conditionMatches(cond: RuleCondition, lead: Lead): boolean {
  if (cond.score_gte !== undefined && (lead.score === null || lead.score < cond.score_gte)) return false;
  if (cond.source_in && !cond.source_in.includes(lead.source)) return false;
  if (cond.kind_in && !cond.kind_in.includes(lead.kind)) return false;
  if (cond.status_eq !== undefined && lead.status !== cond.status_eq) return false;
  return true;
}

async function runAction(rule: Rule, lead: Lead, ctx: AutomationContext): Promise<void> {
  const args = rule.action_args;
  switch (rule.action) {
    case "assign_owner": {
      const ownerId = String(args.owner_id ?? "");
      if (!ownerId) throw new Error("assign_owner requires owner_id");
      ctx.store.updateLead(lead.id, { owner_id: ownerId });
      return;
    }
    case "move_stage": {
      const status = String(args.status ?? "") as LeadStatus;
      if (!status) throw new Error("move_stage requires status");
      ctx.store.updateLead(lead.id, { status });
      return;
    }
    case "create_task": {
      const dueHours = Number(args.due_hours ?? 24);
      const now = ctx.now?.() ?? new Date().toISOString();
      const task: Task = {
        id: randomUUID(),
        lead_id: lead.id,
        owner_id: lead.owner_id,
        title: String(args.title ?? "Follow up"),
        due_at: new Date(new Date(now).getTime() + dueHours * 3600_000).toISOString(),
        done: false,
      };
      ctx.store.addTask(task);
      return;
    }
    case "webhook": {
      const url = String(args.url ?? "");
      if (!url) throw new Error("webhook requires url");
      if (!ctx.sendWebhook) throw new Error("no webhook sender configured");
      await ctx.sendWebhook(url, { lead_id: lead.id, score: lead.score, rule: rule.name });
      return;
    }
  }
}

/**
 * Runs every enabled rule for a trigger against one lead.
 * - Condition false: logged as skipped.
 * - Action throws: retried up to maxAttempts (default 3); if it still fails, logged as failed with the error.
 * - Success: logged as succeeded with the attempt count.
 * Every outcome is recorded, so there is no silent failure.
 */
export async function runRules(
  rules: Rule[],
  trigger: Rule["trigger"],
  leadId: string,
  ctx: AutomationContext,
): Promise<void> {
  const maxAttempts = ctx.maxAttempts ?? 3;
  for (const rule of rules) {
    if (!rule.enabled || rule.trigger !== trigger) continue;
    const lead = ctx.store.getLead(leadId);
    if (!lead) continue;

    if (!conditionMatches(rule.condition, lead)) {
      ctx.store.logRun({ rule_id: rule.id, lead_id: leadId, status: "skipped", error: null, attempts: 0 });
      continue;
    }

    let attempts = 0;
    let lastError: string | null = null;
    let succeeded = false;
    while (attempts < maxAttempts && !succeeded) {
      attempts++;
      try {
        await runAction(rule, ctx.store.getLead(leadId) ?? lead, ctx);
        succeeded = true;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
    ctx.store.logRun({
      rule_id: rule.id,
      lead_id: leadId,
      status: succeeded ? "succeeded" : "failed",
      error: succeeded ? null : lastError,
      attempts,
    });
  }
}
