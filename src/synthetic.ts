import type { RawLead } from "./types.js";

/** Small seeded PRNG (mulberry32) so every run produces the same messy dataset. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST = ["Aarav", "Diya", "Kabir", "Saanvi", "Ishaan", "Anika", "Vivaan", "Tara", "Reyansh", "Myra", "Advik", "Kiara", "Dhruv", "Navya"];
const LAST = ["Bose", "Kapoor", "Mehta", "Chatterjee", "Naidu", "Bhat", "Sethi", "Ghosh", "Malhotra", "Kulkarni"];
const STARTUPS = [
  ["CampusCart", "saas"], ["AgriSense", "agritech"], ["MediQueue", "healthtech"], ["SkillBridge", "edtech"],
  ["VoltLoop", "cleantech"], ["SplitMint", "fintech"], ["HostelHub", "saas"], ["ThreadCraft", "d2c"],
  ["RideShare Campus", "mobility"], ["NoteNest", "edtech"], ["FarmLink", "agritech"], ["PixelForge", "gaming"],
] as const;
const SPONSORS = [["PayNest", "paynest.in"], ["LearnLoop", "learnloop.in"], ["CloudKite", "cloudkite.io"], ["FreshCart", "freshcart.in"], ["GreenGrid", "greengrid.in"]] as const;
const SOURCES = ["web_form", "web_form", "csv_import", "event", "referral"];

export interface SyntheticOptions {
  collegeDomain?: string;
}

/**
 * Generates messy raw leads (mostly startups, plus sponsors and mentors): mixed case, extra spaces,
 * invalid emails, missing names, and repeat submissions of the same person. All of it is made up.
 */
export function generateLeads(count: number, seed = 42, options: SyntheticOptions = {}): RawLead[] {
  const rand = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
  const college = options.collegeDomain ?? "college.edu.in";
  const rows: RawLead[] = [];

  while (rows.length < count) {
    if (rand() < 0.08 && rows.length > 0) {
      const base = pick(rows);
      rows.push({ ...base, email: `  ${base.email?.toUpperCase()} ` });
      continue;
    }
    const first = pick(FIRST);
    const last = pick(LAST);
    const handle = `${first}.${last}`.toLowerCase();
    const person = { first_name: rand() < 0.3 ? first.toUpperCase() : first, last_name: last, source: pick(SOURCES) };
    const kindRoll = rand();

    if (kindRoll < 0.65) {
      // One person has one startup, so repeat submissions of the same email agree with each other.
      const [name, sector] = STARTUPS[(FIRST.indexOf(first) * LAST.length + LAST.indexOf(last)) % STARTUPS.length]!;
      const r = rand();
      rows.push({
        ...person,
        kind: "startup",
        email: r < 0.04 ? `${handle}@@gmail.com` : `${handle}@${r < 0.55 ? college : "gmail.com"}`,
        title: pick(["Founder", "Co-founder"]),
        org_name: rand() < 0.04 ? null : name,
        sector,
        stage: pick(["idea", "idea", "prototype", "prototype", "mvp", "revenue", ""]),
        team_size: pick(["1", "2", "3", "4", ""]),
        pitch: rand() < 0.6 ? `${name}: a ${sector} product built for students.` : null,
      });
    } else if (kindRoll < 0.85) {
      const [name, domain] = pick(SPONSORS);
      rows.push({
        ...person,
        kind: "sponsor",
        email: `${handle}@${domain}`,
        title: pick(["Marketing Manager", "Founder", "HR Executive", "Brand Lead", "Associate"]),
        org_name: name,
        website: rand() < 0.5 ? `https://www.${domain}` : null,
      });
    } else {
      rows.push({
        ...person,
        kind: "mentor",
        email: `${handle}@${rand() < 0.4 ? `alumni.${college}` : "gmail.com"}`,
        title: pick(["Founder", "Product Manager", "Investment Partner", "Engineer"]),
        sector: pick(STARTUPS)[1],
        city: pick(["Bengaluru", "Pune", "Mumbai", "Hyderabad", "Chennai"]),
      });
    }
  }
  return rows;
}
