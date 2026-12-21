# Deploying PERFECT KSTUPPL

This stack runs on a single Linux host with Docker Engine and the Compose plugin. It has six services:

| Service | Role | Public? |
|---|---|---|
| `nginx` | TLS termination; the only service that publishes ports (80, 443) | yes |
| `web` | Next.js application, including the `/api/backend/*` gateway that browsers use | through nginx |
| `api` | Express API | only `/api/v1/payments/chapa/*`, `/live/` and `/status`, through nginx |
| `scheduler` | re-verifies pending Chapa payments every 15 minutes | no |
| `postgres` | PostgreSQL 16 (UTF-8), data in the `postgres_data` volume | no |
| `migrate` | one-off container: `prisma migrate deploy`, then the idempotent seed | no |

Browsers read and change data only through the gateway. Their one direct connection to the API is `/live/`, which only announces that something changed. Nothing outside the stack can reach the database. Uploaded files go to Cloudflare R2, not to the host.

> Nothing in this directory has been run against a live server yet. Docker was not available on the machine where it was written. CI builds the images and validates the compose file. Do a full rehearsal on a staging host before the first production release.

## 1. Prerequisites

- A host with Docker Engine 24 or later, the Compose v2 plugin, `git`, `curl` and `openssl`. Allow at least 2 vCPU, 4 GB RAM and 40 GB of disk.
- A DNS `A`/`AAAA` record for your domain that points to the host. Ports 80 and 443 must be open.
- Credentials (the platform will not start in production without email and storage):
  - **SMTP**: a transactional email provider.
  - **Cloudflare R2**: a bucket, plus an API token that has read/write access to it.
  - **Chapa**: a secret key and a webhook secret. Without them checkout stays closed. Payments are never simulated.
  - **Geez SMS** (optional): a token, with `SMS_TRANSPORT=geez`. Without it no SMS is sent. See [`docs/office-guide.md`](../docs/office-guide.md).
  - **YouTube Data API key** (optional): lets the API look up video titles and durations.

## 2. First deployment

```bash
git clone <repository> /srv/kstuppl && cd /srv/kstuppl/deploy
cp .env.example .env && chmod 600 .env
# Fill in every value. Generate secrets with: openssl rand -base64 48
```

**TLS certificate.** nginx will not start until the certificate exists, so get the first one with certbot in standalone mode while port 80 is still free:

```bash
docker run --rm -p 80:80 -v /etc/letsencrypt:/etc/letsencrypt certbot/certbot \
  certonly --standalone -d "$DOMAIN" --email ops@your-domain --agree-tos --no-eff-email
```

**Start the stack:**

```bash
./scripts/deploy.sh
```

The script does the following:
1. Starts PostgreSQL. Every release after the first also takes a backup at this point.
2. Builds the images and tags them with the current git commit.
3. Applies migrations and the seed.
4. Starts `api`, `scheduler`, `web` and `nginx`.
5. Waits for `https://$DOMAIN/status` to report ready, then records the release in `.releases/`.

**After the first release:**
1. Sign in as `ADMIN_EMAIL`, change the password, then remove `ADMIN_PASSWORD` from `.env`. The seed creates the super administrator only once.
2. In **Admin → Settings**, set the platform settings, and the refund window and commission once you have agreed them.
3. In the Chapa dashboard, set the webhook URL to `https://$DOMAIN/api/v1/payments/chapa/webhook` with the same secret as `CHAPA_WEBHOOK_SECRET`. The callback URL (`https://$DOMAIN/api/v1/payments/chapa/callback`) is sent with each checkout, so it needs no setup.
4. Make one real low-value payment, then refund it from **Admin → Orders**. This confirms the provider integration end to end. Do this before you announce paid courses.

**Certificate renewal.** Renewal uses the webroot that nginx already serves. Add a cron entry on the host:

```cron
0 3 * * 1 docker run --rm -v /etc/letsencrypt:/etc/letsencrypt -v kstuppl_certbot_webroot:/var/www/certbot certbot/certbot renew --webroot -w /var/www/certbot --quiet && docker compose -f /srv/kstuppl/deploy/compose.production.yml exec nginx nginx -s reload
```

## 3. Releasing and rolling back

```bash
git pull && ./scripts/deploy.sh          # new release, tagged with the commit
./scripts/rollback.sh                    # previous release's images
./scripts/rollback.sh 3f9c2ab            # a specific earlier tag
```

Migrations only move forward. `rollback.sh` swaps the application containers. It does not undo a schema change. If a release ran a migration that the previous code cannot work with:

1. Run `./scripts/rollback.sh`.
2. Run `./scripts/restore.sh backups/<pre-release dump> --replace-live-database`. `deploy.sh` makes that dump just before it migrates.

Anything written after that backup (new sign-ups, payments) is lost in this case. Before restoring, check the Chapa dashboard for transactions in that window, and reconcile them by hand after the restore.

Old images stay on the host so you can roll back to them. Prune them now and then: `docker image prune --filter "until=720h"`.

## 4. Backups and restore

- **Database:** `./scripts/backup.sh` writes a compressed dump in custom format to `deploy/backups/`. It checks that `pg_restore` can read the dump, writes a SHA-256 checksum, and deletes dumps older than `BACKUP_RETENTION_DAYS` (default 14). Schedule it nightly:
  ```cron
  15 2 * * * cd /srv/kstuppl/deploy && ./scripts/backup.sh >> backups/backup.log 2>&1
  ```
  **Copy `deploy/backups/` off the host every day** (for example `rclone sync` to a separate R2 bucket, or another provider). A backup on the same disk does not survive losing that disk.
- **Files:** turn on object versioning or a lifecycle backup on the R2 bucket. Course files, submissions and certificates live there.
- **Restore drill (monthly):** `./scripts/restore.sh backups/<file>.dump` restores into a separate `kstuppl_restore_check` database and prints row counts. Live data is not touched. Only an explicit `--replace-live-database` overwrites production. It asks you to type the domain and takes a safety backup first.
- **Secrets:** keep a copy of `deploy/.env` in a password manager. Without `JWT_ACCESS_SECRET` every session is invalidated, which is safe but disruptive. Without the database password the volume cannot be used by a new stack.

## 5. Monitoring

| Check | URL / command | Expect |
|---|---|---|
| Readiness, database included | `https://$DOMAIN/status` | `200 {"data":{"status":"ready","database":"ok"}}` |
| Web application | `https://$DOMAIN/api/health` | `200 {"data":{"status":"ok"}}` |
| Container health | `docker compose -f compose.production.yml ps` | every service `healthy` / `running` |
| Logs (JSON, rotated at 5 × 20 MB per service) | `docker compose -f compose.production.yml logs -f api` | no `"level":50` (error) bursts |
| Payment reconciliation | `docker compose … logs scheduler` | `Payment reconciliation finished` every 15 min |
| Backups | `ls -lt deploy/backups` | a dump from the last 24 h |
| TLS expiry | uptime monitor certificate check | > 14 days left |

Point an external uptime monitor (UptimeRobot, Better Stack, Healthchecks.io or similar) at `/status` and `/api/health`, and alert on two consecutive failures. For log search, ship the Docker JSON logs to a collector such as Loki or Better Stack. The API logs one structured line per request, with a request id that error responses also include.

Every administrative action, including payments, refunds, role changes, course decisions and settings, is recorded in **Admin → Audit log**.

## 6. Security notes

- `.env` holds every secret. Keep it `chmod 600`, and never commit or paste it.
- nginx returns 404 for every API path except the two Chapa paths, `/live/` and `/status`. The OpenAPI docs (`/docs`) are not served publicly.
- The API trusts `X-Forwarded-For` only from private addresses (`TRUST_PROXY=uniquelocal`), and only nginx can reach it.
- In production the API refuses to start with log or memory email, local file storage, or an `http://` application origin.
- Child-directed services stay disabled until guardian consent, privacy and safeguarding requirements are met (see the root README).
