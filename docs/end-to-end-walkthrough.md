# End-to-end walkthrough

How to see the whole learning journey working on your machine, what is real and what is simulated in
development, and what each outside service needs before going live.

---

## 1. Start everything (once per session)

Run each server in its own terminal:

```bash
cd kstuppl-backend  && npm run dev     # API on http://localhost:4000
cd kstuppl-frontend && npm run dev     # site on http://localhost:3000
```

Load the demo content (first time only):

```bash
cd kstuppl-backend
npm run seed                       # administrator, education levels, languages (safe to repeat)
npm run seed:demo                  # demo instructor, learners and courses
npm run seed:demo -- --reset       # start the demo again from the beginning
npm run seed:demo -- --remove      # take the demo out
```

**What it creates** (about 10 seconds locally, longer against a remote database):

- 8 instructors and 18 published courses, exactly 2 in every education level, from
  kindergarten phonics to postgraduate statistics.
- One course waiting for admin review and one unfinished draft.
- About 60 real YouTube lessons (each checked to allow embedding), 9 PDF handouts, quizzes and
  graded tasks.
- About 40 learners spread over the last six months: just started, part-way through or finished.
- About 50 certificates, 55 reviews and 40 paid orders (Telebirr, CBE Birr, M-Pesa, card), plus
  a few abandoned checkouts and one refund request.
- 3 published learning paths, course announcements and contact messages for the admin inbox.

**How it's built:** instructors, courses, review, publishing and the three story learners (Hana,
Liya, Abel) go through the same code the API uses. If a business rule breaks, the seed fails, so it
also works as a quick health check. The bulk learner history is written directly with past dates,
so dashboards and reports look like a site that has been running for months.

The data is generated from a fixed random seed, so a reset always gives the same data. The seed
refuses to run when `NODE_ENV=production`.

After a reset, public pages such as the catalog can show the old data for one more page load. They
cache API results for 60 seconds, and the first visit after that triggers the refresh. Reload once.

---

## 2. Demo accounts

Every demo account uses the password **`Demo-Learner-2026`**.

| Who | Email | State | Try this |
|---|---|---|---|
| Instructor | `instructor@demo.kstuppl.test` | Selam: Algebra, Fractions, Excel | **Grading queue → grade Liya** → her certificate is issued instantly |
| Instructors | `samuel@`, `tewodros@`, `rahel@`, `meron@`, `yared@`, `kebede@`, `mekdes@demo.kstuppl.test` | Python and CV, research and statistics, business, kids, biology, TVET, finance and English | Analytics, learners list, grading queue. Rahel has a course waiting for review; Samuel has a draft |
| Learners | `<firstname>.<surname>@demo.kstuppl.test` (listed in Admin → Users) | Varied | Real-looking dashboards with progress, certificates and orders |
| Learner | `hana@demo.kstuppl.test` | 37% through Algebra | **Resume**: opens the next lesson. Download the PDF in "How this course works" |
| Learner | `liya@demo.kstuppl.test` | Everything done, final task awaiting grade | After the instructor grades her: **Certificates → Download PDF** |
| Learner | `abel@demo.kstuppl.test` | Completed, graded 92/100 | Certificate, LinkedIn button, public verification page, his 5★ review |
| Applicant | `applicant@demo.kstuppl.test` | Instructor application pending | Sign in as admin and approve or reject him |
| Admin | your `ADMIN_EMAIL` | | Approve Yonas, review "Digital Marketing Basics", see orders and reports |

---

## 3. Walk the journey (about 15 minutes)

**A. A brand-new learner (registration as it really happens)**

1. Open http://localhost:3000 → **Create account**. Use any email, real or not.
2. The verification email is **printed in the API terminal** (`DEVELOPMENT EMAIL (not delivered)`).
   Copy the link from there into the browser.
3. Onboarding asks for level and interests, then goes to the dashboard.
4. **Courses → Algebra Foundations → Enroll for free.**
5. Watch the first video. It completes on its own near the end; skipping ahead doesn't count. The
   rule is 80% of the length, or the length minus 60 seconds, whichever is less.
6. Open "How this course works", **download the PDF handout**, press **Mark as complete**.
7. Take the quiz. Answers are revealed once you pass or run out of attempts.
8. Submit the final task, as text or a file upload (PDF/JPG/PNG).

**B. The instructor**

1. Sign in as `instructor@…` → **Grading queue**. Grade Liya, and your new learner if you got that far.
2. **My courses → Algebra**: see the curriculum builder, the learners list and announcements.
3. To see the whole build flow, create a new course:
   - **New course** → Basics → Classification
   - Curriculum: add a section and lessons, paste any YouTube link (it is checked live), upload a PDF
   - Quiz and assignment → Pricing → **Submit for review**

**C. The administrator**

1. **Applications**: approve Yonas. He becomes an instructor and gets a notification and email.
2. **Courses → Awaiting review**: open "Digital Marketing Basics", approve it or request changes.
   The instructor is notified either way.
3. **Certificates**: look up Abel's code, and try revoking and reinstating it.
4. **Reports** and **Audit log**: every step above is recorded.

**D. Paid course**

"Excel for Everyday Work" costs 450 ETB. Without Chapa keys the page says payments are not
available yet. To test real checkout, see section 5.

The paid orders already in the demo are records written by the seed so that orders, revenue and
refund screens have content. Their references start with `DEMO-` and no money was involved. Don't
press "Re-verify with Chapa" or approve the demo refund with live keys configured.

---

## 4. Real vs. simulated in development

| Part | In development | What is real |
|---|---|---|
| **Video** | YouTube embed | Real. Videos are checked when added (exists, allows embedding). Completion uses the real player position. |
| **Files and PDFs** | Saved in `kstuppl-backend/storage/` | Same flow as production: the browser asks for an upload link, sends the file, the server checks the file's real type (not just the name) and size. Downloads use short-lived signed links. |
| **Email** | Printed in the API terminal | Every email is built and "sent"; only delivery is skipped. |
| **Payments** | Closed (no keys) | Never faked. With Chapa **test** keys the full checkout works locally. |
| **Certificates** | Real PDF with QR code | Stored once, verifiable at `/verify/<code>`, revocable by admins. |

---

## 5. What each service needs before going live

| Service | What to do | Env variables |
|---|---|---|
| **Database** | Managed PostgreSQL, such as Neon (already used). Run `npm run db:deploy` then `npm run seed`. | `DATABASE_URL` |
| **Email** | An SMTP provider (Brevo, Mailgun, Amazon SES or Google Workspace). Without it, nobody can verify their email or reset a password. | `EMAIL_TRANSPORT=smtp`, `SMTP_*`, `EMAIL_FROM` |
| **File storage** | A Cloudflare R2 bucket and API token. Add a CORS rule allowing `PUT` from your site's domain. | `STORAGE_DRIVER=r2`, `R2_*` |
| **Payments** | Chapa account. Use **test keys** first (test phone numbers and cards are in Chapa's dashboard), then live keys. Set the webhook URL to `https://<api-domain>/api/v1/payments/chapa/webhook`. | `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET` |
| **YouTube** | Nothing required. Instructors upload videos to their own channel as **Unlisted**. An API key is optional and only adds automatic video durations. | `YOUTUBE_API_KEY` (optional) |
| **Domain** | HTTPS for both site and API. | `APP_ORIGIN`, `API_PUBLIC_URL` |

**Testing payments locally:** put the Chapa test secret key in `kstuppl-backend/.env`, restart the
API, sign in as Hana and buy the Excel course. After paying on Chapa's page you return to the site,
which confirms the payment with Chapa directly, so no webhook or tunnel is needed for this test.

---

## 6. Known limits (decide before launch)

These are not bugs. Each one is a product decision.

1. **Paid videos on YouTube can be shared.** Anyone with an unlisted link can watch it. That's
   fine for launch: the value is the structure, quizzes, grading and certificate, not the bare
   video. If you later sell premium video, move those lessons to a private video host with signed
   playback (Bunny Stream or Cloudflare Stream).
2. **No questions under lessons.** Learners can't ask the instructor about a specific lesson yet.
   This is the most-requested feature on real course platforms and the best next addition.
3. **No instructor payouts.** Payments go to the platform's Chapa account and there is no revenue
   share ledger. If external instructors will be paid per sale, you need this before inviting them.
4. **No reminder emails for inactive learners.** There's no "you stopped at lesson 4" nudge yet.
   It's a scheduled job and the cheapest way to raise completion rates.
5. **Partly translated.** Public pages, the player and the learner dashboard are in Amharic and
   Tigrinya. Quiz, assignment, instructor and admin screens are still English only.
