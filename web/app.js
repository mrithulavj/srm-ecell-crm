const $ = (s, root = document) => root.querySelector(s);

/** Builds a DOM node. Text is always set as text, never parsed as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const ROLE = {
  president: "President", vice_president: "Vice President", general_secretary: "General Secretary",
  joint_secretary: "Joint Secretary", treasurer: "Treasurer", head: "Head", member: "Member",
};
const LEADERS = ["president", "vice_president", "general_secretary", "joint_secretary", "treasurer"];
const label = (s) => String(s ?? "").replace(/_/g, " ");
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

let config;
let state;
let tab = "Dashboard";
let kind = "startup";

const member = (id) => config.members.find((m) => m.id === id);
const roleText = (m) => (m.vertical ? `${ROLE[m.role]}, ${config.verticals[m.vertical]}` : ROLE[m.role]);
const leadName = (l) => l.org_name || [l.first_name, l.last_name].filter(Boolean).join(" ") || l.email;
const isLate = (l) => l.escalation !== "none";
const isLeader = () => LEADERS.includes(state.me.role);

async function request(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  // An expired or reset session goes back to the sign-in screen.
  if (res.status === 401 && path !== "/api/login") showLogin();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function say(text) {
  const box = $("#message");
  box.textContent = text;
  box.hidden = !text;
}

async function load() {
  state = await request("/api/state");
  render();
}

/** Sends a change, reloads, and keeps the open lead on screen. */
async function act(path, body, done) {
  try {
    const result = await request(path, body);
    await load();
    say(done ? done(result) : "");
    return true;
  } catch (err) {
    say(err.message);
    if (state) alert(err.message);
    return false;
  }
}

const badges = (l) => [
  l.score >= config.sla.hotScore && el("span", { className: "tag hot" }, "Hot"),
  isLate(l) && el("span", { className: "tag late" }, `Overdue · with ${ROLE[l.escalation]}`),
];

const SVG = "http://www.w3.org/2000/svg";
/** Like el(), for SVG. */
function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children.flat(Infinity).filter(Boolean));
  return node;
}

const ICONS = {
  Dashboard: "M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z",
  Pipeline: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z",
  Onboarding: "M9 4h6v3H9zM7 5H5v15h14V5h-2M9 13l2 2 4-4",
  Team: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 14c2 1 3 3 3 5",
  "Add lead": "M12 5v14M5 12h14",
  Quarantine: "M12 3l9 17H3zM12 10v4M12 17v.5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-5-5",
  date: "M5 6h14v14H5zM5 10h14M9 3v5M15 3v5",
  chat: "M5 5h14v11H10l-5 4z",
};
const icon = (name) => svg("svg", { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" }, svg("path", { d: ICONS[name] }));

const fullName = (l) => [l.first_name, l.last_name].filter(Boolean).join(" ");
function avatar(m) {
  const colour = config.members.indexOf(m) % 6;
  const initials = (m?.name ?? "?").split(/\s+/).filter((w) => w !== "Demo").map((w) => w[0]).slice(0, 2).join("");
  return el("span", { className: `avatar av${colour}`, "aria-hidden": "true" }, initials);
}
const personRow = (m, text) => el("div", { className: "who-row" }, avatar(m), el("div", {}, m.name, el("div", { className: "muted" }, text)));

const byDue = (a, b) => (a.due_at ?? "9").localeCompare(b.due_at ?? "9");
const SORTS = {
  score: ["Sort: top score", (a, b) => (b.score ?? 0) - (a.score ?? 0)],
  due: ["Sort: due first", byDue],
  newest: ["Sort: newest", (a, b) => b.created_at.localeCompare(a.created_at)],
  name: ["Sort: name", (a, b) => leadName(a).localeCompare(leadName(b))],
};
const FILTERS = {
  all: ["All leads", () => true],
  mine: ["My leads", (l) => l.owner_id === state.me.id],
  hot: ["Hot", (l) => l.score >= config.sla.hotScore],
  late: ["Overdue", isLate],
};
let query = "";
let sortBy = "score";
let filterBy = "all";
let picked;

/** Leads of one kind after search, filter, and sort. */
function shown(forKind) {
  const q = query.trim().toLowerCase();
  return state.leads
    .filter((l) => l.kind === forKind && FILTERS[filterBy][1](l))
    .filter((l) => !q || [l.org_name, fullName(l), l.email, l.sector, l.city].some((v) => v?.toLowerCase().includes(q)))
    .sort(SORTS[sortBy][1]);
}

/** The most urgent hot, overdue lead: highlighted in the sidebar and on the board. */
const topPriority = () =>
  state.leads.filter((l) => isLate(l) && l.score >= config.sla.hotScore).sort((a, b) => b.score - a.score || byDue(a, b))[0];

function leadCard(l, focusId) {
  const owner = member(l.owner_id);
  const contacts = state.activities.filter((a) => a.lead_id === l.id).length;
  const description = l.pitch || [l.sector, l.kind, l.stage && `at ${l.stage} stage`].filter(Boolean).join(" ") + ".";
  const due = l.due_at;
  return el("article", { className: l.id === focusId ? "lead focus" : "lead" },
    el("div", { className: "tags" },
      l.status === "new" && el("span", { className: "tag new" }, "New lead"),
      badges(l)),
    el("button", { className: "link", onclick: () => openLead(l.id) }, leadName(l)),
    el("p", { className: "desc" }, description),
    owner ? personRow(owner, roleText(owner)) : null,
    el("div", { className: "foot" },
      el("span", { title: due ? "Next due" : "Added" }, icon("date"), new Date(due ?? l.created_at).toLocaleDateString([], { day: "numeric", month: "short" })),
      el("span", { title: "Contacts logged" }, icon("chat"), String(contacts)),
      el("span", { title: "Score" }, `Score ${l.score ?? "—"}`)));
}

function board(forKind, stages, limit) {
  const leads = shown(forKind);
  const focusId = topPriority()?.id;
  return el("div", { className: "board" }, stages.map((status) => {
    const inStage = leads.filter((l) => l.status === status);
    return el("div", { className: "column" },
      el("div", { className: "column-head" }, el("h2", {}, label(status)), el("span", { className: "bubble" }, String(inStage.length))),
      inStage.slice(0, limit).map((l) => leadCard(l, focusId)),
      inStage.length > limit ? el("button", { className: "chip", onclick: () => go("Pipeline") }, `${inStage.length - limit} more`) : null);
  }));
}

const kindPills = () => el("div", { className: "tags" }, Object.keys(config.pipelines).map((k) =>
  el("button", { className: "chip", "aria-pressed": String(k === kind), onclick: () => { kind = k; renderView(); } }, `${k[0].toUpperCase()}${k.slice(1)}s`)));

const DAYS = 14;
/** Local calendar days, oldest first, ending today. */
const lastDays = () => Array.from({ length: DAYS }, (_, i) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (DAYS - 1 - i));
  return d;
});
const sameDay = (iso, day) => new Date(iso).toDateString() === day.toDateString();
const shortDay = (d) => d.toLocaleDateString([], { day: "numeric", month: "short" });

/** Stacked area of new leads per day, one band per kind, with a hover crosshair and a table view. */
function newLeadsCard() {
  const days = lastDays();
  const kinds = Object.keys(config.pipelines);
  const names = kinds.map((k) => `${k[0].toUpperCase()}${k.slice(1)}s`);
  const counts = days.map((d) => kinds.map((k) => state.leads.filter((l) => l.kind === k && sameDay(l.created_at, d)).length));
  const max = Math.max(4, Math.ceil(Math.max(...counts.map((c) => c.reduce((a, b) => a + b, 0))) / 4) * 4);
  const [W, H, left, bottom] = [420, 190, 26, 20];
  const x = (i) => left + (i * (W - left - 8)) / (DAYS - 1);
  const y = (v) => 8 + (H - bottom - 8) * (1 - v / max);
  const stack = (i, upTo) => counts[i].slice(0, upTo).reduce((a, b) => a + b, 0);
  const areas = kinds.map((_, k) => {
    const top = days.map((__, i) => `${x(i)},${y(stack(i, k + 1))}`);
    const base = days.map((__, i) => `${x(i)},${y(stack(i, k))}`).reverse();
    return svg("polygon", { points: [...top, ...base].join(" "), class: `area s${k}` });
  });
  const cross = svg("line", { y1: 8, y2: H - bottom, class: "cross", visibility: "hidden" });
  const tip = el("div", { className: "tooltip", hidden: true });
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `New leads per day over the last ${DAYS} days` },
    [0, max / 2, max].map((v) => [svg("line", { x1: left, x2: W - 8, y1: y(v), y2: y(v), class: "grid-line" }), svg("text", { x: 0, y: y(v) + 4 }, String(v))]),
    areas, cross,
    [0, 4, 9, 13].map((i) => svg("text", { x: x(i), y: H - 5, "text-anchor": i === 0 ? "start" : i === 13 ? "end" : "middle" }, shortDay(days[i]))));
  const chart = el("div", { className: "chart" }, root, tip);
  root.addEventListener("pointermove", (e) => {
    const box = root.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(DAYS - 1, Math.round(((at - left) / (W - left - 8)) * (DAYS - 1))));
    cross.setAttribute("x1", x(i));
    cross.setAttribute("x2", x(i));
    cross.setAttribute("visibility", "visible");
    tip.replaceChildren(el("div", {}, shortDay(days[i])),
      ...names.map((n, k) => el("div", {}, el("span", { className: `key k${k}` }), `${n}: ${counts[i][k]}`)));
    tip.style.left = `${Math.max(15, Math.min(85, (x(i) / W) * 100))}%`;
    tip.hidden = false;
  });
  root.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });
  return el("section", { className: "card" }, el("h2", {}, "New leads"),
    el("div", { className: "legend" }, names.map((n, k) => el("span", {}, el("span", { className: `key k${k}` }), n))),
    chart,
    el("details", {}, el("summary", {}, "Table"), el("table", {},
      el("tr", {}, ["Day", ...names].map((h) => el("th", {}, h))),
      days.map((d, i) => el("tr", {}, el("td", {}, shortDay(d)), counts[i].map((c) => el("td", {}, String(c))))))));
}

/** Contacts logged, by day and four-hour slot. */
function activityCard() {
  const days = lastDays();
  const slots = ["12 am", "4 am", "8 am", "12 pm", "4 pm", "8 pm"];
  const grid = slots.map((_, s) => days.map((d) => state.activities.filter((a) => sameDay(a.at, d) && Math.floor(new Date(a.at).getHours() / 4) === s).length));
  const max = Math.max(1, ...grid.flat());
  const level = (n) => (n === 0 ? 0 : Math.ceil((n / max) * 4));
  const [cell, left] = [24, 40];
  return el("section", { className: "card heat" }, el("h2", {}, "Activity"), el("p", { className: "muted" }, "Contacts logged, last 14 days"),
    svg("svg", { viewBox: `0 0 ${left + DAYS * cell} ${slots.length * cell + 20}`, role: "img", "aria-label": "Contacts logged by day and time" },
      slots.map((name, s) => svg("text", { x: 0, y: s * cell + 15 }, name)),
      grid.map((row, s) => row.map((n, i) => svg("rect", { x: left + i * cell, y: s * cell, width: cell - 3, height: cell - 3, rx: 5, class: `q${level(n)}` },
        svg("title", {}, `${shortDay(days[i])}, from ${slots[s]}: ${n}`)))),
      days.map((d, i) => svg("text", { x: left + i * cell + (cell - 3) / 2, y: slots.length * cell + 14, "text-anchor": "middle" }, String(d.getDate())))),
    el("div", { className: "legend" }, "Fewer", [0, 1, 2, 3, 4].map((q) => el("i", { className: `sq q${q}` })), el("span", {}, `More (up to ${max})`)));
}

function leadTable(leads, empty) {
  if (!leads.length) return el("p", { className: "muted" }, empty);
  return el("div", { className: "scroll" }, el("table", {},
    el("tr", {}, ...["Lead", "Type", "Stage", "Owner", "Due", "Score"].map((h) => el("th", {}, h))),
    leads.map((l) => el("tr", {},
      el("td", {}, el("button", { className: "link", onclick: () => openLead(l.id) }, leadName(l)), " ", badges(l),
        l.org_name ? el("div", { className: "muted" }, fullName(l)) : null),
      el("td", {}, l.kind),
      el("td", {}, label(l.status)),
      el("td", {}, member(l.owner_id)?.name ?? "—"),
      el("td", {}, when(l.due_at)),
      el("td", {}, String(l.score ?? "—")),
    ))));
}

const tile = (title, value, note, warn) => el("div", { className: "card tile" }, el("h2", {}, title),
  el("div", { className: "value" }, el("b", {}, String(value)), note ? el("span", { className: warn ? "pill warn" : "pill" }, note) : null));

const views = {
  Dashboard() {
    const weekAgo = Date.now() - 7 * 86400_000;
    const startups = state.leads.filter((l) => l.kind === "startup");
    const onboarded = startups.filter((l) => l.status === "onboarded").length;
    const late = state.leads.filter(isLate).sort(byDue);
    const tasks = state.tasks.filter((t) => !t.done);
    const mine = tasks.filter((t) => t.owner_id === state.me.id);
    return [
      el("div", { className: "top-grid" }, newLeadsCard(), activityCard(),
        el("div", { className: "tiles" },
          tile("New this week", state.leads.filter((l) => Date.parse(l.created_at) > weekAgo).length, `${tasks.length} open tasks`),
          tile("Startups onboarded", onboarded, `of ${startups.length}`),
          tile("Overdue", late.length, `${late.filter((l) => l.score >= config.sla.hotScore).length} hot`, true))),
      kindPills(),
      board(kind, config.pipelines[kind].filter((s) => !["rejected", "declined"].includes(s)).slice(0, 4), 2),
      mine.length ? el("section", { className: "card" }, el("h2", {}, "My tasks"), mine.slice(0, 10).map((t) => {
        const lead = state.leads.find((l) => l.id === t.lead_id);
        return el("div", { className: "check" },
          el("input", { type: "checkbox", "aria-label": `Done: ${t.title}`, onchange: () => act(`/api/tasks/${t.id}/done`, {}) }),
          el("button", { className: "link", onclick: () => openLead(t.lead_id) }, lead ? leadName(lead) : "Lead"),
          el("span", {}, `${t.title} · due ${when(t.due_at)}`));
      })) : null,
      el("section", { className: "card" }, el("h2", {}, "Needs attention"), leadTable(late.slice(0, 10), "Nothing is overdue.")),
    ];
  },

  Pipeline() {
    return [kindPills(), board(kind, config.pipelines[kind], Infinity)];
  },

  Onboarding() {
    const startups = shown("startup").filter((l) => l.status === "onboarded" && l.checklist);
    if (!startups.length) return [el("section", { className: "card" }, el("h2", {}, "Onboarding"), el("p", { className: "muted" }, "Move a startup to “onboarded” to start its checklist."))];
    const current = startups.find((l) => l.id === picked) ?? startups[0];
    const total = Object.keys(config.onboardingItems).length;
    const done = (l) => Object.values(l.checklist).filter(Boolean).length;
    return [
      el("div", { className: "top-grid" },
        tile("Onboarded", startups.length, null),
        tile("Checklists complete", startups.filter((l) => done(l) === total).length, `of ${startups.length}`),
        tile("Items pending", startups.reduce((n, l) => n + total - done(l), 0), null)),
      el("div", { className: "ink-panel" },
        el("div", { className: "rows" }, el("h2", {}, "Startups"), startups.map((l) =>
          el("button", { className: "row-item", "aria-pressed": String(l.id === current.id), onclick: () => { picked = l.id; renderView(); } },
            el("span", { className: "avatar av1", "aria-hidden": "true" }, leadName(l).slice(0, 2)),
            el("span", {}, leadName(l), el("br"), el("small", {}, fullName(l))), el("b", {}, `${done(l)}/${total}`)))),
        el("div", { className: "detail" },
          el("div", { className: "head" }, el("div", {}, el("p", { className: "muted" }, "Onboarding checklist"), el("h2", {}, leadName(current))),
            el("button", { className: "btn lime", onclick: () => openLead(current.id) }, "Open lead")),
          el("progress", { max: total, value: done(current), "aria-label": `${done(current)} of ${total} done` }),
          el("div", { className: "steps" }, Object.entries(current.checklist).map(([item, ok]) =>
            el("label", { className: ok ? "step done" : "step" },
              el("input", { type: "checkbox", checked: ok, onchange: (e) => act(`/api/leads/${current.id}/checklist`, { item, done: e.target.checked }) }),
              config.onboardingItems[item]))),
          el("p", { className: "muted" }, `${fullName(current)} · ${current.email} · owner: ${member(current.owner_id)?.name ?? "—"}`))),
    ];
  },

  Team() {
    const open = (id) => state.leads.filter((l) => l.owner_id === id && l.due_at).length;
    const person = (m, top) => el("div", { className: top ? "person top" : "person" }, avatar(m),
      el("strong", {}, m.name), el("div", { className: "muted" }, ROLE[m.role]),
      isLeader() ? el("div", { className: "muted" }, `${open(m.id)} with a due date`) : null);
    const by = (...roles) => config.members.filter((m) => roles.includes(m.role));
    return [
      el("section", { className: "card tree" },
        el("h2", {}, `${config.name} core committee`),
        el("div", { className: "people" }, by("president").map((m) => person(m, true))),
        el("div", { className: "people" }, by("vice_president").map((m) => person(m, true))),
        el("h3", {}, "Secretariat"),
        el("div", { className: "people" }, by("general_secretary", "joint_secretary", "treasurer").map((m) => person(m)))),
      el("div", { className: "teams" },
        Object.entries(config.verticals).map(([key, name]) => el("section", { className: "card tree" },
          el("h3", {}, name),
          config.members.filter((m) => m.vertical === key).map((m) => person(m))))),
    ];
  },

  "Add lead"() {
    const field = (name, text, type = "text", extra = {}) => el("label", {}, text, el("input", { name, type, ...extra }));
    const select = (name, text, options) => el("label", {}, text,
      el("select", { name }, options.map((o) => el("option", { value: o }, label(o) || "—"))));
    const outcome = (r) => r.outcome === "inserted" ? "Lead added and assigned."
      : r.outcome === "duplicate" ? "Already on record: blank fields were filled in."
      : `Held in quarantine: ${label(r.reason)}.`;
    const form = el("form", { className: "grid", onsubmit: async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target));
      await act("/api/leads", data, outcome);
    } },
      select("kind", "Type", ["startup", "sponsor", "mentor"]),
      field("first_name", "First name"), field("last_name", "Last name"),
      field("email", "Email", "email", { required: true }),
      field("org_name", "Startup / organisation"), field("title", "Their role"),
      field("website", "Website"), field("sector", "Sector"), field("city", "City"),
      select("stage", "Startup stage", ["", "idea", "prototype", "mvp", "revenue"]),
      field("team_size", "Team size", "number", { min: 1 }),
      select("source", "Came from", ["referral", "event", "web_form", "csv_import"]),
      el("label", { className: "wide" }, "Pitch / notes", el("textarea", { name: "pitch", rows: 3 })),
      el("button", { className: "btn" }, "Add lead"));
    const file = el("input", { type: "file", accept: ".csv,text/csv", onchange: async (e) => {
      const chosen = e.target.files[0];
      if (!chosen) return;
      await act("/api/import", { csv: await chosen.text() },
        (s) => `Imported ${s.inserted}, merged ${s.duplicates} duplicates, quarantined ${s.quarantined}.`);
    } });
    return [
      el("section", { className: "card" }, el("h2", {}, "New lead"), form,
        el("p", { className: "muted" }, "Startups can also apply themselves at ", el("a", { href: "/apply", target: "_blank" }, "/apply"), ".")),
      isLeader() || state.me.role === "head"
        ? el("section", { className: "card" }, el("h2", {}, "Import a CSV (e.g. a Google Form export)"), file,
            el("p", { className: "muted" }, "Header row: kind, email, first_name, last_name, title, org_name, website, sector, city, stage, team_size, pitch, source"))
        : null,
    ];
  },

  Quarantine() {
    return [el("section", { className: "card" }, el("h2", {}, "Held records: fix and replay"),
      state.quarantine.length
        ? el("table", {},
            el("tr", {}, ...["Problem", "Record", "Email", "Startup / organisation", ""].map((h) => el("th", {}, h))),
            state.quarantine.map((q) => {
              const email = el("input", { value: q.raw.email ?? "", "aria-label": "Email" });
              const org = el("input", { value: q.raw.org_name ?? "", "aria-label": "Organisation" });
              return el("tr", {},
                el("td", {}, label(q.reason)),
                el("td", {}, `${q.raw.first_name ?? ""} ${q.raw.last_name ?? ""} (${q.raw.kind ?? "startup"})`),
                el("td", {}, email), el("td", {}, org),
                el("td", {}, el("button", { className: "btn", onclick: () =>
                  act(`/api/quarantine/${q.id}/replay`, {
                    email: email.value, org_name: org.value,
                    ...(q.reason === "invalid_source" && { source: "csv_import" }),
                    ...(q.reason === "invalid_kind" && { kind: "startup" }),
                  },
                    (r) => r.outcome === "quarantined" ? `Still held: ${label(r.reason)}.` : "Record recovered.") }, "Replay")));
            }))
        : el("p", { className: "muted" }, "Nothing is held."))];
  },
};

function openLead(id) {
  const drawer = $("#drawer");
  drawer.dataset.lead = id;
  drawLead();
  if (!drawer.open) drawer.showModal();
}

function drawLead() {
  const drawer = $("#drawer");
  const lead = state.leads.find((l) => l.id === drawer.dataset.lead);
  if (!lead) return drawer.close();

  const note = el("textarea", { rows: 2, placeholder: "What happened?", "aria-label": "Note" });
  const type = el("select", { "aria-label": "Activity type" }, ["call", "email", "meeting", "message", "note"].map((t) => el("option", { value: t }, t)));
  const next = el("input", { type: "datetime-local", "aria-label": "Next follow-up" });
  const canReassign = isLeader() || (state.me.role === "head" && state.me.vertical === { startup: "startups", sponsor: "sponsorship", mentor: "mentorship" }[lead.kind]);
  const facts = [
    ["Contact", `${lead.first_name ?? ""} ${lead.last_name ?? ""} ${lead.title ? `· ${lead.title}` : ""}`],
    ["Email", lead.email], ["Sector", lead.sector], ["City", lead.city], ["Stage", lead.stage],
    ["Team size", lead.team_size], ["College", lead.college_affiliated ? "Yes" : null], ["Website", lead.org_domain],
    ["Pitch", lead.pitch], ["Due", lead.due_at && when(lead.due_at)],
  ].filter(([, v]) => v);
  const history = state.activities.filter((a) => a.lead_id === lead.id).reverse();

  const parts = [
    el("div", { className: "head" },
      el("div", {}, el("h2", {}, leadName(lead)), el("div", { className: "tags" }, badges(lead))),
      el("button", { className: "chip", onclick: () => drawer.close() }, "Close")),
    el("table", {}, facts.map(([k, v]) => el("tr", {}, el("th", {}, k), el("td", {}, String(v))))),
    el("p", {}, `Score ${lead.score}: `, el("span", { className: "muted" },
      Object.entries(lead.score_reasons ?? {}).map(([k, v]) => `${label(k)} +${v}`).join(", "))),
    el("p", {}, "Stage ",
      el("select", { onchange: (e) => act(`/api/leads/${lead.id}/status`, { status: e.target.value }) },
        config.pipelines[lead.kind].map((s) => el("option", { value: s, selected: s === lead.status }, label(s)))),
      " Owner ",
      el("select", { disabled: !canReassign, onchange: (e) => act(`/api/leads/${lead.id}/owner`, { owner_id: e.target.value }) },
        config.members.map((m) => el("option", { value: m.id, selected: m.id === lead.owner_id }, `${m.name} (${roleText(m)})`)))),
    lead.checklist && el("div", {}, el("h3", {}, "Onboarding checklist"),
      Object.entries(lead.checklist).map(([item, done]) => el("label", { className: "check" },
        el("input", { type: "checkbox", checked: done, onchange: (e) => act(`/api/leads/${lead.id}/checklist`, { item, done: e.target.checked }) }),
        config.onboardingItems[item]))),
    el("h3", {}, "Log a follow-up"),
    el("form", { className: "grid", onsubmit: (e) => {
      e.preventDefault();
      act(`/api/leads/${lead.id}/activity`, {
        type: type.value, note: note.value,
        next_follow_up_at: next.value ? new Date(next.value).toISOString() : null,
      });
    } },
      el("label", {}, "Type", type), el("label", {}, "Next follow-up", next),
      el("label", { className: "wide" }, "Note", note), el("button", { className: "btn" }, "Save")),
    el("h3", {}, "History"),
    history.length
      ? history.map((a) => el("p", {}, el("span", { className: "muted" }, `${when(a.at)} · ${member(a.member_id)?.name ?? a.member_id} · ${a.type}`), el("br"), a.note))
      : el("p", { className: "muted" }, "No contact yet."),
  ];
  // replaceChildren is native: it would print arrays and null as text, so flatten and filter first.
  drawer.replaceChildren(...parts.flat().filter(Boolean));
}

const pages = () => Object.keys(views).filter((n) => n !== "Quarantine" || isLeader());

function go(name) {
  tab = name;
  say("");
  render();
}

function renderView() {
  $("#view").replaceChildren(...views[tab]().filter(Boolean));
}

function renderToolbar() {
  const select = (value, options, set, name) => el("select", { "aria-label": name, onchange: (e) => { set(e.target.value); renderView(); } },
    Object.entries(options).map(([k, [text]]) => el("option", { value: k, selected: k === value }, text)));
  $("#toolbar").replaceChildren(
    el("div", { className: "search" }, icon("search"), el("input", {
      type: "search", placeholder: "Search startups, people, sectors", "aria-label": "Search leads", value: query,
      oninput: (e) => {
        query = e.target.value;
        // Search results live on the board, so typing anywhere else goes there.
        if (tab !== "Pipeline" && tab !== "Onboarding") go("Pipeline"), $(".search input").focus();
        else renderView();
      },
    })),
    select(sortBy, SORTS, (v) => (sortBy = v), "Sort by"),
    select(filterBy, FILTERS, (v) => (filterBy = v), "Filter"),
    el("button", { className: "btn", onclick: () => go("Add lead") }, "+ Add lead"));
}

function renderSide() {
  $("#tabs").replaceChildren(...pages().map((n) => el("button", { "aria-current": n === tab ? "page" : "false", onclick: () => go(n) },
    icon(n), n, n === "Quarantine" && state.quarantine.length ? el("span", { className: "count" }, String(state.quarantine.length)) : null)));
  const core = config.members.filter((m) => ["president", "vice_president", "general_secretary"].includes(m.role));
  $("#members").replaceChildren(el("h2", {}, "Members"), ...core.map((m) => personRow(m, ROLE[m.role])),
    el("button", { className: "chip", onclick: () => go("Team") }, `All ${config.members.length} members`));
  const top = topPriority();
  $("#priority").replaceChildren(...(top ? [el("div", { className: "priority" }, el("h2", {}, "Priority lead"),
    el("p", {}, `${leadName(top)} is hot (score ${top.score}) and overdue since ${when(top.due_at)}.`),
    el("button", { onclick: () => openLead(top.id) }, "Follow up"))] : []));
}

function render() {
  if (!pages().includes(tab)) tab = "Dashboard";
  renderSide();
  // Rebuilding the toolbar while someone types would lose their cursor.
  if (!$("#toolbar .search")) renderToolbar();
  renderView();
  if ($("#drawer").open) drawLead();
}

/** Replaces the whole app with a small form, so no lead data stays on screen. */
function showAuth(title, fields, button, submit, extra) {
  $("#drawer").close();
  $("#drawer").replaceChildren();
  for (const id of ["#tabs", "#members", "#priority", "#toolbar"]) $(id).replaceChildren();
  document.body.classList.add("signed-out");
  $("#who").hidden = true;
  say("");
  const inputs = fields.map(([name, text, type, autocomplete]) =>
    [name, text, el("input", { name, type, autocomplete, required: true })]);
  $("#view").replaceChildren(el("section", { className: "card auth" }, el("h2", {}, title),
    el("form", { onsubmit: async (e) => {
      e.preventDefault();
      try {
        await submit(Object.fromEntries(new FormData(e.target)));
      } catch (err) {
        say(err.message);
      }
    } },
      inputs.map(([, text, input]) => el("label", {}, text, input)),
      el("button", { className: "btn" }, button)),
    extra ?? null));
}

function showLogin() {
  state = undefined;
  showAuth("Sign in", [["username", "Username", "text", "username"], ["password", "Password", "password", "current-password"]],
    "Sign in", async (data) => { await request("/api/login", data); await start(); },
    el("p", { className: "muted" }, "No account or forgot your password? Ask your tech head. Founders apply at ", el("a", { href: "/apply" }, "/apply"), "."));
}

function showPasswordChange(forced) {
  showAuth(forced ? "Choose your own password" : "Change password",
    [["current", forced ? "Temporary password" : "Current password", "password", "current-password"],
      ["next", "New password (at least 10 characters)", "password", "new-password"],
      ["again", "New password again", "password", "new-password"]],
    "Save password",
    async ({ current, next, again }) => {
      if (next !== again) throw new Error("The two new passwords do not match.");
      await request("/api/password", { current, next });
      await start();
      say("Password changed.");
    },
    forced ? null : el("button", { className: "link", onclick: () => { say(""); document.body.classList.remove("signed-out"); $("#who").hidden = false; render(); } }, "Cancel"));
}

async function start() {
  const me = await request("/api/me");
  if (me.mustChangePassword) return showPasswordChange(true);
  config = await request("/api/config");
  document.title = `${config.name} CRM`;
  $("#title").textContent = `${config.name} CRM`;
  $("#subtitle").textContent = `${config.college} · startups, sponsors, mentors`;
  const mine = member(me.id);
  $("#me").textContent = `${mine.name} (${roleText(mine)})`;
  $("#who").hidden = false;
  document.body.classList.remove("signed-out");
  tab = "Dashboard";
  query = "";
  filterBy = "all";
  say("");
  await load();
}

$("#change").addEventListener("click", () => showPasswordChange(false));
$("#logout").addEventListener("click", async () => {
  await request("/api/logout", {});
  // A full reload drops everything the previous person saw.
  location.reload();
});

// Not signed in: request() has already shown the sign-in screen.
await start().catch((err) => {
  if (err.message !== "please sign in") say(err.message);
});
