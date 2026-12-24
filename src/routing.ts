import type { LeadKind, Member, Vertical } from "./types.js";

export const VERTICAL_FOR_KIND: Record<LeadKind, Vertical> = {
  startup: "startups",
  sponsor: "sponsorship",
  mentor: "mentorship",
};

/**
 * Assigns a lead to the vertical that handles its kind, spreading load across that vertical's active
 * head and members: the one with the fewest open leads wins, ties go to config order.
 * With nobody eligible, the General Secretary gets it, so nothing is left unassigned.
 */
export function routeLead(kind: LeadKind, members: Member[], openCounts: Map<string, number>): string {
  const vertical = VERTICAL_FOR_KIND[kind];
  const eligible = members.filter((m) => m.vertical === vertical && m.active !== false);
  if (eligible.length === 0) {
    return members.find((m) => m.role === "general_secretary")!.id;
  }
  return eligible.reduce((best, m) => ((openCounts.get(m.id) ?? 0) < (openCounts.get(best.id) ?? 0) ? m : best)).id;
}

export function firstTouchDueAt(
  score: number,
  createdAtIso: string,
  sla: { hotScore: number; hotHours: number; normalHours: number },
): string {
  const hours = score >= sla.hotScore ? sla.hotHours : sla.normalHours;
  return new Date(new Date(createdAtIso).getTime() + hours * 3600_000).toISOString();
}
