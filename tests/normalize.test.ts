import { describe, expect, it } from "vitest";
import { normalizeCompanyName, normalizeDomain, normalizeEmail, normalizeStage, normalizeTeamSize } from "../src/normalize.js";

describe("normalizeEmail", () => {
  it("trims and lowercases a valid email", () => {
    expect(normalizeEmail("  Priya.Sharma@Acme.COM ")).toBe("priya.sharma@acme.com");
  });
  it("rejects malformed emails", () => {
    expect(normalizeEmail("not-an-email")).toBeNull();
    expect(normalizeEmail("a@b")).toBeNull();
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
  });
});

describe("normalizeDomain", () => {
  it.each([
    ["https://www.Acme.com/about", "acme.com"],
    ["acme.com", "acme.com"],
    ["http://sub.acme.co.in/", "sub.acme.co.in"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });
  it("returns null for non-domains", () => {
    expect(normalizeDomain("localhost")).toBeNull();
    expect(normalizeDomain("   ")).toBeNull();
  });
});

describe("normalizeCompanyName", () => {
  it("collapses punctuation and legal suffixes so variants match", () => {
    expect(normalizeCompanyName("ACME Pvt. Ltd.")).toBe(normalizeCompanyName("Acme Private Limited"));
    expect(normalizeCompanyName("Acme, Inc.")).toBe("acme");
  });
});

describe("normalizeStage", () => {
  it.each([["Ideation", "idea"], ["POC", "prototype"], [" MVP ", "mvp"], ["scaling", "revenue"], ["unknown", null]])(
    "maps %s to %s",
    (input, expected) => expect(normalizeStage(input)).toBe(expected),
  );
});

describe("normalizeTeamSize", () => {
  it("accepts whole numbers only", () => {
    expect(normalizeTeamSize("3")).toBe(3);
    for (const bad of [0, "2.5", "a few", ""]) expect(normalizeTeamSize(bad)).toBeNull();
  });
});
