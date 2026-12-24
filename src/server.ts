import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { readFileSync, mkdirSync, accessSync, constants } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig, defaultRules, ONBOARDING_ITEMS, ORG_LOOKUP_CSV } from "./config.js";
import { FileStore, type LeadStore } from "./store.js";
import { csvLookupProvider } from "./enrichment.js";
import { ingestLead, ingestBatch } from "./ingest.js";
import { runPipeline, type PipelineContext } from "./pipeline.js";
import { logFollowUp, changeStatus, dueAt, escalationFor } from "./followups.js";
import { canSee, canReassign, isLeadership } from "./access.js";
import { Accounts, Sessions, RateLimiter, MIN_PASSWORD, MAX_PASSWORD } from "./auth.js";
import { csvToRawLeads } from "./csv.js";
import { PIPELINES, type ActivityType, type Lead, type LeadStatus, type Member, type RawLead } from "./types.js";

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const STATIC: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/fonts/urbanist-400.woff2": ["fonts/urbanist-400.woff2", "font/woff2"],
  "/fonts/urbanist-500.woff2": ["fonts/urbanist-500.woff2", "font/woff2"],
  "/fonts/urbanist-600.woff2": ["fonts/urbanist-600.woff2", "font/woff2"],
  "/apply": ["apply.html", "text/html; charset=utf-8"],
  "/apply.js": ["apply.js", "text/javascript; charset=utf-8"],
};

const ACTIVITY_TYPES: ActivityType[] = ["call", "email", "meeting", "message", "note"];
const MAX_BODY = 1_000_000;

async function readJson(req: IncomingMessage, maxBytes = MAX_BODY): Promise<Record<string, unknown>> {
  // Requiring this header stops other websites from posting to the app with a plain form.
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "send JSON");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, "request too large");
    chunks.push(chunk as Buffer);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new HttpError(400, "expected an object");
  return body as Record<string, unknown>;
}

/** Keeps only string and number fields, so nothing unexpected reaches validation. */
function toRawLead(body: Record<string, unknown>): RawLead {
  return Object.fromEntries(
    Object.entries(body).filter(([, v]) => typeof v === "string" || typeof v === "number"),
  ) as RawLead;
}

function parseDate(value: unknown): string | null {
  if (!value) return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, "invalid date");
  return d.toISOString();
}

export interface AppOptions {
  accounts: Accounts;
  /** Set when the site is served over HTTPS: the cookie is then never sent over plain HTTP. */
  secureCookies?: boolean;
  /** Set only behind a reverse proxy you run, which appends the visitor's address to X-Forwarded-For. */
  trustProxy?: boolean;
}

export function createApp(ctx: PipelineContext & { store: LeadStore & { save?: () => void } }, options: AppOptions): Server {
  const { accounts, secureCookies = false, trustProxy = false } = options;
  const sessions = new Sessions();
  const loginByAddress = new RateLimiter(20, 15 * 60_000);
  const loginByMember = new RateLimiter(30, 15 * 60_000);
  const applications = new RateLimiter(30, 10 * 60_000);
  const { store, config } = ctx;
  const now = ctx.now ?? (() => new Date().toISOString());
  const ingestOptions = () => ({ collegeDomains: config.collegeEmailDomains, now });

  const cookieName = secureCookies ? "__Host-ecell" : "ecell";
  const cookie = (value: string, maxAge: number) =>
    `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookies ? "; Secure" : ""}`;
  const token = (req: IncomingMessage) =>
    req.headers.cookie?.split(";").map((c) => c.trim()).find((c) => c.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? "";

  function address(req: IncomingMessage): string {
    const forwarded = trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim() : "";
    return forwarded || req.socket.remoteAddress || "unknown";
  }

  function signedIn(req: IncomingMessage): { member: Member; temporary: boolean } {
    const session = sessions.find(token(req));
    const member = config.members.find((m) => m.id === session?.memberId && m.active !== false);
    const account = member && accounts.get(member.id);
    if (!member || !account || account.hash !== session!.passwordHash) throw new HttpError(401, "please sign in");
    return { member, temporary: account.temporary };
  }

  function startSession(res: ServerResponse, memberId: string): void {
    res.setHeader("Set-Cookie", cookie(sessions.create(memberId, accounts.get(memberId)!.hash), 12 * 3600));
  }

  function visibleLead(member: Member, id: string): Lead {
    const lead = store.getLead(id);
    if (!lead || !canSee(member, lead)) throw new HttpError(404, "lead not found");
    return lead;
  }

  const withDue = (lead: Lead) => ({
    ...lead,
    due_at: dueAt(lead),
    escalation: escalationFor(lead, now(), config.sla.presidentEscalationHours),
  });

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<unknown> {
    const route = `${req.method} ${path}`;
    // The public application form: no member needed, and it reveals nothing about existing records.
    if (route === "POST /api/apply") {
      if (!applications.allow(address(req))) throw new HttpError(429, "too many applications from here, try again later");
      const body = await readJson(req, 20_000);
      ingestLead(store, { ...toRawLead(body), kind: "startup", source: "web_form" }, ingestOptions());
      await runPipeline(ctx);
      return { received: true };
    }

    if (route === "POST /api/login") {
      const body = await readJson(req, 2_000);
      const username = String(body.username ?? "").trim().toLowerCase().slice(0, 100);
      if (!loginByAddress.allow(address(req)) || !loginByMember.allow(username)) {
        throw new HttpError(429, "too many attempts, wait 15 minutes");
      }
      const member = config.members.find((m) => m.id.toLowerCase() === username && m.active !== false);
      const ok = await accounts.verify(member?.id ?? "", String(body.password ?? ""));
      if (!member || !ok) throw new HttpError(401, "wrong username or password");
      startSession(res, member.id);
      return { ok: true };
    }

    if (route === "POST /api/logout") {
      await readJson(req, 2_000);
      sessions.end(token(req));
      res.setHeader("Set-Cookie", cookie("", 0));
      return { ok: true };
    }

    const { member: me, temporary } = signedIn(req);

    if (route === "GET /api/me") return { id: me.id, mustChangePassword: temporary };

    if (route === "POST /api/password") {
      const body = await readJson(req, 2_000);
      const next = String(body.next ?? "");
      if (!loginByMember.allow(me.id)) throw new HttpError(429, "too many attempts, wait 15 minutes");
      if (!(await accounts.verify(me.id, String(body.current ?? "")))) throw new HttpError(400, "current password is wrong");
      if (next.length < MIN_PASSWORD || next.length > MAX_PASSWORD) {
        throw new HttpError(400, `use ${MIN_PASSWORD} to ${MAX_PASSWORD} characters`);
      }
      if (next === body.current) throw new HttpError(400, "choose a different password");
      await accounts.setPassword(me.id, next);
      sessions.end(token(req));
      startSession(res, me.id);
      return { ok: true };
    }

    // A temporary password is only good for choosing a real one.
    if (temporary) throw new HttpError(403, "change your temporary password first");

    if (route === "GET /api/config") {
      return { ...config, pipelines: PIPELINES, onboardingItems: ONBOARDING_ITEMS };
    }

    if (route === "GET /api/state") {
      const leads = store.listLeads().filter((l) => canSee(me, l)).map(withDue);
      const ids = new Set(leads.map((l) => l.id));
      return {
        me,
        leads,
        activities: store.listActivities().filter((a) => ids.has(a.lead_id)),
        tasks: store.listTasks().filter((t) => ids.has(t.lead_id)),
        quarantine: isLeadership(me) ? store.listQuarantine() : [],
      };
    }

    if (route === "POST /api/leads") {
      const outcome = ingestLead(store, toRawLead(await readJson(req)), ingestOptions());
      await runPipeline(ctx);
      return { outcome: outcome.kind, reason: outcome.kind === "quarantined" ? outcome.reason : undefined };
    }

    if (route === "POST /api/import") {
      if (!isLeadership(me) && me.role !== "head") throw new HttpError(403, "only leadership and heads can import");
      const body = await readJson(req);
      let rows: RawLead[];
      try {
        rows = csvToRawLeads(String(body.csv ?? ""));
      } catch (err) {
        throw new HttpError(400, (err as Error).message);
      }
      const summary = ingestBatch(store, rows, { ...ingestOptions(), defaultSource: "csv_import" });
      await runPipeline(ctx);
      return summary;
    }

    const quarantineMatch = /^\/api\/quarantine\/([\w-]+)\/replay$/.exec(path);
    if (req.method === "POST" && quarantineMatch) {
      if (!isLeadership(me)) throw new HttpError(403, "only leadership can fix quarantined records");
      const entry = store.listQuarantine().find((q) => q.id === quarantineMatch[1]);
      if (!entry) throw new HttpError(404, "record not found");
      const fixed = toRawLead(await readJson(req));
      // A record that still fails is quarantined again with its new reason, so it is never lost.
      store.removeQuarantine(entry.id);
      const outcome = ingestLead(store, { ...entry.raw, ...fixed }, ingestOptions());
      await runPipeline(ctx);
      return { outcome: outcome.kind, reason: outcome.kind === "quarantined" ? outcome.reason : undefined };
    }

    const leadMatch = /^\/api\/leads\/([\w-]+)\/(activity|status|owner|checklist)$/.exec(path);
    if (req.method === "POST" && leadMatch) {
      const lead = visibleLead(me, leadMatch[1]!);
      const body = await readJson(req);
      switch (leadMatch[2]) {
        case "activity": {
          const type = body.type as ActivityType;
          if (!ACTIVITY_TYPES.includes(type)) throw new HttpError(400, "unknown activity type");
          const note = String(body.note ?? "").trim();
          if (!note) throw new HttpError(400, "write a short note");
          logFollowUp(store, lead.id, me, { type, note, next_follow_up_at: parseDate(body.next_follow_up_at) }, now());
          break;
        }
        case "status": {
          const status = body.status as LeadStatus;
          if (!PIPELINES[lead.kind].includes(status)) throw new HttpError(400, "not a stage for this lead");
          await changeStatus(store, lead.id, status, ctx.rules, { sendWebhook: ctx.sendWebhook, now });
          break;
        }
        case "owner": {
          if (!canReassign(me, lead)) throw new HttpError(403, "only leadership or the vertical head can reassign");
          const owner = config.members.find((m) => m.id === body.owner_id && m.active !== false);
          if (!owner) throw new HttpError(400, "unknown member");
          store.updateLead(lead.id, { owner_id: owner.id });
          for (const t of store.listTasks()) {
            if (t.lead_id === lead.id && !t.done) store.updateTask(t.id, { owner_id: owner.id });
          }
          break;
        }
        case "checklist": {
          const item = String(body.item ?? "");
          if (!lead.checklist || !Object.hasOwn(lead.checklist, item)) throw new HttpError(400, "unknown item");
          store.updateLead(lead.id, { checklist: { ...lead.checklist, [item]: body.done === true } });
          break;
        }
      }
      return { ok: true };
    }

    const taskMatch = /^\/api\/tasks\/([\w-]+)\/done$/.exec(path);
    if (req.method === "POST" && taskMatch) {
      await readJson(req);
      const task = store.listTasks().find((t) => t.id === taskMatch[1]);
      if (!task) throw new HttpError(404, "task not found");
      visibleLead(me, task.lead_id);
      store.updateTask(task.id, { done: true });
      return { ok: true };
    }

    throw new HttpError(404, "not found");
  }

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? "/").split("?")[0]!;
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    if (secureCookies) res.setHeader("Strict-Transport-Security", "max-age=31536000");
    try {
      // For the host's health checks. Says nothing about the data.
      if (req.method === "GET" && path === "/health") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
        return;
      }
      const file = req.method === "GET" && Object.hasOwn(STATIC, path) ? STATIC[path] : undefined;
      if (file) {
        res.writeHead(200, { "Content-Type": file[1] });
        res.end(readFileSync(new URL(`../web/${file[0]}`, import.meta.url)));
        return;
      }
      const result = await api(req, res, path);
      if (req.method === "POST") store.save?.();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) console.error(err);
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: status === 500 ? "something went wrong" : (err as Error).message }));
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const webhookUrl = process.env.ECELL_WEBHOOK_URL;
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "127.0.0.1";
  const trustProxy = process.env.ECELL_TRUST_PROXY === "1";
  // Anything reachable from outside this computer must be on HTTPS, so the cookie is marked Secure.
  const secureCookies = trustProxy || !["127.0.0.1", "localhost", "::1"].includes(host);
  const dataPath = process.env.ECELL_DATA ?? "data/db.json";
  const authPath = process.env.ECELL_AUTH ?? "data/auth.json";
  // Fail at start, not on the first save, if the data folder cannot be written.
  for (const dir of [dirname(dataPath), dirname(authPath)]) {
    mkdirSync(dir, { recursive: true });
    accessSync(dir, constants.W_OK);
  }
  const accounts = new Accounts(authPath);
  const app = createApp({
    store: new FileStore(dataPath),
    config: loadConfig(),
    enrichment: csvLookupProvider("org_lookup_csv", ORG_LOOKUP_CSV),
    rules: defaultRules(webhookUrl),
    sendWebhook: async (url, body) => {
      const { lead_id, score, rule } = body as { lead_id: string; score: number; rule: string };
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // `text` is what Slack-style incoming webhooks display.
        body: JSON.stringify({ text: `${rule} (score ${score})`, lead_id }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`webhook returned ${res.status}`);
    },
  }, { accounts, secureCookies, trustProxy });
  // Hosts stop a container with SIGTERM. Every change is already saved, so just stop taking requests.
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      app.close(() => process.exit(0));
      app.closeIdleConnections();
      setTimeout(() => process.exit(0), 5000).unref();
    });
  }
  app.listen(port, host, () => {
    console.log(`E-Cell CRM on http://${host}:${port}`);
    if (accounts.count() === 0) console.log('No sign-ins yet. Create them with "npm run password -- --all-new".');
  });
}
