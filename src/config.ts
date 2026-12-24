import { readFileSync } from "node:fs";
import type { Member, Vertical } from "./types.js";
import type { Rule } from "./automation.js";

export interface ECellConfig {
  name: string;
  college: string;
  collegeEmailDomains: string[];
  verticals: Record<Vertical, string>;
  sla: { hotScore: number; hotHours: number; normalHours: number; presidentEscalationHours: number };
  members: Member[];
}

/** Everything specific to one E-Cell lives in config/ecell.json. Edit that file, not the code. */
export function loadConfig(path: string | URL = new URL("../config/ecell.json", import.meta.url)): ECellConfig {
  const cfg = JSON.parse(readFileSync(path, "utf8")) as ECellConfig;
  const ids = new Set<string>();
  for (const m of cfg.members) {
    if (ids.has(m.id)) throw new Error(`duplicate member id in config: ${m.id}`);
    ids.add(m.id);
    if ((m.role === "head" || m.role === "member") && !(m.vertical && m.vertical in cfg.verticals)) {
      throw new Error(`member ${m.id} needs a valid vertical`);
    }
  }
  if (!cfg.members.some((m) => m.role === "general_secretary")) {
    throw new Error("config needs a general_secretary (fallback owner)");
  }
  return cfg;
}

export const ONBOARDING_ITEMS: Record<string, string> = {
  founder_details: "Founder details collected",
  pitch_deck: "Pitch deck received",
  team_list: "Team list confirmed",
  undertaking: "Incubation undertaking signed",
  mentor_assigned: "Mentor assigned",
  community_added: "Added to the founders' group",
};

/** Automation rules. The webhook rule runs only when a URL is configured. */
export function defaultRules(webhookUrl?: string): Rule[] {
  return [
    {
      id: "rule-hot-task",
      name: "Hot lead: reach out within SLA",
      trigger: "lead_scored",
      condition: { score_gte: 70 },
      action: "create_task",
      action_args: { title: "Reach out to hot lead", due_hours: 24 },
      enabled: true,
    },
    {
      id: "rule-hot-webhook",
      name: "Hot lead: notify the team channel",
      trigger: "lead_scored",
      condition: { score_gte: 70 },
      action: "webhook",
      action_args: { url: webhookUrl ?? "" },
      enabled: Boolean(webhookUrl),
    },
    {
      id: "rule-onboarded",
      name: "Startup onboarded: start the checklist",
      trigger: "stage_changed",
      condition: { kind_in: ["startup"], status_eq: "onboarded" },
      action: "create_task",
      action_args: { title: "Complete onboarding checklist", due_hours: 168 },
      enabled: true,
    },
  ];
}

/**
 * Organisation facts keyed by domain, used to fill blanks (mostly for sponsors).
 * Stands in for a company-data provider. These domains are made up.
 */
export const ORG_LOOKUP_CSV = `domain,sector,city
paynest.in,fintech,Bengaluru
learnloop.in,edtech,Pune
cloudkite.io,saas,Hyderabad
freshcart.in,fmcg,Chennai
greengrid.in,cleantech,Mumbai`;
