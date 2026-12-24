import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import type {
  Lead,
  RawLead,
  QuarantineReason,
  QuarantineEntry,
  Task,
  Activity,
  EnrichmentRecord,
  RunRecord,
} from "./types.js";

/**
 * Storage port. MemoryStore backs tests; FileStore backs the app.
 * A Postgres adapter implementing this same interface would target db/schema.sql.
 */
export interface LeadStore {
  listLeads(): Lead[];
  getLead(id: string): Lead | undefined;
  insertLead(lead: Lead): void;
  updateLead(id: string, patch: Partial<Lead>): void;
  quarantine(raw: RawLead, reason: QuarantineReason): void;
  listQuarantine(): QuarantineEntry[];
  removeQuarantine(id: string): void;
  logActivity(activity: Activity): void;
  listActivities(leadId?: string): Activity[];
  logEnrichment(rec: EnrichmentRecord): void;
  listEnrichment(): EnrichmentRecord[];
  logRun(rec: RunRecord): void;
  listRuns(): RunRecord[];
  addTask(task: Task): void;
  updateTask(id: string, patch: Partial<Task>): void;
  listTasks(): Task[];
}

interface Snapshot {
  leads: Lead[];
  quarantined: QuarantineEntry[];
  activities: Activity[];
  enrichment: EnrichmentRecord[];
  runs: RunRecord[];
  tasks: Task[];
}

export class MemoryStore implements LeadStore {
  protected leads = new Map<string, Lead>();
  protected quarantined: QuarantineEntry[] = [];
  protected activities: Activity[] = [];
  protected enrichment: EnrichmentRecord[] = [];
  protected runs: RunRecord[] = [];
  protected tasks: Task[] = [];

  listLeads(): Lead[] {
    return [...this.leads.values()];
  }

  getLead(id: string): Lead | undefined {
    return this.leads.get(id);
  }

  insertLead(lead: Lead): void {
    this.leads.set(lead.id, lead);
  }

  updateLead(id: string, patch: Partial<Lead>): void {
    const current = this.leads.get(id);
    if (!current) throw new Error(`lead not found: ${id}`);
    this.leads.set(id, { ...current, ...patch });
  }

  quarantine(raw: RawLead, reason: QuarantineReason): void {
    this.quarantined.push({ id: randomUUID(), raw, reason });
  }

  listQuarantine(): QuarantineEntry[] {
    return [...this.quarantined];
  }

  removeQuarantine(id: string): void {
    this.quarantined = this.quarantined.filter((q) => q.id !== id);
  }

  logActivity(activity: Activity): void {
    this.activities.push(activity);
  }

  listActivities(leadId?: string): Activity[] {
    return this.activities.filter((a) => !leadId || a.lead_id === leadId);
  }

  logEnrichment(rec: EnrichmentRecord): void {
    this.enrichment.push(rec);
  }

  listEnrichment(): EnrichmentRecord[] {
    return [...this.enrichment];
  }

  logRun(rec: RunRecord): void {
    this.runs.push(rec);
  }

  listRuns(): RunRecord[] {
    return [...this.runs];
  }

  addTask(task: Task): void {
    this.tasks.push(task);
  }

  updateTask(id: string, patch: Partial<Task>): void {
    this.tasks = this.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
  }

  listTasks(): Task[] {
    return [...this.tasks];
  }
}

/**
 * MemoryStore persisted to one JSON file. Call save() after a change.
 * Good for one E-Cell running one server process; not for several servers at once.
 */
export class FileStore extends MemoryStore {
  constructor(private path: string) {
    super();
    if (!existsSync(path)) return;
    // A corrupt file throws here on purpose, so it is never silently replaced by an empty one.
    const data = JSON.parse(readFileSync(path, "utf8")) as Snapshot;
    this.leads = new Map(data.leads.map((l) => [l.id, l]));
    this.quarantined = data.quarantined;
    this.activities = data.activities;
    this.enrichment = data.enrichment;
    this.runs = data.runs;
    this.tasks = data.tasks;
  }

  save(): void {
    const data: Snapshot = {
      leads: this.listLeads(),
      quarantined: this.quarantined,
      activities: this.activities,
      enrichment: this.enrichment,
      runs: this.runs,
      tasks: this.tasks,
    };
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, this.path);
  }
}
