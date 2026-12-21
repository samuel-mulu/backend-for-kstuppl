# PERFECT KSTUPPL — web

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 and TanStack Query. Every screen reads and writes through the real API. There is no mock data.

## Run locally

Start the API first (see `../kstuppl-backend/README.md`), then:

```bash
cp .env.example .env.local    # BACKEND_URL must end in /api/v1
npm install
npm run dev                   # http://localhost:3000
```

| Variable | Purpose |
|---|---|
| `BACKEND_URL` | API base including `/api/v1`, e.g. `http://127.0.0.1:4000/api/v1` (`http://api:4000/api/v1` in the production stack) |
| `COOKIE_SECURE` | `true` behind HTTPS (production), `false` on plain-HTTP localhost |
| `APP_ORIGIN` | public origin, used for metadata and same-origin checks |
| `LIVE_URL` | public address of the API for live updates; only when `BACKEND_URL` is private. Read at build time |

**How the browser reaches the API.** The browser never calls the API or the database directly. Requests go to the same-origin gateway `/api/backend/*` (`src/app/api/backend`), which attaches the access token from an HttpOnly cookie and rotates the refresh token. Tokens are never stored in `localStorage`. Gateway responses are sent as `private, no-store`, so no shared cache keeps one user's data.

**Live updates.** The page asks the gateway for a 60-second ticket and opens a Socket.IO connection to the API (`src/lib/live`). Events only say which lists changed; the data is then read through the gateway as usual. Without the connection, lists refresh every 60 seconds.

## Checks

```bash
npm run lint
npm run typecheck
npm run build
npm run test:e2e      # Playwright; needs a build with LIVE_URL=http://localhost:4100 first, and PostgreSQL on localhost:5432
```

The end-to-end suite starts its own API on port 4100 against an isolated `kstuppl_e2e_test` database, recreated on every run, and serves the production build on port 3100. It never touches the development database. It runs three projects:

- **workflow**, 12 steps: super administrator invites an instructor → instructor activates the account and builds a course (reading, quiz, assignment) → submits it for review → administrator approves → learner registers, enrolls, completes the reading, passes the quiz and submits the assignment → instructor grades it → learner receives a certificate → anonymous visitor verifies it → the learner is refused admin access by the API.
- **office**: administrator creates a branch and a program → registers a student → records a payment → checks balance, receipt and SMS in the student dialog → a registrar sees only their own branch → an online student registers and is approved.
- **responsive**: public and staff pages at 390, 820 and 1440 px, checked for horizontal overflow and reachable navigation. Full-page screenshots are written to `test-results/`.

The suite uses the installed Google Chrome by default. On CI set `PW_CHANNEL=chromium` after running `npx playwright install chromium`.

## Structure

```
src/app/(public)    home, catalogue, course pages, paths, categories, free courses, pricing, teach, about, FAQ,
                    contact, terms, privacy, certificate verification, checkout return
src/app/(auth)      sign in, register, verify email, password reset, account setup from an invitation
src/app/learning    learner dashboard, courses, paths, orders, certificates;  src/app/learn — course player
src/app/instructor  dashboard, course builder (basics → classification → curriculum → pricing → review),
                    submissions and grading, analytics, profile
src/app/admin       overview, users, applications, taxonomy, course review, paths, enrollments, orders, refunds,
                    certificates, announcements, reviews, messages, reports, settings, permissions, audit, system;
                    office: students, student payments, programs, office setup, SMS, income & expenses, finance report
src/components      design system: ui (buttons, fields, dialogs, tables, status), charts, layout, brand
src/features        feature modules and their queries; src/lib — API client, auth session, hooks, formatting
```

Design tokens (colours, type scale, spacing) are in `src/styles/globals.css`. Money is shown in Ethiopian birr (ETB) and stored in santim.
