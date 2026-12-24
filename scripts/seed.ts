import { existsSync, rmSync } from "node:fs";
import { loadConfig, defaultRules, ORG_LOOKUP_CSV } from "../src/config.js";
import { FileStore } from "../src/store.js";
import { generateLeads } from "../src/synthetic.js";
import { ingestBatch } from "../src/ingest.js";
import { csvLookupProvider } from "../src/enrichment.js";
import { runPipeline } from "../src/pipeline.js";
import { logFollowUp, changeStatus } from "../src/followups.js";
import { PIPELINES } from "../src/types.js";

/* Writes made-up demo data to data/db.json. Refuses to replace existing data unless --force is given. */
const path = process.env.ECELL_DATA ?? "data/db.json";
if (existsSync(path)) {
  if (!process.argv.includes("--force")) {
    console.error(`${path} already exists. Run "npm run seed -- --force" to replace it.`);
    process.exit(1);
  }
  rmSync(path);
}

const config = loadConfig();
const store = new FileStore(path);
const rules = defaultRules();
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();

let n = 0;
const rows = generateLeads(120, 42, { collegeDomain: config.collegeEmailDomains[0] });
// Spread arrival over the last two weeks so some leads are overdue and some are not.
const summary = ingestBatch(store, rows, {
  collegeDomains: config.collegeEmailDomains,
  now: () => ago((n++ * 37) % 336),
});
await runPipeline({ store, config, rules, enrichment: csvLookupProvider("org_lookup_csv", ORG_LOOKUP_CSV) });

// Move some leads along so the pipeline, follow-ups, and onboarding views have something to show.
for (const [i, lead] of store.listLeads().entries()) {
  if (i % 3 === 0) continue;
  const owner = config.members.find((m) => m.id === lead.owner_id)!;
  const next = new Date(Date.now() + ((i % 7) - 2) * 24 * 3600_000).toISOString();
  logFollowUp(store, lead.id, owner, { type: i % 2 ? "email" : "call", note: "Intro done (demo)", next_follow_up_at: next }, new Date(Math.min(Date.now(), Date.parse(lead.created_at) + ((i * 13) % 90) * 3600_000)).toISOString());
  const stages = PIPELINES[lead.kind];
  await changeStatus(store, lead.id, stages[1 + (i % (stages.length - 1))]!, rules, {});
}
store.save();
console.log(`Wrote demo data to ${path}:`, summary);
