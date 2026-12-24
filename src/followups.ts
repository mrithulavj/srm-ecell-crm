import { randomUUID } from "node:crypto";
import { CLOSED_STATUSES, PIPELINES, type Activity, type ActivityType, type Lead, type LeadStatus, type Member } from "./types.js";
import type { LeadStore } from "./store.js";
import { runRules, type Rule, type AutomationContext } from "./automation.js";
import { ONBOARDING_ITEMS } from "./config.js";

/** Open leads per owner, used to balance assignment. */
export function openCounts(leads: Lead[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const l of leads) {
    if (l.owner_id && !CLOSED_STATUSES.has(l.status)) counts.set(l.owner_id, (counts.get(l.owner_id) ?? 0) + 1);
  }
  return counts;
}

/** When this lead needs attention next, or null if nothing is scheduled. */
export function dueAt(lead: Lead): string | null {
  if (CLOSED_STATUSES.has(lead.status)) return null;
  if (!lead.first_touched_at) return lead.first_touch_due_at;
  return lead.next_follow_up_at;
}

export type Escalation = "none" | "vice_president" | "president";

/** Overdue leads escalate to the Vice President, and after a longer delay to the President. */
export function escalationFor(lead: Lead, nowIso: string, presidentAfterHours: number): Escalation {
  const due = dueAt(lead);
  if (!due) return "none";
  const lateMs = new Date(nowIso).getTime() - new Date(due).getTime();
  if (lateMs <= 0) return "none";
  return lateMs > presidentAfterHours * 3600_000 ? "president" : "vice_president";
}

export interface FollowUpInput {
  type: ActivityType;
  note: string;
  next_follow_up_at?: string | null;
}

/**
 * Records contact with a lead. Anything except an internal note counts as the first touch, moves a new
 * lead to "contacted", and replaces the next follow-up date (blank means none is scheduled).
 */
export function logFollowUp(store: LeadStore, leadId: string, member: Member, input: FollowUpInput, nowIso: string): Activity {
  const lead = store.getLead(leadId);
  if (!lead) throw new Error(`lead not found: ${leadId}`);
  const activity: Activity = {
    id: randomUUID(),
    lead_id: leadId,
    member_id: member.id,
    type: input.type,
    note: input.note.trim(),
    at: nowIso,
  };
  store.logActivity(activity);
  if (input.type !== "note") {
    store.updateLead(leadId, {
      first_touched_at: lead.first_touched_at ?? nowIso,
      next_follow_up_at: input.next_follow_up_at ?? null,
      status: lead.status === "new" ? "contacted" : lead.status,
    });
  } else if (input.next_follow_up_at) {
    store.updateLead(leadId, { next_follow_up_at: input.next_follow_up_at });
  }
  return activity;
}

/** Moves a lead along its pipeline. Onboarding a startup creates its checklist and fires automation. */
export async function changeStatus(
  store: LeadStore,
  leadId: string,
  status: LeadStatus,
  rules: Rule[],
  ctx: Omit<AutomationContext, "store">,
): Promise<void> {
  const lead = store.getLead(leadId);
  if (!lead) throw new Error(`lead not found: ${leadId}`);
  if (!PIPELINES[lead.kind].includes(status)) throw new Error(`${status} is not a stage for a ${lead.kind}`);
  if (lead.status === status) return;

  const checklist =
    lead.kind === "startup" && status === "onboarded" && !lead.checklist
      ? Object.fromEntries(Object.keys(ONBOARDING_ITEMS).map((k) => [k, false]))
      : lead.checklist;
  const firstTime = checklist !== lead.checklist;
  store.updateLead(leadId, { status, checklist });
  // Re-entering "onboarded" must not create the same task again.
  if (status !== "onboarded" || firstTime) await runRules(rules, "stage_changed", leadId, { store, ...ctx });
}
