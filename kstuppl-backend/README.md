# PERFECT KSTUPPL — API

Express 5, TypeScript, PostgreSQL and Prisma. The API serves every role (learner, instructor, registrar, administrator, super administrator) and enforces permissions and resource ownership itself. The web application's visibility rules are not part of security.

## Run locally

```bash
cp .env.example .env          # Copy-Item on PowerShell; set JWT_ACCESS_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm install
npm run db:up                 # PostgreSQL on localhost:5432 (embedded; or `docker compose up -d` with POSTGRES_PASSWORD set)
npx prisma generate
npm run db:deploy             # apply committed migrations
npm run seed                  # super administrator, taxonomy, languages, permissions (idempotent)
npm run dev                   # http://localhost:4000
```

- Health: `GET /health` (process) and `GET /health/ready` (database included).
- API reference: `http://localhost:4000/docs`, an OpenAPI document built from the route definitions. In production nginx does not expose it.
- `npm run sms:reminders` sends the payment reminders due today. The API also does this every hour by itself.
- `npm run import:legacy` previews or imports students and payments from the old system. See [`../docs/office-guide.md`](../docs/office-guide.md).
- `npm run payments:reconcile` re-verifies pending Chapa payments. Production runs it every 15 minutes.

**Database encoding.** The database must be UTF-8, because Amharic, Tigrinya and Afaan Oromoo text cannot be stored in WIN1252. `npm run db:up` creates `kstuppl` and `kstuppl_test` as UTF-8, and warns if an existing database is not. To fix an existing non-UTF-8 database:

1. Dump it with `pg_dump`.
2. Create a new UTF-8 database with `TEMPLATE template0`.
3. Restore the dump into the new database.
4. Keep the old one as a backup until you have checked the copy.

Do not run `prisma migrate reset` or `prisma migrate dev` against a database that holds data you want to keep. Both can drop it. Use `npm run db:deploy`.

## Checks

```bash
npm run lint
npm run typecheck
npm test            # unit + integration tests against the isolated kstuppl_test database
npm run build
```

Before every run the tests migrate and empty `kstuppl_test` (or `TEST_DATABASE_URL`). They refuse any database whose name does not end in `_test`. The browser end-to-end suite lives in `../kstuppl-frontend` (`npm run test:e2e`). It uses its own `kstuppl_e2e_test` database, which `scripts/prepare-e2e-db.ts` refuses to prepare unless the name ends in `_test`.

## Structure

```
src/config        environment validation (production refuses log/memory email, local storage, http origins), db, logger
src/common        ApiRouter (Zod validation + OpenAPI), auth/RBAC middleware, errors, rate limits, audit
src/integrations  Chapa (hosted checkout, verify, refunds, HMAC webhooks), R2 (S3 signing), YouTube, email, SMS (Geez SMS)
src/modules       auth, users/people, taxonomy, courses (approval), curriculum, media, paths, learning (enrollment,
                  progress), assessments, assignments, commerce (orders, payments, refunds), certificates (PDF + QR,
                  public verification), engagement (reviews, announcements, notifications, messages), admin
                  (overview, reports, settings, permissions, audit), office (branches, programs, payment types and
                  methods), students (records, registrations, billing, import), student-payments (receipts, due list),
                  sms (sending, templates, reminders), accounting (income, expenses, report), realtime (live updates)
src/jobs          payment reconciliation, SMS reminders, import from the old system
prisma            schema, committed migrations, idempotent seed
```

All responses use `{ data }` or `{ data, meta }`. Errors use `{ error: { code, message, details? }, requestId }`.

## Integrations and credentials

| Integration | Variables | Without credentials |
|---|---|---|
| Chapa payments | `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET` | Checkout and refunds return 503. Nothing is simulated. |
| Cloudflare R2 | `R2_*`, `STORAGE_DRIVER=r2` | Development uses local storage. Production refuses to start with local storage. |
| Email | `SMTP_*`, `EMAIL_TRANSPORT=smtp` | Development prints messages to the log. Production needs SMTP, or an explicit `disabled`. |
| Geez SMS | `SMS_TRANSPORT=geez`, `GEEZSMS_TOKEN`, `GEEZSMS_SHORTCODE_ID` (optional) | Development can print messages with `log`. With `disabled` nothing is sent and the history says so. |
| YouTube Data API | `YOUTUBE_API_KEY` | Links are validated by format only. Titles and durations are not looked up. |

Order state changes only after server-side verification with Chapa, never after a browser redirect alone. Webhooks are checked against their HMAC signature and deduplicated.

Production deployment, backups and rollback: see [`../deploy/README.md`](../deploy/README.md).
