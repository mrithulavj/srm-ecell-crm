import { loadConfig } from "../src/config.js";
import type { Lead } from "../src/types.js";

export const NOW = "2026-12-24T00:00:00.000Z";
export const config = loadConfig();

export function lead(patch: Partial<Lead> = {}): Lead {
  return {
    id: "l1", kind: "startup", email: "a@acme.io", first_name: "A", last_name: "B", title: null,
    org_name: "Acme", org_domain: "acme.io", sector: null, city: null, stage: null, team_size: null,
    pitch: null, college_affiliated: false, source: "web_form", status: "new", score: null,
    score_reasons: null, owner_id: null, first_touch_due_at: null, first_touched_at: null,
    next_follow_up_at: null, checklist: null, created_at: NOW, ...patch,
  };
}
