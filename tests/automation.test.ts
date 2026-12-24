import { describe, expect, it } from "vitest";
import { runRules, conditionMatches, type Rule } from "../src/automation.js";
import { MemoryStore } from "../src/store.js";
import { lead as base } from "./helpers.js";
import type { Lead } from "../src/types.js";

const lead = (patch: Partial<Lead> = {}) => base({ source: "referral", score: 80, score_reasons: {}, ...patch });

const rule = (patch: Partial<Rule> = {}): Rule => ({
  id: "r1", name: "r", trigger: "lead_scored", condition: { score_gte: 70 },
  action: "move_stage", action_args: { status: "contacted" }, enabled: true, ...patch,
});

describe("conditionMatches", () => {
  it("checks score, source, kind, and status", () => {
    expect(conditionMatches({ score_gte: 70 }, lead({ score: 69 }))).toBe(false);
    expect(conditionMatches({ source_in: ["event"] }, lead())).toBe(false);
    expect(conditionMatches({ kind_in: ["sponsor"] }, lead())).toBe(false);
    expect(conditionMatches({ status_eq: "new" }, lead())).toBe(true);
  });
});

describe("runRules", () => {
  it("runs a matching rule and logs success", async () => {
    const store = new MemoryStore();
    store.insertLead(lead());
    await runRules([rule()], "lead_scored", "l1", { store });
    expect(store.getLead("l1")?.status).toBe("contacted");
    expect(store.listRuns()).toEqual([expect.objectContaining({ status: "succeeded", attempts: 1 })]);
  });

  it("logs skipped when the condition does not match", async () => {
    const store = new MemoryStore();
    store.insertLead(lead({ score: 30 }));
    await runRules([rule()], "lead_scored", "l1", { store });
    expect(store.getLead("l1")?.status).toBe("new");
    expect(store.listRuns()).toEqual([expect.objectContaining({ status: "skipped", attempts: 0 })]);
  });

  it("ignores disabled rules and rules for other triggers", async () => {
    const store = new MemoryStore();
    store.insertLead(lead());
    await runRules([rule({ enabled: false }), rule({ id: "r2", trigger: "lead_scored" as const })], "lead_scored", "l1", { store });
    expect(store.listRuns().filter((r) => r.rule_id === "r1")).toHaveLength(0);
  });

  it("retries a webhook that fails once and then succeeds", async () => {
    const store = new MemoryStore();
    store.insertLead(lead());
    let calls = 0;
    const sendWebhook = async () => {
      calls++;
      if (calls === 1) throw new Error("503 from receiver");
    };
    const hook = rule({ id: "hook", action: "webhook", action_args: { url: "https://x.test/h" } });
    await runRules([hook], "lead_scored", "l1", { store, sendWebhook });
    expect(store.listRuns()).toEqual([expect.objectContaining({ status: "succeeded", attempts: 2 })]);
  });

  it("logs a failed run with its error after max attempts, without throwing", async () => {
    const store = new MemoryStore();
    store.insertLead(lead());
    const hook = rule({ id: "hook", action: "webhook", action_args: { url: "https://x.test/h" } });
    const sendWebhook = async () => {
      throw new Error("connection refused");
    };
    await expect(
      runRules([hook], "lead_scored", "l1", { store, sendWebhook, maxAttempts: 3 }),
    ).resolves.toBeUndefined();
    expect(store.listRuns()).toEqual([
      expect.objectContaining({ status: "failed", attempts: 3, error: "connection refused" }),
    ]);
  });

  it("creates a follow-up task with the requested due time", async () => {
    const store = new MemoryStore();
    store.insertLead(lead({ owner_id: "head-startups" }));
    const task = rule({ action: "create_task", action_args: { title: "Call", due_hours: 1 } });
    await runRules([task], "lead_scored", "l1", { store, now: () => "2026-12-24T00:00:00.000Z" });
    expect(store.listTasks()).toEqual([
      expect.objectContaining({ title: "Call", owner_id: "head-startups", due_at: "2026-12-24T01:00:00.000Z" }),
    ]);
  });
});
