import type { Lead, Member, Role } from "./types.js";
import { VERTICAL_FOR_KIND } from "./routing.js";

const LEADERSHIP: ReadonlySet<Role> = new Set([
  "president",
  "vice_president",
  "general_secretary",
  "joint_secretary",
  "treasurer",
]);

export const isLeadership = (m: Member): boolean => LEADERSHIP.has(m.role);

/** Leadership sees everything, a head sees their vertical, a member sees what is assigned to them. */
export function canSee(member: Member, lead: Lead): boolean {
  if (isLeadership(member)) return true;
  if (lead.owner_id === member.id) return true;
  return member.role === "head" && member.vertical === VERTICAL_FOR_KIND[lead.kind];
}

/** Only leadership and the vertical's head can hand a lead to someone else. */
export function canReassign(member: Member, lead: Lead): boolean {
  return isLeadership(member) || (member.role === "head" && member.vertical === VERTICAL_FOR_KIND[lead.kind]);
}
