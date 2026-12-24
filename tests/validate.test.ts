import { describe, expect, it } from "vitest";
import { validateLead } from "../src/validate.js";

const opts = { collegeDomains: ["college.edu.in"] };
const base = { email: "a.b@gmail.com", org_name: "CampusCart", first_name: "a", last_name: "b" };

describe("validateLead", () => {
  it("defaults to a startup and cleans the fields", () => {
    const r = validateLead({ ...base, first_name: "ASHA", stage: "MVP", team_size: "3" }, opts);
    expect(r).toMatchObject({ ok: true, lead: { kind: "startup", first_name: "Asha", stage: "mvp", team_size: 3, org_domain: null } });
  });

  it("flags college emails, including subdomains, without treating the college as the organisation", () => {
    const r = validateLead({ ...base, email: "a@students.college.edu.in" }, opts);
    expect(r).toMatchObject({ ok: true, lead: { college_affiliated: true, org_domain: null } });
  });

  it("does not accept a lookalike of the college domain", () => {
    const r = validateLead({ ...base, email: "a@fakecollege.edu.in" }, opts);
    expect(r).toMatchObject({ ok: true, lead: { college_affiliated: false } });
  });

  it("holds a startup with no name and no own domain", () => {
    expect(validateLead({ email: "a@college.edu.in", first_name: "A" }, opts)).toEqual({ ok: false, reason: "no_org_identity" });
  });

  it("accepts a mentor who has only a name", () => {
    expect(validateLead({ kind: "mentor", email: "m@gmail.com", first_name: "Ravi" }, opts)).toMatchObject({ ok: true });
  });

  it.each([
    [{ ...base, email: "a@@gmail.com" }, "invalid_email"],
    [{ ...base, kind: "vendor" }, "invalid_kind"],
    [{ ...base, kind: "constructor" }, "invalid_kind"],
    [{ ...base, source: "carrier pigeon" }, "invalid_source"],
  ])("rejects %o", (raw, reason) => {
    expect(validateLead(raw, opts)).toEqual({ ok: false, reason });
  });
});
