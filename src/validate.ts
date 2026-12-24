import type { RawLead, ValidationResult, LeadSource, LeadKind } from "./types.js";
import { PIPELINES } from "./types.js";
import {
  FREE_EMAIL_DOMAINS,
  domainFromEmail,
  normalizeCompanyName,
  normalizeDomain,
  normalizeEmail,
  normalizeStage,
  normalizeTeamSize,
  titleCase,
} from "./normalize.js";

const SOURCES: ReadonlySet<LeadSource> = new Set(["web_form", "csv_import", "event", "referral"]);

export interface ValidateOptions {
  defaultSource?: LeadSource;
  collegeDomains?: string[];
}

/** True for the college domain and its subdomains, e.g. students.college.edu.in. */
export function isCollegeDomain(domain: string, collegeDomains: string[]): boolean {
  return collegeDomains.some((c) => domain === c.toLowerCase() || domain.endsWith(`.${c.toLowerCase()}`));
}

/**
 * Cleans one raw record and decides whether it can enter the pipeline.
 * Rules:
 *  - kind is startup (default), sponsor, or mentor
 *  - email must be syntactically valid (after trim and lowercase)
 *  - startups need a startup name or their own domain; sponsors need an organisation the same way;
 *    mentors are people, so they need only a name or an organisation
 *  - a free or college email domain is never an organisation's identity
 *  - source must be a known channel
 */
export function validateLead(raw: RawLead, options: ValidateOptions = {}): ValidationResult {
  const kind = (raw.kind?.trim().toLowerCase() || "startup") as LeadKind;
  if (!Object.hasOwn(PIPELINES, kind)) return { ok: false, reason: "invalid_kind" };

  const email = normalizeEmail(raw.email);
  if (!email) return { ok: false, reason: "invalid_email" };

  const collegeDomains = options.collegeDomains ?? [];
  const emailDomain = domainFromEmail(email);
  const college = isCollegeDomain(emailDomain, collegeDomains);
  const orgDomain =
    normalizeDomain(raw.website) ?? (FREE_EMAIL_DOMAINS.has(emailDomain) || college ? null : emailDomain);
  const orgName = normalizeCompanyName(raw.org_name);
  const hasIdentity = orgName || orgDomain || (kind === "mentor" && raw.first_name?.trim());
  if (!hasIdentity) return { ok: false, reason: "no_org_identity" };

  const declared = raw.source?.trim().toLowerCase() as LeadSource | undefined;
  if (declared && !SOURCES.has(declared)) return { ok: false, reason: "invalid_source" };

  return {
    ok: true,
    lead: {
      kind,
      email,
      first_name: titleCase(raw.first_name),
      last_name: titleCase(raw.last_name),
      title: raw.title?.trim() || null,
      org_name: raw.org_name?.trim() || null,
      org_domain: orgDomain,
      sector: raw.sector?.trim().toLowerCase() || null,
      city: raw.city?.trim() || null,
      stage: kind === "startup" ? normalizeStage(raw.stage) : null,
      team_size: kind === "startup" ? normalizeTeamSize(raw.team_size) : null,
      pitch: raw.pitch?.trim() || null,
      college_affiliated: college,
      source: declared || options.defaultSource || "web_form",
    },
  };
}
