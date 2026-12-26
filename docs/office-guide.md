# Office guide

How the office part of KSTUPPL works: students, payments, SMS, income and expenses.

## 1. First setup (super administrator)

Do these once, in this order:

1. **Office setup → Branches.** Check the list and add your own branches. Each has a short code that becomes part of the student ID, for example `PTIH-SH-000123`.
   - If you will import old students later, set **Next student number** of each branch above the last number used in the old system. New students then never get an old number.
2. **Office setup → Payment types.** For each type, choose whether it **reduces the program balance**. Monthly and Premium do. Registration and Certificate do not.
3. **Office setup → Payment methods** and **Education levels.** Add or switch off entries.
4. **Programs.** Add each training program with its fees and length. If it also has an online course on this site, link it. The course then opens for the student when the registration becomes active.
5. **Settings → Office.** Enter the office name and phone. They appear on receipts and in SMS messages.
6. **Users & invitations.** Invite registrars. Choose a branch to limit a person to it, or leave it empty for all branches.

Entries already used by a student or payment cannot be deleted. Switch them off, and they disappear from the dropdowns while old records keep them.

## 2. Who can do what

| Work | Super admin | Admin | Registrar & Cashier |
|---|---|---|---|
| Register and edit students, record payments, send SMS | yes | yes | yes, own branch only if one is set |
| Void a payment | yes | yes | off at first |
| Branches, programs, payment types and methods | yes | yes | no |
| Income, expenses and finance report | yes | yes | no |
| Edit the automatic SMS texts | yes | yes | no |
| Give the registrar role, change settings and permissions | yes | no | no |

A super administrator can change the Admin and Registrar columns in **Admin permissions**.

## 3. Registering students

- **By staff:** Students → Register student. Only name, phone and branch are required. Use **Create login** later if the student should also learn online.
- **By the student:** they sign up on the site with phone and branch, and may choose a program. The request appears under **Waiting for approval** on the Students page. It becomes active when staff approve it or record the first payment.
- If someone signs up with an email that staff already registered, the two records are joined after the person confirms that email address.

The eye icon opens everything about one student: information, programs and progress, payments, online courses, SMS and history.

## 4. Payments

- Choose the type and program. The form shows the balance and the next amount due.
- Partial and advance payments work. The next due date is calculated from the plan, the start date and the total paid.
- **A payment cannot be edited.** If it is wrong, void it with a reason and enter it again. The voided one stays visible but is not counted.
- **Due & overdue** lists students from 5 days before the due date.
- Putting a program **on a break** moves its later due dates forward by the length of the break.
- A student who is overdue keeps access to the online course. Cancel the program to close it.

### Paying online with Chapa

When online payments are on, a student whose program is **Studying** or **On break** sees **Pay online** on **My learning → Training**.

- The amount is filled in with what is due now. The student can change it, from 10 ETB up to the full balance.
- They pay on Chapa's page (telebirr, CBE Birr, bank or card) and come back to a page that shows the receipt and the new balance.
- The confirmed payment becomes a normal receipt of the student's branch, with method **Chapa** and "received by" **Online (Chapa)**. The balance, the payment SMS, the payments list and the finance report all update by themselves.
- If the office takes cash while a Chapa payment is still open, both are recorded, because both were really paid. Refund the extra yourself.
- **Refunds of training fees:** void the receipt on **Student payments**, then refund the money in the Chapa dashboard. The website refunds only online course purchases.

## 5. SMS

| Message | When |
|---|---|
| Welcome | a student is registered |
| Payment receipt | a payment is recorded |
| Login link | staff create a login for a student |
| Due soon | 5 days before a payment is due, once |
| Overdue | once a week, at most 3 times for one due date |

- Edit the texts or switch them off under **SMS → Automatic messages**.
- **SMS → Connection** shows whether SMS is on, the credit left at Geez SMS, and sends a test message to any phone. Use it after you change the token.
- Due soon and Overdue also need **Settings → Office → daily reminders**, which is **off** at first. Check the Due & overdue list before you switch it on.
- **SMS → Send** writes to one student, a filtered group or any number. Messages with Amharic or Tigrinya letters are shorter: 70 characters per SMS instead of 160.
- Reminders go out between 8:00 and 18:00, Addis Ababa time. A failed SMS never stops a payment or registration. It is shown as failed in the history.

## 6. Income, expenses and the finance report

Enter only money that is **not** a student payment under **Income & expenses**, such as hall rent or donations. Student payments (including training fees paid online) and online course sales (less refunds) are added to the report automatically, so nothing is counted twice.

## 7. Moving the old students and payments

Do this last, when the new system is live and the branches, programs and payment types are ready. You need a computer with this project, and a backup of the new database.

1. Firebase console → Realtime Database → ⋮ → **Export JSON**. Keep the file outside the project folder. It contains personal data.
2. Choose the database. The tool uses `DATABASE_URL` from `kstuppl-backend/.env`, or from the terminal if you set it there (PowerShell: `$env:DATABASE_URL = '...'`). It prints the database name and server first. **Check that line every time.**
3. Look at a preview. It changes nothing:

   ```bash
   cd kstuppl-backend
   npm run import:legacy -- --file C:/safe/export.json
   ```

4. Solve what it lists under "Solve these first". Either create the missing entries in the office pages, or use an option:

   | Option | Use |
   |---|---|
   | `--map map.json` | old names that are written differently now |
   | `--default-branch SH` | old students without a branch |
   | `--create-programs` | create missing programs, closed for new students and without a price |
   | `--completed-before 2025-06-01` | students registered before this day arrive as completed |
   | `--report C:/safe/report.txt` | where the list of things to check is written |

   Example of `map.json` (`null` leaves a course out):

   ```json
   { "courses": { "Web dev": "Web Development", "Old test": null }, "branches": {}, "types": {}, "methods": {} }
   ```

5. Read the report: numbers used twice, missing phones, payments not marked as paid, and so on.
6. Run the same command again with `--apply` to save.
7. Delete the export and the report.

Good to know:

- Old ID numbers are kept. If two students had the same number, the second gets a new one.
- Running it again is safe. Records already imported are skipped.
- No SMS is sent.
- The old system has no reliable fees, so programs arrive as **fee not set**, without a due date, until staff enter the fee.

## 8. For the person who runs the server

| Variable (API) | Value |
|---|---|
| `SMS_TRANSPORT` | `geez` to send, `disabled` to switch SMS off, `log` for development only |
| `GEEZSMS_TOKEN` | the token from Geez SMS. Keep it only in the server settings |
| `GEEZSMS_SHORTCODE_ID` | optional, if Geez SMS gave you a short code |
| `CHAPA_SECRET_KEY` | Chapa dashboard → Settings → API → secret key (`CHASECK_TEST-…` to test, `CHASECK-…` live) |
| `CHAPA_WEBHOOK_SECRET` | the same text you type as "secret hash" in Chapa dashboard → Settings → Webhooks |

**Chapa, step by step**

1. Put the **test** secret key on the server and restart it.
2. In the Chapa dashboard, under Settings → Webhooks, set the URL `https://<your API address>/api/v1/payments/chapa/webhook` and a secret hash. Put the same secret hash in `CHAPA_WEBHOOK_SECRET`.
3. In KSTUPPL, turn on **Settings → Commerce → Accept online payments**.
4. Pay once as a student with Chapa's test card `4200 0000 0000 0000` (expiry 12/34, CVV 123) or test phone `0900123456`.
5. When that works, replace the test key with the **live** key. Test and live payments cannot see each other.

The browser never sees the Chapa key. A payment counts only after the API has asked Chapa itself. The webhook and a check every 15 minutes catch students who close the page before they return.

- The API checks reminders every hour by itself. If it sleeps on your hosting plan, run `npm run sms:reminders` once a day in office hours (`node dist/jobs/sms-reminders.js` in the production image). Running it twice does not send twice.
- Live updates connect the browser straight to the API at `/live`. If that connection is blocked, pages refresh every 60 seconds instead.
