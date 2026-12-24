const $ = (s, root = document) => root.querySelector(s);

/** Builds a DOM node. Text is always set as text, never parsed as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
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
  l.score >= config.sla.hotScore && el("span", { className: "badge hot" }, "Hot"),
  isLate(l) && el("span", { className: "badge late" }, `Overdue · with ${ROLE[l.escalation]}`),
];

function leadTable(leads, empty) {
  if (!leads.length) return el("p", { className: "muted" }, empty);
  return el("table", {},
    el("tr", {}, ...["Lead", "Type", "Stage", "Owner", "Due", "Score"].map((h) => el("th", {}, h))),
    leads.map((l) => el("tr", {},
      el("td", {}, el("button", { className: "link", onclick: () => openLead(l.id) }, leadName(l)), " ", badges(l),
        l.org_name ? el("div", { className: "muted" }, [l.first_name, l.last_name].filter(Boolean).join(" ")) : null),
      el("td", {}, l.kind),
      el("td", {}, label(l.status)),
      el("td", {}, member(l.owner_id)?.name ?? "—"),
      el("td", {}, when(l.due_at)),
      el("td", {}, String(l.score ?? "—")),
    )));
}

const card = (value, text) => el("div", { className: "card" }, el("b", {}, String(value)), el("span", {}, text));
const byDue = (a, b) => (a.due_at ?? "9").localeCompare(b.due_at ?? "9");

const views = {
  Dashboard() {
    const leads = state.leads;
    const mine = leads.filter((l) => l.owner_id === state.me.id && l.due_at).sort(byDue);
    const late = leads.filter(isLate).sort(byDue);
    const tasks = state.tasks.filter((t) => !t.done && t.owner_id === state.me.id);
    return [
      el("div", { className: "cards" },
        card(leads.filter((l) => l.kind === "startup").length, "startup applications"),
        card(leads.filter((l) => l.status === "onboarded").length, "startups onboarded"),
        card(leads.filter((l) => l.kind === "sponsor" && l.status === "confirmed").length, "sponsors confirmed"),
        card(leads.filter((l) => l.kind === "mentor" && l.status === "confirmed").length, "mentors confirmed"),
        card(late.length, "overdue follow-ups")),
      isLeader() || state.me.role === "head"
        ? el("section", {}, el("h2", {}, "Needs attention: overdue"), leadTable(late.slice(0, 15), "Nothing is overdue."))
        : null,
      el("section", {}, el("h2", {}, "My follow-ups"), leadTable(mine.slice(0, 15), "Nothing is assigned to you right now.")),
      el("section", {}, el("h2", {}, "My tasks"),
        tasks.length
          ? tasks.slice(0, 15).map((t) => {
              const lead = leads.find((l) => l.id === t.lead_id);
              return el("div", { className: "check" },
                el("input", { type: "checkbox", "aria-label": `Done: ${t.title}`, onchange: () => act(`/api/tasks/${t.id}/done`, {}) }),
                el("button", { className: "link", onclick: () => openLead(t.lead_id) }, lead ? leadName(lead) : "Lead"),
                el("span", {}, `${t.title} · due ${when(t.due_at)}`));
            })
          : el("p", { className: "muted" }, "No open tasks.")),
    ];
  },

  Pipeline() {
    const leads = state.leads.filter((l) => l.kind === kind).sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return [
      el("label", {}, "Pipeline ",
        el("select", { onchange: (e) => { kind = e.target.value; render(); } },
          Object.keys(config.pipelines).map((k) => el("option", { value: k, selected: k === kind }, `${k}s`)))),
      el("div", { className: "board" },
        config.pipelines[kind].map((status) => {
          const inStage = leads.filter((l) => l.status === status);
          return el("div", { className: "column" },
            el("h2", {}, `${label(status)} (${inStage.length})`),
            inStage.map((l) => el("div", { className: "lead" },
              el("button", { className: "link", onclick: () => openLead(l.id) }, leadName(l)),
              el("span", { className: "muted" }, [l.first_name, l.last_name].filter(Boolean).join(" ")),
              el("span", { className: "muted" }, `Score ${l.score} · ${member(l.owner_id)?.name ?? "—"}`),
              badges(l))));
        })),
    ];
  },

  Onboarding() {
    const startups = state.leads.filter((l) => l.kind === "startup" && l.status === "onboarded" && l.checklist);
    const total = Object.keys(config.onboardingItems).length;
    return [el("section", {}, el("h2", {}, "Onboarded startups"),
      startups.length
        ? el("table", {},
            el("tr", {}, ...["Startup", "Founder", "Checklist", "Still missing"].map((h) => el("th", {}, h))),
            startups.map((l) => {
              const missing = Object.entries(l.checklist).filter(([, done]) => !done).map(([k]) => config.onboardingItems[k]);
              return el("tr", {},
                el("td", {}, el("button", { className: "link", onclick: () => openLead(l.id) }, leadName(l))),
                el("td", {}, [l.first_name, l.last_name].filter(Boolean).join(" ")),
                el("td", {}, `${total - missing.length}/${total}`),
                el("td", { className: "muted" }, missing.join(", ") || "Complete"));
            }))
        : el("p", { className: "muted" }, "Move a startup to “onboarded” to start its checklist."))];
  },

  Team() {
    const open = (id) => state.leads.filter((l) => l.owner_id === id && l.due_at).length;
    const person = (m, top) => el("div", { className: top ? "person top" : "person" },
      el("strong", {}, m.name), el("div", { className: "muted" }, ROLE[m.role]),
      isLeader() ? el("div", { className: "muted" }, `${open(m.id)} with a due date`) : null);
    const by = (...roles) => config.members.filter((m) => roles.includes(m.role));
    return [
      el("section", { className: "tree" },
        el("h2", {}, `${config.name} core committee`),
        el("div", { className: "row" }, by("president").map((m) => person(m, true))),
        el("div", { className: "row" }, by("vice_president").map((m) => person(m, true))),
        el("h3", {}, "Secretariat"),
        el("div", { className: "row" }, by("general_secretary", "joint_secretary", "treasurer").map((m) => person(m)))),
      el("div", { className: "cards" },
        Object.entries(config.verticals).map(([key, name]) => el("section", {},
          el("h2", {}, name),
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
      el("section", {}, el("h2", {}, "New lead"), form,
        el("p", { className: "muted" }, "Startups can also apply themselves at ", el("a", { href: "/apply", target: "_blank" }, "/apply"), ".")),
      isLeader() || state.me.role === "head"
        ? el("section", {}, el("h2", {}, "Import a CSV (e.g. a Google Form export)"), file,
            el("p", { className: "muted" }, "Header row: kind, email, first_name, last_name, title, org_name, website, sector, city, stage, team_size, pitch, source"))
        : null,
    ];
  },

  Quarantine() {
    return [el("section", {}, el("h2", {}, "Held records: fix and replay"),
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
      el("div", {}, el("h2", {}, leadName(lead)), badges(lead)),
      el("button", { onclick: () => drawer.close() }, "Close")),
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

function render() {
  const names = Object.keys(views).filter((n) => n !== "Quarantine" || isLeader());
  if (!names.includes(tab)) tab = "Dashboard";
  $("#tabs").replaceChildren(...names.map((n) => el("button", {
    "aria-current": n === tab ? "page" : "false",
    onclick: () => { tab = n; say(""); render(); },
  }, n === "Quarantine" && state.quarantine.length ? `${n} (${state.quarantine.length})` : n)));
  $("#view").replaceChildren(...views[tab]().filter(Boolean));
  if ($("#drawer").open) drawLead();
}

/** Replaces the whole app with a small form, so no lead data stays on screen. */
function showAuth(title, fields, button, submit, extra) {
  $("#drawer").close();
  $("#drawer").replaceChildren();
  $("#tabs").replaceChildren();
  $("#who").hidden = true;
  say("");
  const inputs = fields.map(([name, text, type, autocomplete]) =>
    [name, text, el("input", { name, type, autocomplete, required: true })]);
  $("#view").replaceChildren(el("section", { className: "auth" }, el("h2", {}, title),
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
    forced ? null : el("button", { className: "link", onclick: () => { say(""); $("#who").hidden = false; render(); } }, "Cancel"));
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
  tab = "Dashboard";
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
