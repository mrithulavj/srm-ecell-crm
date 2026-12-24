import { describe, expect, it } from "vitest";
import { ingestBatch, ingestLead } from "../src/ingest.js";
import { MemoryStore } from "../src/store.js";
import { generateLeads } from "../src/synthetic.js";

const founder = { email: "asha@gmail.com", first_name: "Asha", last_name: "Bose", org_name: "CampusCart" };

describe("ingestLead", () => {
  it("merges a repeat email, filling blanks without overwriting", () => {
    const store = new MemoryStore();
    ingestLead(store, { ...founder, sector: "saas" });
    const out = ingestLead(store, { ...founder, email: " ASHA@gmail.com ", sector: "fintech", city: "Pune" });
    expect(out).toMatchObject({ kind: "duplicate", matchedOn: "email", merged: ["city"] });
    expect(store.listLeads()).toHaveLength(1);
    expect(store.listLeads()[0]).toMatchObject({ sector: "saas", city: "Pune" });
  });

  it("matches the same person at the same startup under another email", () => {
    const store = new MemoryStore();
    ingestLead(store, founder);
    const out = ingestLead(store, { ...founder, email: "asha.b@yahoo.com", org_name: "CampusCart Pvt. Ltd." });
    expect(out).toMatchObject({ kind: "duplicate", matchedOn: "org_and_name" });
  });

  it("keeps co-founders separate, and the same person as founder and mentor separate", () => {
    const store = new MemoryStore();
    ingestLead(store, founder);
    ingestLead(store, { ...founder, email: "dev@gmail.com", first_name: "Dev" });
    ingestLead(store, { ...founder, kind: "mentor" });
    expect(store.listLeads()).toHaveLength(3);
  });

  it("quarantines bad records with a reason instead of dropping them", () => {
    const store = new MemoryStore();
    ingestLead(store, { email: "nope" });
    expect(store.listQuarantine()).toEqual([expect.objectContaining({ reason: "invalid_email" })]);
  });
});

describe("ingestBatch", () => {
  it("accounts for every row of the synthetic dataset", () => {
    const store = new MemoryStore();
    const rows = generateLeads(300, 7);
    const s = ingestBatch(store, rows, { collegeDomains: ["college.edu.in"] });
    expect(s.inserted + s.duplicates + s.quarantined).toBe(300);
    expect(s.duplicates).toBeGreaterThan(0);
    expect(store.listQuarantine()).toHaveLength(s.quarantined);
  });
});
