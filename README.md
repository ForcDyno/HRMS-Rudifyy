# HRMS - Complete package

Web admin panel + employee mobile app (Expo) + Node.js/Express backend + PostgreSQL.

## App runs on Expo SDK 58 (matches the Expo Go from the Play Store / App Store)
Needs **Node.js 22.13 or newer** (install the current LTS from nodejs.org). In `app/` run `npm install --legacy-peer-deps`, then `npx expo start -c` (or `npx expo start --tunnel -c` if WiFi blocks it).
If Expo Go ever says the project is incompatible, the SDK in `app/package.json` (`expo`) differs from the Expo Go version: upgrade with `npx expo install expo@latest --fix`.

## IMPORTANT after updating (fixes "NaN%", "undefined", "Something went wrong")
The web pages and the app are updated together with the server. If the old server keeps running, new pages call API routes it does not have and show
`NaN%`, `undefined`, empty dropdowns or "Something went wrong". So after copying these files: **stop the backend (Ctrl+C), run `npm install` in `backend/`
and `npm start` again, then hard-refresh the browser (Ctrl+Shift+R)**. For the app run `npm install` in `app/` (new package: expo-image-picker) and `npx expo start -c`.
The database needs no manual change: new columns are added automatically when the server starts.

## What is inside
- `backend/`  server, web pages (`backend/public`), module engine (`generic.js`, `modules.js`)
- `app/`      employee mobile app (React Native / Expo)
- `schema.sql` database for a FRESH install. (`migration_*.sql` are only for upgrading an older database.)
- `TESTING_CHECKLIST.md` what to test, step by step

## First-time setup on your computer
1. Install Node.js 20+ and PostgreSQL.
2. Create the database: `createdb hrms` then `psql hrms -f schema.sql`
3. `cd backend && npm install && cp .env.example .env` and fill in `.env`
   - `DATABASE_URL`, `JWT_SECRET` (long random text), `ADMIN_EMAIL`, `ADMIN_PASSWORD`
   - leave `S3_BUCKET` empty for local testing (selfies are saved in `backend/uploads`)
4. `npm start` and open http://localhost:3000 (log in with ADMIN_EMAIL / ADMIN_PASSWORD).
   All other tables are created automatically when the server starts.
5. Set your office location: Admin panel > Office > Edit (paste coordinates from Google Maps).
6. Mobile app: `cd app && npm install`, set `API` in `App.js` to `http://YOUR-COMPUTER-IP:3000/api`,
   run `npx expo start` and scan the QR code with Expo Go (same WiFi).
   Field-staff background tracking on Android needs a dev build: `npx expo run:android`.

## Pages (all under http://localhost:3000)
| Page | Purpose |
|---|---|
| `/` | Admin panel: attendance, payroll, leaves, live map, office |
| `/dashboard.html` | Dashboard with counts and the menu for every module. Every card opens the matching list |
| `/profile.html` | My profile: photo (upload from the computer), basic / work / bank details, edit contact numbers, change password. Same data as the app |
| `/me.html` | **Employee portal**: own attendance (month calendar + %), leaves (balance, apply, history), WFH, holidays (read only), payslips. Employees see only this, My profile, My expenses, Helpdesk and Announcements; every admin page sends them back here |
| `/today.html` | Today's attendance: Everyone / Present / In office / WFH / On leave / Not checked in, with search (opened from the dashboard cards) |
| `/staff.html` | Employee list first (search + filter, `?f=active`). The add form opens only with the **+ Add employee** button |
| `/access.html` | Access and roles (admin only): who is admin / HR, and how many more can be added |
| `/developer.html` | Software provider only: set how many admin and HR accounts this company may have |
| `/policy.html` | Leave types (carry forward or lapse), WFH limit and WFH approvals |
| `/settings.html` | Weekly off (Saturday policy) and company holidays |
| `/reports.html` | Monthly attendance report + CSV |
| `/module.html?m=NAME` | Departments, shifts, jobs, candidates, announcements, expenses, helpdesk, checklists, resignations, adjustments |
| `/letter.html` | Offer / joining / experience / relieving letters |

## Roles and access limits
- **main admin**: the first admin created on the server (`ADMIN_EMAIL`). Cannot be removed, deactivated or changed by anyone else. Only the main admin gives or removes **admin** access.
- **admin**: everything else; can give or remove **HR** access; the only role that sets the WFH monthly limit.
- **hr**: manages employees, leaves, WFH approvals, payroll, all modules. Cannot give HR or admin access.
- **manager**: sees dashboard/reports and Live tracking (only admin, HR and manager can open Live tracking); first approver of his team's expenses (set him as the employee's *reporting manager*).
- **employee**: uses the mobile app (own attendance, leave, WFH, payslips, expenses, helpdesk...).

Admin, HR and manager also see the same **Dashboard** inside the mobile app (extra tab), and they check in and out in the app like everyone else.
They are counted in the company headcount and in the attendance report.

**How many admins / HR a company can have** is set by you (the software provider), not by the company:
1. Put a long secret in `DEVELOPER_KEY` in `backend/.env` and restart the server.
2. Open `/developer.html`, enter the key, set the number of admin and HR accounts for this company, Save.
3. The company's main admin then gives access to employees under **Access and roles** (or `/staff.html`) until the limit is used.
A limit cannot be set lower than the accounts already active. Deactivating an HR / admin frees a seat. Default if you never set it: 2 admins, 5 HR.
Each company runs on its own server and database, so the limit belongs to that server.

## Monthly attendance (mobile app)
Home shows the month's attendance in percent. Tap it to see a calendar; tap any day for check-in and check-out (date and time), active hours, late, WFH, leave or holiday.
**Percent = days present / working days so far.** Weekly offs, holidays and approved-leave days are not counted as working days; today is counted only after check-in;
a day worked on a weekly off is shown but not added (so the percent can never go above 100). API: `GET /api/attendance/month?month=YYYY-MM`.
All "today" calculations use the company time zone (`TZ` in `.env`, default Asia/Kolkata).

## Optional demo data
`cd backend && node seed_demo.js` adds 6 fake employees with history. Remove with `node seed_demo.js --remove`.

## Going live on AWS (when approved)
1. **RDS** PostgreSQL: `psql $DATABASE_URL -f schema.sql`
   (or `pg_dump hrms > hrms.sql` locally and restore it on RDS to keep your test data).
2. **S3** private bucket for selfies (Block public access ON). Copy old selfies: `aws s3 sync backend/uploads s3://YOUR-BUCKET`
3. **EC2** (Ubuntu + Node 20): copy `backend/`, `npm install`, attach an IAM role with `s3:PutObject` and `s3:GetObject` on the bucket.
4. `.env`: set `DATABASE_URL` (RDS), `S3_BUCKET`, `AWS_REGION`, a NEW strong `JWT_SECRET` and `ADMIN_PASSWORD`.
5. `npm i -g pm2 && pm2 start server.js --name hrms && pm2 save`
6. Nginx + free SSL (certbot). **HTTPS is required for the mobile app's camera and GPS.**
7. In `app/App.js` set `API` to `https://your-domain.com/api`, then build the app for the stores.

## Known limits (not built)
Email/SMS/WhatsApp notifications, biometric devices, full & final settlement, file uploads for employee documents/resumes,
automatic payroll deduction for late/half-day (the report only shows them), per-manager visibility (managers see all records in their modules).

## Look and feel
Every web page shares `backend/public/ui.css` (design) and `backend/public/shell.js` (sidebar + top bar).
To give a customised admin page (`index.html`) the same look, add `<link rel="stylesheet" href="/ui.css">` before `</head>`
and `<script src="/shell.js"></script>` before `</body>`.

## Hosting without AWS (50 employees is small)
AWS is optional. One small always-on Linux server (any VPS, or an office PC/mini-server) is enough for PostgreSQL + this Node app + selfies on disk.
1. Install Node 20, PostgreSQL, Nginx, certbot (free HTTPS). Keep `S3_BUCKET` empty: selfies are saved in `backend/uploads` and are only reachable through short-lived signed links.
2. `psql ... -f schema.sql`, copy `backend/`, set `.env`, run with `pm2 start server.js --name hrms`.
3. Point a domain at the server and run certbot. The phone app needs `https://` for camera/GPS outside your own WiFi.
4. Backups are the part you must not skip: a nightly cron such as `pg_dump hrms | gzip > /backup/hrms-$(date +%F).sql.gz` plus a copy of `backend/uploads`, stored on a different machine or drive.
5. Stay on PostgreSQL. The app is built on relational data (payroll, leave balances, reports); moving to MongoDB would mean rewriting the backend and gives no benefit at this size.

## Google sign-in (optional)
Needs a Google Cloud project: create OAuth client IDs (Web, Android with package `com.company.hrms` + SHA-1, iOS), put them in `GOOGLE_CLIENT_IDS` on the server
and in the `GOOGLE` block at the top of `app/App.js`. Only employees already added by HR can sign in. It does not work inside Expo Go; use a dev build (`npx expo run:android`).

## Mobile app: menu, profile, Home tiles
- **Three-lines menu** (top left): your photo, name and ID, a **Search** box, every section (Attendance, Leave, Payslips, Dashboard for managers, Profile and all More sections) and LOGOUT.
- **Profile** (menu or the Profile tab): tap the photo to take one or choose from the gallery. Shows Basic, Work, Emergency and Bank details from the employee record (bank account is masked). The pencil edits contact number and emergency contact; everything else is changed by HR on the web.
- **Home tiles**: tap **+** to add or remove tiles; long-press a tile to remove it. Tiles show live counts (attendance %, pending leave, payslips, open tasks/tickets...). Your choice is saved on the phone per user.
- **More**: every card shows a count and a bookmark; tap the bookmark to put that card on Home.
- API used: `GET/PUT /api/profile`, `POST /api/profile/photo`, `GET /api/home/counts`, `GET /api/today` (managers).

## Web: search and page memory
- Every page has a **Search this page** box in the top bar (press `/` to jump to it). It filters the tables and lists on that page while you type. Today's attendance and Employees keep their own search box.
- **Attendance and payroll** remembers the tab you are on: the address shows `/#live`, `/#pay`, `/#lv` and so on, so refreshing (F5) stays on Live tracking, Payroll, etc. Opening the page from the sidebar returns to the last tab you used.
- Click your name or photo in the top bar, or **My profile** in the sidebar, to open your profile.

## Expenses
- A supporting document (photo / PDF of the bill) is **compulsory** when submitting.
- Flow: employee submits -> **Pending manager** (reporting manager approves) -> **Pending HR** (HR/admin approves) -> Approved -> HR marks Paid. Rejecting needs a reason.
- If the employee has no active reporting manager, the claim goes straight to HR.
- The Work (tasks, assets, visitors) and Growth (goals, reviews, training) sections were removed. Their old database tables are kept but not reachable.
