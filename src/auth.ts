import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;
const SESSION_MS = 12 * 3600_000;

interface Account {
  salt: string;
  hash: string;
  /** True for a password issued by an admin, which must be replaced at first sign-in. */
  temporary: boolean;
}

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/**
 * Password accounts, one per committee member, kept in their own file apart from lead data.
 * The file is re-read on each use, so a reset from the command line takes effect at once.
 */
export class Accounts {
  constructor(private path: string) {}

  private read(): Record<string, Account> {
    if (!existsSync(this.path)) return {};
    return JSON.parse(readFileSync(this.path, "utf8")) as Record<string, Account>;
  }

  get(memberId: string): Account | undefined {
    const all = this.read();
    return Object.hasOwn(all, memberId) ? all[memberId] : undefined;
  }

  count(): number {
    return Object.keys(this.read()).length;
  }

  async setPassword(memberId: string, password: string, temporary = false): Promise<void> {
    const salt = randomBytes(16).toString("hex");
    const hash = (await derive(password, salt)).toString("hex");
    const all = { ...this.read(), [memberId]: { salt, hash, temporary } };
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(all), { mode: 0o600 });
    renameSync(tmp, this.path);
  }

  /** Takes the same time for an unknown member, so response times do not reveal who has an account. */
  async verify(memberId: string, password: string): Promise<boolean> {
    const account = this.get(memberId);
    const key = await derive(password.slice(0, MAX_PASSWORD), account?.salt ?? "no-such-account");
    return account !== undefined && timingSafeEqual(key, Buffer.from(account.hash, "hex"));
  }
}

export function temporaryPassword(): string {
  return randomBytes(12).toString("base64url");
}

/**
 * Sessions live in memory, so a server restart signs everyone out.
 * Each one is tied to the password it was opened with: changing or resetting the password ends it.
 */
export class Sessions {
  private byToken = new Map<string, { memberId: string; passwordHash: string; expires: number }>();

  constructor(private clock: () => number = Date.now) {}

  private key(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  create(memberId: string, passwordHash: string): string {
    for (const [k, s] of this.byToken) if (s.expires <= this.clock()) this.byToken.delete(k);
    const token = randomBytes(32).toString("base64url");
    this.byToken.set(this.key(token), { memberId, passwordHash, expires: this.clock() + SESSION_MS });
    return token;
  }

  find(token: string): { memberId: string; passwordHash: string } | undefined {
    const session = this.byToken.get(this.key(token));
    if (!session || session.expires <= this.clock()) return undefined;
    return session;
  }

  end(token: string): void {
    this.byToken.delete(this.key(token));
  }
}

/** Allows `limit` attempts per key in each time window. */
export class RateLimiter {
  private hits = new Map<string, { count: number; resets: number }>();

  constructor(
    private limit: number,
    private windowMs: number,
    private clock: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const now = this.clock();
    if (this.hits.size > 10_000) for (const [k, h] of this.hits) if (h.resets <= now) this.hits.delete(k);
    const hit = this.hits.get(key);
    if (!hit || hit.resets <= now) {
      this.hits.set(key, { count: 1, resets: now + this.windowMs });
      return true;
    }
    return ++hit.count <= this.limit;
  }
}
