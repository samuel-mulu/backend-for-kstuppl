# PERFECT KSTUPPL

**One hub. Every level. Every skill. Every opportunity.**  
Knowledge without boundaries — an education initiative by PERFECT HUB.

## 1. Purpose and instructions for the coding agent

This is the master specification for both repositories. Act as a senior full-stack engineer, PostgreSQL engineer and product designer. Implement actual source code, not another roadmap. Inspect existing code, package manifests, environment validation, Prisma schema, routes, frontend screens and tests before changing anything. Preserve working functionality. Make reasonable technical decisions independently, document assumptions and report genuine blockers. Follow KISS, SOLID, DRY and YAGNI. Never claim completion without executed verification.

The supplied archives are incomplete, unverified implementation baselines. The requirements below describe the target, not existing functionality.

## 2. Product vision

Build one lifelong education ecosystem, from kindergarten through postgraduate study, vocational training, professional development, entrepreneurship and lifelong learning. Start with an Udemy-like tutorial and structured curriculum platform. Maintain one learner identity and educational history across all levels. Support independent learning, instructor-led content, assessments, practical projects and verifiable achievements. Expand into institutional education, AI and employment later without prematurely building those systems.

### Education categories

| Category | Audience |
|---|---|
| Kids & Kindergarten | Early childhood |
| Primary & Middle School | Grades 1–8 |
| Secondary Education | Grades 9–12 |
| Technical & Vocational Education | TVET and practical skills |
| University Education | Undergraduate |
| Graduate & Postgraduate | Masters, doctoral and research |
| Professional & Career Skills | Graduates and professionals |
| Business & Entrepreneurship | Entrepreneurs and business owners |
| Lifelong Learning | Independent learners |

Categories, subcategories, subjects, languages and levels are dynamic. Keep academic grade separate from course difficulty. All categories use the same learning engine. Do not launch child-directed services before guardian consent, privacy and safeguarding are implemented.

### Content hierarchy

```text
Category / Subcategory / Education Level / Subject
  Learning Path (ordered courses)
    Course
      Section
        Lesson
          Video / Text / Resources / Quiz / Assignment / Project
```

Courses can belong to multiple categories. Support flexible, sequential and assessment-based progression, free previews, required lessons and prerequisites. Certificates are completion credentials, not accredited degrees unless accreditation exists.

## 3. Roles and workflows

| Role | Responsibilities |
|---|---|
| Guest | Browse public catalog, pricing and course details; no persisted role |
| STUDENT | Profile, enroll, purchase, learn, submit assessments, review, certificates |
| INSTRUCTOR | Own courses, curriculum, resources, assessments, grading, feedback, analytics |
| REGISTRAR | Office work: register students, record payments, send SMS; can be limited to one branch |
| ADMIN | Taxonomy, users, course approvals, enrollments, authorized finance and reports |
| SUPER_ADMIN | Administrators, permissions, settings, security, audit and governance |

Support multiple roles per account using UserRole. Public registration creates students only; instructors require approval or invitation; privileged roles require authorized assignment. Seed the initial super admin securely. Enforce roles and ownership on every protected API.

- Publishing: instructor draft → curriculum and resources → preview → submit → admin review → publish or request changes. States: DRAFT, PENDING_REVIEW, CHANGES_REQUIRED, PUBLISHED, ARCHIVED.
- Learning: register → onboarding → discover → enroll → learn → quiz → assignment → grading → completion → certificate.
- Paid enrollment: create order → initialize payment → provider transaction → server verification → atomic payment confirmation and enrollment. Never trust frontend success alone.
- Certification: validate required lessons, assessments and assignments → issue unique certificate → PDF and QR verification → allow authorized revocation.

## 4. Technology and architecture

Backend: Node.js LTS (target 24, verify compatibility), Express 5, strict TypeScript, PostgreSQL, Prisma, Zod, JWT access and rotating refresh tokens, Argon2id, Pino, OpenAPI, Vitest and Supertest.

Frontend: Next.js App Router, React, strict TypeScript, Tailwind CSS, customized shadcn/ui, Lucide, TanStack Query, React Hook Form, Zod, next-intl, Recharts and Playwright. Existing frontend uses plain CSS; migrate deliberately rather than adding conflicting design systems.

Infrastructure: Docker Compose, Nginx, Ubuntu VPS, Cloudflare DNS/TLS, R2, GitHub Actions. YouTube IFrame API for video now and long term. No custom video streaming, Redis, microservices or Kubernetes initially. Socket.IO is used only to tell open pages that a list changed. Add infrastructure only for demonstrated needs.

```text
perfect-kstuppl/
  README.md
  backend/   # Express, Prisma, migrations, tests, Docker
  frontend/  # Next.js, UI, features, tests, Docker
```

Browser → Next.js :3000 → same-origin server API proxy → Express :4000/api/v1 → Prisma → PostgreSQL :5432. Frontend never connects directly to PostgreSQL. Preserve secure HttpOnly cookie proxy; resolve refresh rotation concurrency and CSRF/origin handling.

## 5. Local installation (Windows, macOS or Linux)

Requirements: Git and Node.js 22 or later with npm. Docker is optional. The backend can run PostgreSQL itself (`npm run db:up`, using embedded-postgres), or you can use `docker compose up -d` from `kstuppl-backend`. Recommended VS Code extensions: ESLint, Prisma, Tailwind CSS IntelliSense.

The step-by-step guide is in [`read.md`](read.md). In short:

```bash
# kstuppl-backend
cp .env.example .env    # JWT_ACCESS_SECRET (32+ chars), ADMIN_EMAIL, ADMIN_PASSWORD (16+ chars)
npm install && npm run db:up            # leave running
npx prisma generate && npm run db:deploy && npm run seed && npm run dev   # http://localhost:4000 (/health, /docs)

# kstuppl-frontend
cp .env.example .env.local   # BACKEND_URL=http://127.0.0.1:4000/api/v1, COOKIE_SECURE=false
npm install && npm run dev   # http://localhost:3000
```

The office part (students, branches, programs, payments, SMS, income and expenses) is explained in [`docs/office-guide.md`](docs/office-guide.md), including how to import the old students.

To see the whole journey with production-like content (8 instructors, 18 courses across all 9 education levels, about 40 learners at every stage, orders, reviews, certificates and learning paths), run `npm run seed:demo` in `kstuppl-backend` and follow [`docs/end-to-end-walkthrough.md`](docs/end-to-end-walkthrough.md). It also covers what each outside service needs before going live.

The database must be UTF-8 for Ethiopic text. Use `npm run db:deploy` (committed migrations). Never use `migrate reset` or `migrate dev` on a database that holds data. The variables for every integration (Chapa, R2, SMTP, YouTube) are listed and explained in `kstuppl-backend/.env.example` and `kstuppl-backend/README.md`. An integration without credentials stays explicitly unavailable and never pretends to succeed.

## 6. Backend implementation

Use feature-based modular monolith. Target folders: `prisma/{schema.prisma,migrations,seeds}`, `src/{config,common,integrations,modules,routes,app.ts,server.ts}`, `tests/{unit,integration,e2e}`, `docs`, `scripts`, `.github/workflows`.

Each feature has routes, controller, service, validation schema and types as needed. Controllers handle HTTP, services contain business logic, Prisma handles persistence. No generic repository abstraction unless justified. Use focused functions, meaningful names, strict types, no dead code or placeholder endpoints.

| Phase | Required implementation |
|---|---|
| B0 | Express foundation, env validation, logging, errors, health, Docker, CI, API docs |
| B1 | Auth, email verification, recovery, sessions, rotation/reuse detection, RBAC, profiles |
| B2 | Dynamic categories, subjects, levels, languages |
| B3 | Course CRUD, ownership, pricing, review, publishing, archive |
| B4 | Sections, lessons, ordering, prerequisites, learning paths |
| B5 | YouTube URL/metadata validation, R2 uploads and downloads |
| B6 | Free, paid and authorized enrollment, access control |
| B7 | Lesson/course/path progress, resume, completion, idempotency |
| B8 | Quizzes, question types, attempts, grading, pass rules, protected answers |
| B9 | Assignments, submissions, attachments, grading, feedback |
| B10 | Orders, payment initialization, verified webhooks, reconciliation, refunds |
| B11 | Eligibility, PDF certificates, QR verification, revocation |
| B12 | Reviews, announcements, in-app notifications and email |
| B13 | Admin, analytics, audit logs, settings, reports |
| B14 | Production hardening, load testing, deployment and recovery |

### PostgreSQL target domains

- Identity: User, UserRole, Session, VerificationToken, LearnerProfile, LearnerInterest, InstructorProfile.
- Education: Category, EducationLevel, Subject, Language.
- Courses: Course, CourseCategory, CourseReviewDecision, Section, Lesson, LessonResource, LearningPath, LearningPathCourse, LearningPathEnrollment, MediaAsset.
- Learning: Enrollment, LessonProgress, CourseProgress.
- Assessments: Quiz, Question, QuestionOption, QuizAttempt, QuizAnswer.
- Assignments: Assignment, Submission, SubmissionResource.
- Commerce: Order, OrderItem, Payment, PaymentEvent, Refund.
- Certification: Certificate, CertificateTemplate.
- Engagement/system: Review, Announcement, Notification, AuditLog, PlatformSetting.

Use UUIDs, UTC timestamps, foreign keys, explicit deletion policies, unique constraints, indexes and migrations. Unique user email, user-role, course slug, section/course position, lesson/section position, enrollment user/course, progress enrollment/lesson, payment provider/reference and certificate verification code. Index frequent filters and relations. Preserve learner and financial history; use exact decimal or integer minor units for money. Use transactions and idempotency for critical operations. Do not store large binaries in PostgreSQL.

### API contract

Target `/api/v1`; inspect existing routes before normalizing. Success `{ "data": {} }`; error `{ "error": { "code": "RESOURCE_NOT_FOUND", "message": "Resource not found" }, "requestId": "..." }`; pagination adds `meta` with page, limit, total and totalPages. Validate inputs, bound pagination, enforce ownership, use correct status codes, redact secrets and document OpenAPI. Frontend must follow actual contracts, not invented endpoints.

## 7. Frontend implementation

Target `src/app/[locale]/(public)`, `(auth)`, `student`, `instructor`, `admin`; `components/{ui,brand,layout,feedback,shared}`, `features`, `hooks`, `lib/{api,auth,query,utils}`, `providers`, `styles`, `types`; `messages/{en,am,ti}.json`, `public/{brand,images,icons}`, tests and docs.

| Phase | Required implementation |
|---|---|
| F0 | Branding, tokens, typography, reusable components |
| F1 | Layouts, routing, API client, localization |
| F2 | Public website, landing, about, contact, FAQ, legal |
| F3 | Auth, recovery, onboarding |
| F4 | Education discovery, categories, subjects, levels |
| F5 | Catalog, search, filters, course details |
| F6 | Admin foundation, users, roles, taxonomy, approvals |
| F7 | Instructor workspace, course management |
| F8 | Visual curriculum builder, ordering, YouTube, resources |
| F9 | Student dashboard, enrollment, my learning |
| F10 | Learning player, progress, resume |
| F11 | Quizzes, assignments, grading and results |
| F12 | Checkout, payment status and history |
| F13 | Learning paths |
| F14 | Certificates and verification |
| F15 | Reviews, announcements, notifications |
| F16 | Real analytics and reporting |
| F17 | Responsive UX, accessibility, performance, E2E tests |

Use server components for public content where appropriate; TanStack Query for authenticated server state. Centralize errors and typed API calls. No fake data, simulated auth, raw JSON forms or manual UUID entry. Use searchable selectors, proper loading/empty/error/success states and permission-aware actions. Never store auth tokens in localStorage or share private cache across users.

## 8. Professional UI/UX and branding

Design direction: Modern Academic Editorial — credible, African-rooted, globally professional. Avoid generic AI-generated SaaS layouts, gradients, glassmorphism, excessive cards, pills, shadows and rounding. Use sharp rectangular components, 0–4px radii, subtle borders, strong alignment, meaningful hierarchy and authentic licensed educational photography. No invented testimonials, partner logos or statistics.

| Token | Hex |
|---|---|
| Evergreen | #103D35 |
| Jade | #0B7165 |
| Hover | #095C53 |
| Heritage Gold | #D5AE63 |
| Warm Paper | #F7F7F2 |
| White | #FFFFFF |
| Ink | #17251F |
| Muted | #53635B |
| Border | #DDE5DF |
| Success | #15803D |
| Warning | #B45309 |
| Destructive | #B91C1C |
| Information | #1D4ED8 |

Fonts: Manrope headings, Inter UI, Source Serif 4 editorial, Noto Sans Ethiopic for Amharic/Tigrinya, JetBrains Mono for code. Desktop/mobile sizes: hero 56/36, page 36/28, section 28/24, card 18/17, body 16, supporting 14, metadata 12 px. Use 4/8px spacing, 1280px max width, 12-column desktop and 4-column mobile grid, accessible 44–48px controls. Target WCAG 2.2 AA, keyboard navigation, focus, labels, contrast, reduced motion and captions. Circular avatars and radio controls are acceptable.

### Public website

Navigation, editorial hero ("Your next chapter starts here"), education categories, featured real published courses, learning paths, how it works, benefits, free courses, pricing, genuine testimonials only when available, FAQ, CTA and footer. Pages: home, catalog, category/course/path details, free courses, pricing, about, contact, FAQ, verification, terms/privacy, auth. Use URL-based filters, desktop sidebar/mobile filter sheet, sticky enrollment CTA. Empty catalog must be intentional, not fake.

### Student workspace

Continue learning first; my courses, paths, assessments, assignments, results, certificates, payments, notifications, profile. Desktop player video/content left, curriculum right; mobile responsive video, curriculum/resources tabs, previous/next and completion. Mobile nav Home, Explore, My Learning, Profile. Avoid promotional distractions during learning.

### Instructor workspace

Dashboard, courses, guided builder (basic information → classification → pricing → curriculum → resources → assessments → preview → submit), reorder sections/lessons, YouTube preview, text, files, required/free preview flags, draft preservation and unsaved warning. Student submissions, grading, feedback, enrolled students and owned analytics.

### Administration workspace

Group navigation: Overview, People, Education, Content, Learning, Commerce, Certification, Communication, Analytics, System. Searchable paginated tables, filters, confirmations, meaningful statuses, accessible forms and real metrics. Super admin shares layout with additional permission-controlled actions. No raw UUID or JSON workflows.

## 9. Media and business model

YouTube remains the primary video provider. Store provider, video ID, duration and preview flag. Embed permitted public/unlisted videos using IFrame API; handle removed/restricted videos. Unlisted links are shareable, not DRM. Never download/rehost without authorization. No live video infrastructure initially. Sell original curriculum, resources, assessments and teaching value rather than solely access to third-party videos.

R2 stores thumbnails, images, PDFs, documents, assignment attachments, certificates and encrypted backups. Use authorized signed URLs, file type/size validation and private access as appropriate.

Initial model: free courses and one-time purchases in ETB. Future subscriptions, institutional packages, marketplace commission, corporate training and scholarships. Illustrative prices only: free 0 ETB, course 499 ETB, future subscription 999 ETB. Admin-configurable. Chapa is proposed initial payment provider; merchant credentials and approval required. Manual payment, if implemented, must be verified and audited. No fake payment success.

## 10. Security and performance

Argon2id, short-lived access tokens, rotating refresh sessions, reuse protection, revocation, email verification/recovery, privileged MFA before production. Role and resource ownership checks, rate limits, secure headers, explicit CORS, CSRF/origin checks for cookie requests, request limits, secure cookies, upload validation, webhook authentication, secret redaction, audit logs. Never expose PostgreSQL publicly. Protect child privacy and certificate disclosure; public verification should expose only necessary consented information.

Avoid N+1, unbounded queries, excessive jobs/polling and per-second progress writes. TanStack defaults: staleTime 60s, gcTime 20m, retry 1, refetchOnWindowFocus false, refetchInterval false; mutation retry disabled unless idempotent. Categories 10m, catalog 2–5m, profile 5m, enrollment 30–60s, progress 15–30s, analytics 60s. Invalidate after mutations. Optimize for low bandwidth in Ethiopia. Targets (unmeasured): LCP <=2.5s, INP <=200ms, CLS <=0.1, ordinary API p95 <=300ms under agreed representative load.

## 11. Testing and deployment

Inspect scripts first. Current backend exposes `npm run build`, `npm test`; frontend exposes `npm run typecheck`, `npm run build`. Add lint/typecheck/test scripts where missing. Run Prisma validation, migrations on isolated database, unit/integration tests, Playwright browser tests and visual inspection at mobile/tablet/desktop. Never run destructive tests on production.

Mandatory E2E: instructor creation/login → course creation → curriculum → review → admin publish → student register → discover → enroll → complete lessons → pass quiz → submit assignment → instructor grade → certificate → public verification. Separate provider sandbox payment E2E; verify duplicate events, invalid access, failures and refunds. Test permissions and ownership, refresh concurrency, database constraints, accessibility and empty/error states.

Initial infrastructure proposal: Ubuntu VPS 2 vCPU/4GB RAM/80GB NVMe, Docker Compose, Nginx, Cloudflare HTTPS, Next.js and Express private upstreams, PostgreSQL private network, R2 backups. Validate capacity with load testing. Production Dockerfiles, health checks, restart policies, secure env, migrations, CI/CD, monitoring, encrypted backups, tested restoration and rollback required. B14 is release verification, not optional for production.

## 12. Long-term ecosystem

| Engine | Future direction |
|---|---|
| Student Management | Lifelong identity, academic records and preferences |
| Learning Management | Courses, curriculum, resources and progression (initial foundation) |
| Smart Teaching | Teaching plans, content preparation and collaboration |
| Virtual Classroom | Scheduled sessions, attendance and collaboration; live video not current scope |
| AI Education | Tutoring, recommendations, adaptive learning, quality and safety controls |
| Assessment | Exams, question banks, competency and performance analysis |
| Practical Training | Projects, vocational exercises, portfolios and skill verification |
| Parent & Institution | Guardian consent/oversight, schools, teachers, groups and reports |
| Certificates & Records | Credentials, transcripts, authorized institutional qualifications |
| Career & Employment | Portfolios, guidance, internships, employer accounts and recruitment |
| Finance & Business | Subscriptions, institutional packages, earnings, scholarships and reporting |
| Super Administration & Automation | Governance, moderation, monitoring, reporting and automation |

Expansion sequence: complete initial learning platform → academic curriculum expansion → marketplace and advanced commerce → guardian/institution services → AI → practical credentials → career ecosystem → advanced integrations. Flutter mobile app later. Maintain one identity with consent, correction and deletion controls. Do not implement speculative future complexity now.

## 13. Current status and agent execution

Status as of 2026-12-09:
- **Backend B0–B13:** implemented on PostgreSQL with committed migrations and an OpenAPI reference. Unit and integration tests pass (68).
- **Frontend F0–F17:** implemented against the real API. Lint, typecheck and production build pass.
- **End-to-end:** the mandatory workflow passes in Playwright (12 steps, invitation to public certificate verification), and so do the responsive checks at phone, tablet and desktop widths.
- **B14 production preparation:** Dockerfiles, compose, nginx, health checks, backup/restore, deploy/rollback scripts, CI and monitoring documentation are in `deploy/` and `.github/`. These have not yet been run against a server.

Before real users or money:
1. Configure and test the Chapa, R2, SMTP and (optional) YouTube credentials. Run one real low-value payment and refund.
2. Rehearse the deployment and a backup restore on a staging host.
3. Have the terms and privacy pages reviewed legally.
4. Complete the Amharic and Tigrinya translations.

Child accounts stay disabled until guardian consent, privacy and safeguarding requirements are met. For hosted deployment (API on Render, web app on Vercel, Neon, Cloudflare R2) follow `docs/deploy-render-vercel.md`; `deploy/README.md` covers a self-hosted Docker server.

Agent execution order:
1. Inspect both repositories, actual schemas/routes, dependency versions and existing tests.
2. Install dependencies, start PostgreSQL, validate schema and safely migrate/seed.
3. Start backend and frontend; map actual API contracts and gaps against B0–B13/F0–F17.
4. Complete backend functionality and matching frontend workflows incrementally; preserve working code.
5. Implement professional design system and replace developer-only forms.
6. Run builds, lint, typecheck, tests and browser E2E; fix root causes and visually inspect responsive layouts.
7. Complete docs, CI, production configuration and B14 release verification.
8. Report files changed, migrations, endpoints, pages, actual test results, assumptions, blockers, credentials and deployment steps.

Definition of done: all B0–B13 and F0–F17 workflows implemented with real APIs and PostgreSQL; all roles, publishing, enrollment, learning, assessment, assignment, verified payment and certificates work; no mock production behavior; responsive accessible UI; builds and tests pass; security, backup restoration and deployment verified. External credentials must be configured and tested before enabling corresponding features. Do not claim production readiness without evidence.

**Build a simple, reliable, professional learning platform today that can evolve into a lifelong education ecosystem tomorrow.**
