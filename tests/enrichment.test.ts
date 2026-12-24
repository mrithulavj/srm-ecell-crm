import { describe, expect, it } from "vitest";
import { csvLookupProvider, enrichLead } from "../src/enrichment.js";
import { MemoryStore } from "../src/store.js";
import type { Lead } from "../src/types.js";
import { lead } from "./helpers.js";

const CSV = `domain,sector,city
acme.io,saas,Pune`;

function seedLead(store: MemoryStore, patch: Partial<Lead> = {}): Lead {
  const l = lead(patch);
  store.insertLead(l);
  return l;
}

describe("csvLookupProvider", () => {
  it("parses rows and matches domains case-insensitively", () => {
    const p = csvLookupProvider("csv", CSV);
    expect(p.lookup("ACME.io")).toEqual({ sector: "saas", city: "Pune" });
    expect(p.lookup("unknown.com")).toBeNull();
  });
});

describe("enrichLead", () => {
  it("fills only blank fields and logs each applied field", () => {
    const store = new MemoryStore();
    const seeded = seedLead(store, { city: "Delhi" });
    enrichLead(store, seeded, csvLookupProvider("csv", CSV));
    expect(store.getLead("l1")).toMatchObject({ sector: "saas", city: "Delhi" });
    expect(store.listEnrichment().filter((e) => e.status === "applied").map((e) => e.field)).toEqual(["sector"]);
  });

  it("logs a skipped record when the domain has no match", () => {
    const store = new MemoryStore();
    const seeded = seedLead(store, { org_domain: "nobody.org" });
    enrichLead(store, seeded, csvLookupProvider("csv", CSV));
    expect(store.listEnrichment()).toEqual([
      expect.objectContaining({ status: "skipped", error: "no_match", field: "organisation" }),
    ]);
  });

  it("logs a failed record instead of throwing when the provider errors", () => {
    const store = new MemoryStore();
    const seeded = seedLead(store);
    const broken = { name: "broken", lookup: () => { throw new Error("timeout"); } };
    expect(() => enrichLead(store, seeded, broken)).not.toThrow();
    expect(store.listEnrichment()).toEqual([expect.objectContaining({ status: "failed", error: "timeout" })]);
  });

  it("does nothing for a lead with no organisation domain", () => {
    const store = new MemoryStore();
    const seeded = seedLead(store, { org_domain: null });
    enrichLead(store, seeded, csvLookupProvider("csv", CSV));
    expect(store.listEnrichment()).toHaveLength(0);
  });
});
