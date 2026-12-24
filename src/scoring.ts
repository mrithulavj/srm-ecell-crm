import type { Lead, LeadSource, StartupStage } from "./types.js";

export interface ScoringConfig {
  stagePoints: Record<StartupStage, number>;
  collegePoints: number;
  teamPoints: number;
  pitchPoints: number;
  focusSectors: string[];
  sectorPoints: number;
  decisionMakerPoints: number;
  websitePoints: number;
  sourcePoints: Record<LeadSource, number>;
  cap: number;
}

export const DEFAULT_SCORING: ScoringConfig = {
  stagePoints: { idea: 10, prototype: 20, mvp: 30, revenue: 40 },
  collegePoints: 25,
  teamPoints: 15,
  pitchPoints: 10,
  focusSectors: ["saas", "fintech", "edtech", "healthtech", "cleantech", "agritech"],
  sectorPoints: 25,
  decisionMakerPoints: 30,
  websitePoints: 15,
  sourcePoints: { referral: 15, event: 12, web_form: 10, csv_import: 5 },
  cap: 100,
};

const DECISION_MAKER =
  /\b(ceo|cto|cfo|coo|cmo|founder|co-founder|chief|vp|vice president|head|director|president|partner|manager|lead)\b/i;

/**
 * Explainable score. Each factor is a named, non-zero entry in `reasons`, so anyone can see why a lead
 * ranked where it did. What counts depends on the kind of lead.
 */
export function scoreLead(lead: Lead, cfg: ScoringConfig = DEFAULT_SCORING): { score: number; reasons: Record<string, number> } {
  const reasons: Record<string, number> = {};
  const focus = lead.sector !== null && cfg.focusSectors.includes(lead.sector);

  if (lead.kind === "startup") {
    if (lead.stage) reasons[`stage_${lead.stage}`] = cfg.stagePoints[lead.stage];
    if (lead.college_affiliated) reasons.college_founder = cfg.collegePoints;
    if (lead.team_size !== null && lead.team_size >= 2) reasons.has_team = cfg.teamPoints;
    if (lead.pitch) reasons.shared_pitch = cfg.pitchPoints;
  } else {
    if (focus) reasons.focus_sector = cfg.sectorPoints;
    if (lead.title && DECISION_MAKER.test(lead.title)) reasons.decision_maker = cfg.decisionMakerPoints;
    if (lead.kind === "sponsor" && lead.org_domain) reasons.has_website = cfg.websitePoints;
    if (lead.kind === "mentor" && lead.college_affiliated) reasons.college_alumni = cfg.collegePoints;
  }
  const sourcePts = cfg.sourcePoints[lead.source] ?? 0;
  if (sourcePts > 0) reasons[`source_${lead.source}`] = sourcePts;

  const total = Math.min(cfg.cap, Object.values(reasons).reduce((a, b) => a + b, 0));
  return { score: total, reasons };
}
