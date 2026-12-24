import { loadConfig } from "../src/config.js";
import { Accounts, temporaryPassword } from "../src/auth.js";

/* Creates or resets a sign-in. Run on the server: npm run password -- <member-id> (or --all-new). */
const config = loadConfig();
const accounts = new Accounts(process.env.ECELL_AUTH ?? "data/auth.json");
const arg = process.argv[2];

const targets =
  arg === "--all-new"
    ? config.members.filter((m) => m.active !== false && !accounts.get(m.id))
    : config.members.filter((m) => m.id === arg && m.active !== false);

if (arg !== "--all-new" && targets.length === 0) {
  console.error("Usage: npm run password -- <member-id>   or   npm run password -- --all-new");
  console.error(`Member ids: ${config.members.map((m) => m.id).join(", ")}`);
  process.exit(1);
}

for (const member of targets) {
  const password = temporaryPassword();
  await accounts.setPassword(member.id, password, true);
  console.log(`${member.name}  |  username: ${member.id}  |  temporary password: ${password}`);
}
console.log(targets.length ? "Shown once. Send each person only their own; they choose a new one at first sign-in." : "Everyone already has a sign-in.");
