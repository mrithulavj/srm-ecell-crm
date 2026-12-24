# SRM E-Cell CRM

A CRM for the SRM Entrepreneurship Cell: startup applications and onboarding, follow-ups with startups, sponsors and mentors, and a view for every committee role.

Built by **Mrithula Vijay** (Vice President) for SRM E-Cell.

> **About the data:** the real E-Cell data is confidential, so none of it is in this repository. Every lead, startup, sponsor, note and number you see is made-up demo data. Apart from the three office bearers below, team entries are demo placeholders.

![President's dashboard with demo data](docs/screenshots/dashboard.png)

## Committee

| Role | Name |
| --- | --- |
| President | Abhilash Patnaik |
| Vice President | Mrithula Vijay |
| General Secretary | Prasanth Gopalakrishnan |

The committee lives in [`config/ecell.json`](config/ecell.json), so a new tenure means editing one file.

![Team page](docs/screenshots/team.png)

## Features

| Area | What it does |
| --- | --- |
| Startup onboarding | Public application form, stages from new to onboarded, and a six-item checklist |
| Lead follow-up | Separate pipelines for startups, sponsors and mentors, contact history and next follow-up dates |
| Escalation | Overdue leads are marked as with the Vice President, then the President |
| Assignment | Each lead goes to its team, to whoever has the fewest open leads |
| Scoring | Explainable: every factor and its points are shown |
| Data quality | Cleaning, duplicate merging, and a quarantine where bad records can be fixed and replayed |
| Access | Personal sign-in; office bearers see everything, heads see their team, members see their own leads |
| Operations | CSV import, Slack-style webhook, daily backups, Docker deployment with HTTPS |

## Quick start

### In the browser (nothing to install)

On the GitHub page choose **Code → Codespaces → Create codespace on main**. When the terminal is ready:

```bash
npm run seed
```

```bash
npm run password -- --all-new
```

```bash
npm start
```

Open port 3000 from the **Ports** tab and sign in as `president`, `vp` or `gensec` with the temporary password printed above. Keep the port private, and stop the codespace when you are done.

### On your computer

Needs Node.js 20 or newer. Run `npm install`, then the three commands above, and open `http://127.0.0.1:3000`.

### On a server

See [DEPLOY.md](DEPLOY.md). Do not run `npm run seed` on a live site.

## Architecture

```mermaid
flowchart LR
  A[Apply form / manual entry / CSV] --> B[Validate]
  B -- bad record --> Q[Quarantine]
  B --> C[Deduplicate] --> D[Enrich] --> E[Score] --> F[Assign] --> G[Automate]
  G --> S[(JSON store)]
  S --> UI[Role-based web app]
```

TypeScript on Node's built-in HTTP server, with a plain HTML, CSS and JavaScript front end. No web framework and no external database.

## File structure

```text
.
├── config/
│   └── ecell.json          Committee, teams, college domain, follow-up deadlines
├── src/
│   ├── server.ts           HTTP API, static files, sign-in and permission checks
│   ├── auth.ts             Password hashing, sessions, rate limiting
│   ├── access.ts           Who can see and reassign which lead
│   ├── types.ts            Lead, member, stage and activity types
│   ├── config.ts           Loads the config; onboarding checklist and automation rules
│   ├── validate.ts         Raw record to clean lead, or a quarantine reason
│   ├── normalize.ts        Email, domain, name and stage normalisation
│   ├── dedupe.ts           Duplicate matching and fill-blanks merge
│   ├── ingest.ts           Validate, deduplicate, then insert, merge or quarantine
│   ├── enrichment.ts       Fills blank organisation fields from a lookup table
│   ├── scoring.ts          Explainable lead score
│   ├── routing.ts          Assignment and first-contact deadline
│   ├── followups.ts        Contact log, escalation and stage changes
│   ├── automation.ts       Rules engine with retries and a run log
│   ├── pipeline.ts         Enrich, score, assign, automate
│   ├── store.ts            Storage interface, in-memory and JSON file stores
│   ├── backup.ts           Dated daily backups
│   ├── csv.ts              CSV parsing and import mapping
│   └── synthetic.ts        Made-up demo data generator
├── web/
│   ├── index.html, app.js  The signed-in app
│   ├── apply.html, apply.js  Public startup application form
│   ├── styles.css
│   └── fonts/              Urbanist font (SIL Open Font License)
├── scripts/
│   ├── seed.ts             Loads demo data
│   ├── password.ts         Creates and resets sign-ins
│   ├── backup.ts           Runs backups
│   └── benchmark.ts        Simulated manual vs automated comparison
├── tests/                  Unit and server tests (Vitest)
├── db/schema.sql           Postgres schema for a future adapter (untested)
├── docs/screenshots/       Images used in this file
├── .devcontainer/          GitHub Codespaces setup
├── Dockerfile, compose.yaml  Container build; app, backups and HTTPS
└── DEPLOY.md               Hosting guide
```

## Commands

| Command | Purpose |
| --- | --- |
| `npm start` | Run the app |
| `npm run seed` | Load demo data (`-- --force` replaces existing data) |
| `npm run password -- <member-id>` | Create or reset a sign-in |
| `npm run backup` | Back up today's data |
| `npm test` | Run the tests |
| `npm run typecheck` | Type check |
| `npm run benchmark` | Simulated comparison |

## Design decisions

- **Quarantine, don't drop.** A rejected record keeps its raw data and a reason.
- **First write wins.** A duplicate fills blank fields and never overwrites.
- **Scores explain themselves.** Anyone can see why a lead ranked where it did.
- **A file, not a database.** Enough for one E-Cell on one server, behind a storage interface that allows a database later.

## Security

Passwords are stored as salted scrypt hashes, sessions are HttpOnly cookies, and sign-ins and applications are rate limited. Lead data, passwords and backups are excluded from Git. Member ids, the college email domain (currently a placeholder) and other settings are in `config/ecell.json`.

## Limitations

- No two-step sign-in or self-service password reset.
- `/apply` does not verify email addresses.
- Escalations are shown in the app; nobody is emailed.
- One email is one lead per type, so a founder's second startup merges into the first.
- The benchmark is simulated, and its 3 minutes per manual record is an assumption.
