# Run PERFECT KSTUPPL locally

PostgreSQL runs from `kstuppl-backend` with `embedded-postgres` on `127.0.0.1:5432`, so Docker is not needed. Use three terminals from the repo root.

## 1. Database

```powershell
cd kstuppl-backend
Copy-Item .env.example .env
npm install
npm run db:up
```

In `.env`, set the following:
- `DATABASE_URL`. The script's user is `kstuppl`, password `local_password`, database `kstuppl`.
- `JWT_ACCESS_SECRET`: at least 32 random characters.
- `ADMIN_EMAIL` and `ADMIN_PASSWORD`. The password needs at least 16 characters and must not be a placeholder.

Leave `npm run db:up` running. The first start creates `kstuppl-backend/.pgdata` and the UTF-8 databases `kstuppl` and `kstuppl_test`.

## 2. Backend

```powershell
cd kstuppl-backend
npx prisma generate
npm run db:deploy
npm run seed
npm run dev
```

- Health check: http://127.0.0.1:4000/health
- API reference: http://127.0.0.1:4000/docs
- Sign in as the super administrator with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

Use `npm run db:deploy`, not `prisma migrate dev` or `migrate reset`. Those two can drop the development database.

While `EMAIL_TRANSPORT=log`, email links (verification, password reset, invitations) appear in this terminal.

## 3. Frontend

```powershell
cd kstuppl-frontend
Copy-Item .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. `.env.local` should contain:

```dotenv
BACKEND_URL=http://127.0.0.1:4000/api/v1
COOKIE_SECURE=false
```

## 4. Tests

These need the database from step 1 to be running. They use their own `*_test` databases and never touch `kstuppl`.

```powershell
cd kstuppl-backend;  npm run lint; npm run typecheck; npm test
cd kstuppl-frontend; npm run lint; npm run typecheck; npm run build; npm run test:e2e
```

For production deployment, see `deploy/README.md`.
