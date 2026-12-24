import { ingestBatch } from "../src/ingest.js";
import { MemoryStore } from "../src/store.js";
import { generateLeads } from "../src/synthetic.js";

/*
 * Benchmark: same 500 synthetic leads, two paths.
 *  - Manual path: every raw record is reviewed by a person. Time per record is an ASSUMPTION (see MANUAL_MIN_PER_RECORD).
 *  - Automated path: measured wall-clock time of ingestion plus the count of records still needing review
 *    (quarantined rows). Duplicates and fixable fields are handled automatically.
 * Report results as simulated; the manual time is an assumption you should state in the README.
 */
const COUNT = 500;
const MANUAL_MIN_PER_RECORD = 3; // assumption: clean, dedupe, and assign by hand

const rows = generateLeads(COUNT, 42);

const manualMinutes = rows.length * MANUAL_MIN_PER_RECORD;
const manualReviewRecords = rows.length;

const store = new MemoryStore();
const start = performance.now();
const summary = ingestBatch(store, rows, { collegeDomains: ["college.edu.in"] });
const elapsedMs = performance.now() - start;

const automatedReviewRecords = summary.quarantined;

console.log(
  JSON.stringify(
    {
      dataset: { records: COUNT, seed: 42, simulated: true },
      manual: {
        minutes_per_record_assumed: MANUAL_MIN_PER_RECORD,
        total_minutes: manualMinutes,
        records_needing_review: manualReviewRecords,
      },
      automated: {
        total_ms_measured: Number(elapsedMs.toFixed(2)),
        records_needing_review: automatedReviewRecords,
        review_reasons: summary.quarantineReasons,
        inserted: summary.inserted,
        duplicates_merged: summary.duplicates,
      },
      reduction: {
        records_needing_review_pct: Number((((manualReviewRecords - automatedReviewRecords) / manualReviewRecords) * 100).toFixed(1)),
      },
    },
    null,
    2,
  ),
);
