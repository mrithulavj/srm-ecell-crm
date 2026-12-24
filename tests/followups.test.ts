import { describe, expect, it } from "vitest";
import { changeStatus, dueAt, escalationFor, logFollowUp } from "../src/followups.js";
import { defaultRules } from "../src/config.js";
import { MemoryStore } from "../src/store.js";
import { config, lead, NOW } from "./helpers.js";

const head = config.members.find((m) => m.id === "head-startups")!;

function setup() {
  const store = new MemoryStore();
  store.insertLead(lead({ owner_id: head.id, first_touch_due_at: NOW }));
  return store;
}

describe("logFollowUp", () => {
  it("counts a call as the first touch and schedules the next one", () => {
    const store = setup();
    logFollowUp(store, "l1", head, { type: "call", note: "spoke", next_follow_up_at: "2026-12-28T00:00:00.000Z" }, NOW);
    const l = store.getLead("l1")!;
    expect(l).toMatchObject({ status: "contacted", first_touched_at: NOW });
    expect(dueAt(l)).toBe("2026-12-28T00:00:00.000Z");
  });

  it("does not count an internal note as contact", () => {
    const store = setup();
    logFollowUp(store, "l1", head, { type: "note", note: "looks good" }, NOW);
    expect(store.getLead("l1")).toMatchObject({ status: "new", first_touched_at: null });
  });
});

describe("escalationFor", () => {
  const overdue = lead({ first_touch_due_at: NOW });
  it("goes to the VP first, then the President", () => {
    expect(escalationFor(overdue, NOW, 48)).toBe("none");
    expect(escalationFor(overdue, "2026-12-25T00:00:00.000Z", 48)).toBe("vice_president");
    expect(escalationFor(overdue, "2026-12-27T00:00:00.000Z", 48)).toBe("president");
  });
  it("never escalates a closed lead", () => {
    expect(escalationFor({ ...overdue, status: "rejected" }, "2027-01-01T00:00:00.000Z", 48)).toBe("none");
  });
});

describe("changeStatus", () => {
  it("starts the onboarding checklist once", async () => {
    const store = setup();
    const rules = defaultRules();
    await changeStatus(store, "l1", "onboarded", rules, {});
    await changeStatus(store, "l1", "interview", rules, {});
    await changeStatus(store, "l1", "onboarded", rules, {});
    expect(Object.values(store.getLead("l1")!.checklist!)).toContain(false);
    expect(store.listTasks()).toHaveLength(1);
  });

  it("refuses a stage from another pipeline", async () => {
    await expect(changeStatus(setup(), "l1", "proposal_sent", [], {})).rejects.toThrow("not a stage");
  });
});
