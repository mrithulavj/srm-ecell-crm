import { describe, expect, it } from "vitest";
import { routeLead, firstTouchDueAt } from "../src/routing.js";
import { canSee, canReassign } from "../src/access.js";
import { config, lead, NOW } from "./helpers.js";

const m = (id: string) => config.members.find((x) => x.id === id)!;

describe("routeLead", () => {
  it("sends each kind to its vertical", () => {
    expect(routeLead("startup", config.members, new Map())).toBe("head-startups");
    expect(routeLead("sponsor", config.members, new Map())).toBe("head-sponsorship");
    expect(routeLead("mentor", config.members, new Map())).toBe("head-mentorship");
  });

  it("picks whoever has the fewest open leads", () => {
    expect(routeLead("startup", config.members, new Map([["head-startups", 2]]))).toBe("mem-startups");
  });

  it("falls back to the General Secretary when the vertical has nobody active", () => {
    const members = config.members.map((x) => (x.vertical === "startups" ? { ...x, active: false } : x));
    expect(routeLead("startup", members, new Map())).toBe("gensec");
  });
});

describe("firstTouchDueAt", () => {
  it("gives hot leads the shorter deadline", () => {
    expect(firstTouchDueAt(80, NOW, config.sla)).toBe("2026-12-25T00:00:00.000Z");
    expect(firstTouchDueAt(20, NOW, config.sla)).toBe("2026-12-27T00:00:00.000Z");
  });
});

describe("visibility", () => {
  const sponsor = lead({ kind: "sponsor", owner_id: "mem-sponsorship" });
  it("follows the committee structure", () => {
    expect(canSee(m("president"), sponsor)).toBe(true);
    expect(canSee(m("head-sponsorship"), sponsor)).toBe(true);
    expect(canSee(m("mem-sponsorship"), sponsor)).toBe(true);
    expect(canSee(m("head-startups"), sponsor)).toBe(false);
  });
  it("lets only leadership and the vertical head reassign", () => {
    expect(canReassign(m("vp"), sponsor)).toBe(true);
    expect(canReassign(m("head-sponsorship"), sponsor)).toBe(true);
    expect(canReassign(m("mem-sponsorship"), sponsor)).toBe(false);
  });
});
