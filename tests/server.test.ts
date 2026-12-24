import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/server.js";
import { Accounts, RateLimiter, Sessions } from "../src/auth.js";
import { FileStore } from "../src/store.js";
import { csvLookupProvider } from "../src/enrichment.js";
import { defaultRules, ORG_LOOKUP_CSV } from "../src/config.js";
import { csvToRawLeads } from "../src/csv.js";
import { config } from "./helpers.js";

const dir = mkdtempSync(join(tmpdir(), "ecell-"));
const file = join(dir, "db.json");
const accounts = new Accounts(join(dir, "auth.json"));
const app = createApp(
  { store: new FileStore(file), config, rules: defaultRules(), enrichment: csvLookupProvider("csv", ORG_LOOKUP_CSV) },
  { accounts },
);
let url = "";
const PASSWORD = "correct horse battery";
const cookies: Record<string, string> = {};

beforeAll(async () => {
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  for (const id of ["president", "head-sponsorship", "head-startups", "mem-startups"]) {
    await accounts.setPassword(id, PASSWORD);
    cookies[id] = (await call("/api/login", undefined, { username: id, password: PASSWORD })).cookie;
  }
});
afterAll(() => {
  app.close();
  rmSync(dir, { recursive: true, force: true });
});

async function call(path: string, member?: string, body?: unknown, rawCookie?: string) {
  const sent = rawCookie ?? (member ? cookies[member] : undefined);
  const res = await fetch(url + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(sent && { Cookie: sent }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const cookie = res.headers.get("set-cookie") ?? "";
  return { status: res.status, data: (await res.json()) as any, cookie: cookie.split(";")[0]!, setCookie: cookie };
}

describe("server", () => {
  it("takes an application, routes it, and saves it", async () => {
    const res = await call("/api/apply", undefined, { email: "f@gmail.com", org_name: "NoteNest", first_name: "Tara", kind: "sponsor" });
    expect(res.data).toEqual({ received: true });
    const [saved] = new FileStore(file).listLeads();
    expect(saved).toMatchObject({ kind: "startup", owner_id: "head-startups" });
  });

  it("shows each person only what their role allows", async () => {
    expect((await call("/api/state")).status).toBe(401);
    expect((await call("/api/state", "president")).data.leads).toHaveLength(1);
    expect((await call("/api/state", "head-sponsorship")).data.leads).toHaveLength(0);
  });

  it("blocks actions on leads a member cannot see or reassign", async () => {
    const id = (await call("/api/state", "president")).data.leads[0].id;
    expect((await call(`/api/leads/${id}/status`, "head-sponsorship", { status: "screening" })).status).toBe(404);
    expect((await call(`/api/leads/${id}/owner`, "head-startups", { owner_id: "mem-startups" })).status).toBe(200);
    expect((await call(`/api/leads/${id}/owner`, "mem-startups", { owner_id: "president" })).status).toBe(403);
  });

  it("rejects non-JSON posts", async () => {
    const res = await fetch(`${url}/api/apply`, { method: "POST", body: "a=1", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    expect(res.status).toBe(415);
  });

  it("imports a CSV and recovers a quarantined row", async () => {
    const res = await call("/api/import", "president", { csv: 'Email,Org Name,Pitch\nbad,Acme,"a, b"\nok@gmail.com,VoltLoop,x' });
    expect(res.data).toMatchObject({ inserted: 1, quarantined: 1 });
    const held = (await call("/api/state", "president")).data.quarantine[0];
    const replay = await call(`/api/quarantine/${held.id}/replay`, "president", { email: "fixed@gmail.com" });
    expect(replay.data.outcome).toBe("inserted");
  });
});

describe("health check", () => {
  it("answers without a session and without data", async () => {
    const res = await fetch(`${url}/health`);
    expect([res.status, await res.text()]).toEqual([200, "ok"]);
  });
});

describe("sign-in", () => {
  it("needs a session for everything but applying", async () => {
    for (const path of ["/api/config", "/api/state", "/api/me"]) expect((await call(path)).status).toBe(401);
    const spoofed = await fetch(`${url}/api/state`, { headers: { "X-Member-Id": "president" } });
    expect(spoofed.status).toBe(401);
  });

  it("gives the same answer for a wrong password and an unknown user", async () => {
    const wrong = await call("/api/login", undefined, { username: "president", password: "nope" });
    const unknown = await call("/api/login", undefined, { username: "nobody", password: "nope" });
    expect([wrong.status, wrong.data]).toEqual([unknown.status, unknown.data]);
    expect(wrong.status).toBe(401);
  });

  it("sets a cookie scripts cannot read and other sites cannot send", async () => {
    const res = await call("/api/login", undefined, { username: "president", password: PASSWORD });
    expect(res.setCookie).toContain("HttpOnly");
    expect(res.setCookie).toContain("SameSite=Strict");
  });

  it("allows a temporary password to do nothing but choose a new one", async () => {
    await accounts.setPassword("vp", PASSWORD, true);
    const first = (await call("/api/login", undefined, { username: "vp", password: PASSWORD })).cookie;
    expect((await call("/api/state", undefined, undefined, first)).status).toBe(403);
    expect((await call("/api/password", undefined, { current: PASSWORD, next: "short" }, first)).status).toBe(400);
    const changed = await call("/api/password", undefined, { current: PASSWORD, next: "a much better one" }, first);
    expect((await call("/api/state", undefined, undefined, changed.cookie)).status).toBe(200);
    expect((await call("/api/state", undefined, undefined, first)).status).toBe(401);
  });

  it("ends sessions on sign-out and on a password reset", async () => {
    await accounts.setPassword("gensec", PASSWORD);
    const login = () => call("/api/login", undefined, { username: "gensec", password: PASSWORD });
    const one = (await login()).cookie;
    await call("/api/logout", undefined, {}, one);
    expect((await call("/api/state", undefined, undefined, one)).status).toBe(401);
    const two = (await login()).cookie;
    await accounts.setPassword("gensec", "reset by the tech head", true);
    expect((await call("/api/state", undefined, undefined, two)).status).toBe(401);
  });

  it("stops repeated guessing", async () => {
    let status = 0;
    for (let i = 0; i < 31; i++) status = (await call("/api/login", undefined, { username: "treasurer", password: "x" })).status;
    expect(status).toBe(429);
  });
});

describe("expiry and limits", () => {
  it("expires a session after twelve hours", () => {
    let now = 0;
    const sessions = new Sessions(() => now);
    const t = sessions.create("president", "h");
    now = 12 * 3600_000 - 1;
    expect(sessions.find(t)).toBeDefined();
    now += 1;
    expect(sessions.find(t)).toBeUndefined();
  });

  it("lets attempts through again after the window", () => {
    let now = 0;
    const limiter = new RateLimiter(1, 1000, () => now);
    expect([limiter.allow("a"), limiter.allow("a"), limiter.allow("b")]).toEqual([true, false, true]);
    now = 1000;
    expect(limiter.allow("a")).toBe(true);
  });
});

describe("csvToRawLeads", () => {
  it("handles quotes, commas, and newlines in cells", () => {
    expect(csvToRawLeads('email,pitch\r\na@b.co,"say ""hi"",\nthen go"')).toEqual([{ email: "a@b.co", pitch: 'say "hi",\nthen go' }]);
  });
  it("requires an email column", () => {
    expect(() => csvToRawLeads("name\nx")).toThrow("email");
  });
});
