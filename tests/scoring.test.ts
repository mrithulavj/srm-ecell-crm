import { describe, expect, it } from "vitest";
import { scoreLead } from "../src/scoring.js";
import { lead } from "./helpers.js";

describe("scoreLead", () => {
  it("explains a startup score factor by factor", () => {
    const { score, reasons } = scoreLead(lead({ stage: "mvp", college_affiliated: true, team_size: 3, pitch: "x", source: "referral" }));
    expect(reasons).toEqual({ stage_mvp: 30, college_founder: 25, has_team: 15, shared_pitch: 10, source_referral: 15 });
    expect(score).toBe(95);
  });

  it("scores sponsors on fit and seniority, not startup fields", () => {
    const { reasons } = scoreLead(lead({ kind: "sponsor", sector: "fintech", title: "Marketing Head", stage: "mvp" }));
    expect(reasons).toEqual({ focus_sector: 25, decision_maker: 30, has_website: 15, source_web_form: 10 });
  });

  it("caps at 100", () => {
    const { score } = scoreLead(lead({ stage: "revenue", college_affiliated: true, team_size: 5, pitch: "x", source: "referral" }));
    expect(score).toBe(100);
  });
});
