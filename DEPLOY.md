# Putting the E-Cell CRM online

Before you start: edit `config/ecell.json` with your real committee. Changing it later means redeploying.

Do not run `npm run seed` on the live site. It is made-up demo data.

## Option A: your own server (includes HTTPS)

You need a Linux server with Docker, a domain name pointing at it, and ports 80 and 443 open.

Copy the project to the server, then in its folder:

```bash
DOMAIN=crm.example.org docker compose up -d --build
```

```bash
DOMAIN=crm.example.org docker compose exec app node_modules/.bin/tsx scripts/password.ts --all-new
```

Open `https://crm.example.org`. Founders apply at `https://crm.example.org/apply`.

Tip: put `DOMAIN=crm.example.org` in a file named `.env` in the project folder, and you can leave it off every command.

## Option B: a hosting service that runs Dockerfiles

The service must offer all of these. Check before choosing, especially the first, which free plans often lack.

1. A persistent disk or volume, mounted at `/data`, writable by user id 1000.
2. HTTPS (most provide it).
3. A shell into the running app, to create sign-ins.
4. Exactly one running instance.

Settings:

- Build: the included `Dockerfile`
- Port: `3000` (or set `PORT` to what the service expects)
- Environment variable: `ECELL_TRUST_PROXY=1`
- Health check path: `/health`
- Optional: `ECELL_WEBHOOK_URL`

Then, in the service's shell:

```bash
node_modules/.bin/tsx scripts/password.ts --all-new
```

## Backups

With option A, a `backup` service saves a copy every day into `backups/YYYY-MM-DD/` in the project folder and keeps the last 14. To keep more, add `BACKUP_KEEP=30` to `.env`. Dates are in UTC.

Create the folder yourself before the first start, so the copies belong to you and not to root:

```bash
mkdir -p backups
```

Check that it is working. The `backup` line should not say `unhealthy`:

```bash
ls backups && docker compose ps
```

```bash
docker compose logs backup --tail 20
```

**These copies are on the same server as the data.** If the server or its disk is lost, so are they. Regularly copy them somewhere else, for example by running this on your own computer:

```bash
scp -r user@SERVER_IP:relay-crm/backups ./ecell-backups
```

A backup holds people's contact details and password hashes. Keep it private.

To restore a day, stop the app, copy that day back and start again. Changes made after that backup are lost.

```bash
docker compose stop app
```

```bash
docker compose cp ./backups/YYYY-MM-DD/. app:/data
```

```bash
docker compose run --rm --no-deps -u root app chown -R node:node /data
```

```bash
docker compose start app
```

With option B, the `backup` service is not used. Use the host's disk snapshots, or run `node_modules/.bin/tsx scripts/backup.ts` on a schedule with `ECELL_BACKUP_DIR` set to a folder you then copy elsewhere.

## Updating

Back up first. When you copy new code over, keep your own `config/ecell.json`:

```bash
unzip -o ecell-crm.zip -x relay-crm/config/ecell.json
```

Run that from the folder that contains `relay-crm`. Then, inside `relay-crm`:

```bash
docker compose up -d --build
```

The data volume is kept. `docker compose down -v` deletes it, so do not use `-v`.

## Check after deploying

- `https://your-site/health` shows `ok`.
- The site asks you to sign in.
- Send a test application at `/apply` and find it in the pipeline.
- Restart the app and confirm the test application is still there.
