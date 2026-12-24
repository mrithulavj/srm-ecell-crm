import { describe, expect, it } from "vitest";
import { runPipeline, type PipelineContext } from "../src/pipeline.js";
import { csvLookupProvider } from "../src/enrichment.js";
import { defaultRules, ORG_LOOKUP_CSV } from "../src/config.js";
import { MemoryStore } from "../src/store.js";
import { config, lead, NOW } from "./helpers.js";

function setup() {
  const store = new MemoryStore();
  store.insertLead(lead({ stage: "revenue", college_affiliated: true, team_size: 2 }));
  const ctx: PipelineContext = {
    store, config, rules: defaultRules(), now: () => NOW,
    enrichment: csvLookupProvider("csv", ORG_LOOKUP_CSV),
  };
  return { store, ctx };
}

describe("runPipeline", () => {
  it("scores, assigns, sets a deadline, and creates the hot-lead task", async () => {
    const { store, ctx } = setup();
    expect(await runPipeline(ctx)).toBe(1);
    expect(store.getLead("l1")).toMatchObject({ score: 90, owner_id: "head-startups", first_touch_due_at: "2026-12-25T00:00:00.000Z" });
    expect(store.listTasks()).toHaveLength(1);
    expect(store.listRuns().filter((r) => r.status === "failed")).toHaveLength(0);
  });

  it("is safe to run twice", async () => {
    const { store, ctx } = setup();
    await runPipeline(ctx);
    expect(await runPipeline(ctx)).toBe(0);
    expect(store.listTasks()).toHaveLength(1);
  });
});
