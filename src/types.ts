export type LeadKind = "startup" | "sponsor" | "mentor";
export type LeadSource = "web_form" | "csv_import" | "event" | "referral";
export type StartupStage = "idea" | "prototype" | "mvp" | "revenue";

export type LeadStatus =
  | "new"
  | "contacted"
  | "screening"
  | "interview"
  | "in_talks"
  | "proposal_sent"
  | "onboarded"
  | "confirmed"
  | "rejected"
  | "declined";

/** The allowed stages for each kind of lead, in pipeline order. */
export const PIPELINES: Record<LeadKind, readonly LeadStatus[]> = {
  startup: ["new", "contacted", "screening", "interview", "onboarded", "rejected"],
  sponsor: ["new", "contacted", "in_talks", "proposal_sent", "confirmed", "declined"],
  mentor: ["new", "contacted", "in_talks", "confirmed", "declined"],
};

export const CLOSED_STATUSES: ReadonlySet<LeadStatus> = new Set(["onboarded", "confirmed", "rejected", "declined"]);

/** A record exactly as it arrived from a form or CSV. Everything is optional and untrusted. */
export interface RawLead {
  kind?: string | null;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  title?: string | null;
  org_name?: string | null;
  website?: string | null;
  sector?: string | null;
  city?: string | null;
  stage?: string | null;
  team_size?: number | string | null;
  pitch?: string | null;
  source?: string | null;
}

/** Fields produced by validation. Storage fields (id, status, scoring, routing) are added later. */
export type CleanLead = {
  kind: LeadKind;
  email: string;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  org_name: string | null;
  org_domain: string | null;
  sector: string | null;
  city: string | null;
  stage: StartupStage | null;
  team_size: number | null;
  pitch: string | null;
  college_affiliated: boolean;
  source: LeadSource;
};

/** A stored lead. */
export interface Lead extends CleanLead {
  id: string;
  status: LeadStatus;
  score: number | null;
  score_reasons: Record<string, number> | null;
  owner_id: string | null;
  first_touch_due_at: string | null;
  first_touched_at: string | null;
  next_follow_up_at: string | null;
  checklist: Record<string, boolean> | null;
  created_at: string;
}

export type QuarantineReason = "invalid_email" | "no_org_identity" | "invalid_source" | "invalid_kind";

export interface QuarantineEntry {
  id: string;
  raw: RawLead;
  reason: QuarantineReason;
}

export type ValidationResult = { ok: true; lead: CleanLead } | { ok: false; reason: QuarantineReason };

export type IngestOutcome =
  | { kind: "inserted"; lead: Lead }
  | { kind: "duplicate"; existing: Lead; matchedOn: "email" | "org_and_name"; merged: string[] }
  | { kind: "quarantined"; reason: QuarantineReason; raw: RawLead };

export interface IngestSummary {
  inserted: number;
  duplicates: number;
  quarantined: number;
  quarantineReasons: Partial<Record<QuarantineReason, number>>;
}

export type Role =
  | "president"
  | "vice_president"
  | "general_secretary"
  | "joint_secretary"
  | "treasurer"
  | "head"
  | "member";

export type Vertical = "startups" | "sponsorship" | "mentorship" | "events" | "marketing" | "tech";

export interface Member {
  id: string;
  name: string;
  role: Role;
  vertical?: Vertical;
  active?: boolean;
}

export type ActivityType = "call" | "email" | "meeting" | "message" | "note";

export interface Activity {
  id: string;
  lead_id: string;
  member_id: string;
  type: ActivityType;
  note: string;
  at: string;
}

export interface Task {
  id: string;
  lead_id: string;
  owner_id: string | null;
  title: string;
  due_at: string;
  done: boolean;
}

export interface EnrichmentRecord {
  lead_id: string;
  provider: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  status: "applied" | "failed" | "skipped";
  error: string | null;
}

export type RunStatus = "succeeded" | "failed" | "skipped";

export interface RunRecord {
  rule_id: string;
  lead_id: string;
  status: RunStatus;
  error: string | null;
  attempts: number;
}
