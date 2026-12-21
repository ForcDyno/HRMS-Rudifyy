# Testing checklist (tick each box)

Use 1 admin account, 1 HR account and 2 employee accounts (create them in Manage Staff).
Always test employee actions from the phone app, admin/HR actions from the web.

## 1. Setup and login
- [ ] Server starts with no error, admin can log in at `/`.
- [ ] Wrong password shows an error. Employee login works in the app.
- [ ] Office tab: set real office coordinates and radius (50 m).

## 2. Employees (`/staff.html`)
- [ ] Add employee with the code field blank: an ID like EMP0001 is generated.
- [ ] Edit an employee (department, manager, shift, bank details, emergency contact) and save.
- [ ] Deactivate an employee: they can no longer log in, and an already logged-in app stops working.
- [ ] Set status "terminated": the account is deactivated automatically.
- [ ] Reset password: a temporary password is shown and works in the app.
- [ ] In the app > Account: change password (needs 8+ characters); old password no longer works.
- [ ] HR cannot edit or reset an admin account.

## 3. Attendance (app + admin panel)
- [ ] Check-in without a selfie is not possible; with a selfie inside the radius it works.
- [ ] Check-in far from the office shows "You are Xm away from the office".
- [ ] Second check-in on the same day is refused. Check-out works.
- [ ] Admin Attendance tab shows time, distance and selfie links (In / Out).

## 4. WFH
- [ ] Admin sets the monthly limit in `/policy.html`; HR sees it but cannot change it.
- [ ] Employee requests WFH in the app (date + reason). Request beyond the limit is refused.
- [ ] HR approves; on that day the employee can check in away from the office (selfie still required).
- [ ] HR cannot approve more requests than the limit.

## 5. Leave
- [ ] Add/edit leave types in `/policy.html` (paid/unpaid, days per month, carry forward or lapse).
- [ ] Employee balance shows correctly in the app and on `/policy.html`.
- [ ] Applying for more days than available is refused (a lapse type is limited per month).
- [ ] Approve/reject in the admin Leaves tab; status changes in the app.
- [ ] An approved unpaid leave reduces paid days in payroll.

## 6. Holidays and payroll
- [ ] `/settings.html`: add a holiday and set the Saturday policy.
- [ ] Payroll tab: save a salary structure, generate the month, open a payslip.
- [ ] Check by hand: paid days, PF (12% of basic, max basic 15,000), ESI, net pay.
- [ ] Add a Bonus / Deduction in Dashboard > Bonus / Overtime, regenerate: net pay changes.
- [ ] Dashboard > Bank transfer file: CSV has name, bank, account, IFSC, net pay.
- [ ] Employee sees the payslip in the app (Payslips tab).
- [ ] Have an accountant/CA confirm the PF/ESI/TDS rules for your company.

## 7. Reports
- [ ] `/reports.html`: present, WFH, absent, late, half-day, early out, overtime, hours. Download CSV and open in Excel.
- [ ] Assign a shift to an employee and check that "late" follows that shift's start time.

## 8. Field staff tracking
- [ ] Mark an employee as Field staff; in the app (dev build) start Duty Tracking.
- [ ] Admin Live Tracking shows the dot moving (green = seen in last 10 min); "Show route" draws the day's path.

## 9. Modules (Dashboard sidebar)
- [ ] Departments, Shifts: create and edit.
- [ ] Announcements: post one, check the employee sees it in the app (More tab).
- [ ] Expenses: submitting without a bill photo/PDF is refused; with one it shows 'Pending manager'. The reporting manager approves, then HR approves and marks Paid; reject needs a reason; employee sees the status.
- [ ] Live tracking tab is visible only to admin/HR/manager; map pins show the profile photo and hover shows name + current place.
- [ ] Sidebar has no Work / Growth sections.
- [ ] Helpdesk: employee raises a ticket, HR responds and resolves it.
- [ ] Tasks: manager assigns a task; employee changes status to Done in the app.
- [ ] Assets: assign a laptop to an employee; employee sees it under Assets.
- [ ] Goals and Reviews: employee adds a goal and self-appraisal; manager adds feedback and rating.
- [ ] Onboarding/Offboarding: HR adds checklist items for an employee; employee ticks them done.
- [ ] Resignations: employee submits; HR accepts; employee status becomes "resigned".
- [ ] Jobs and Candidates: add a job, add a candidate, set stage "Selected", click "Convert to employee".
- [ ] Training, Visitors: add records.
- [ ] Letters: generate an offer and an experience letter and print to PDF.

## 10. Security checks
- [ ] Employee in the app > More does NOT list Visitors or Candidates.
- [ ] An employee cannot open `/staff.html` data (shows "log in" or an error) and cannot see other employees' expenses.
- [ ] After deactivating a user, their old login stops working immediately.
- [ ] Change the default `ADMIN_PASSWORD` and `JWT_SECRET` before showing anyone outside the team.

## 11. Before AWS
- [ ] Take a backup: `pg_dump hrms > hrms.sql` and copy `backend/uploads`.
- [ ] Note every bug you find (screenshot + what you did) and send it over.

## 7. Monthly attendance, dashboard and access (new)
- [ ] Dashboard (web and app): present, on leave and not-checked-in add up to the active employees, and the percent never goes above 100.
- [ ] An employee on approved leave who still checks in is counted as present, not on leave.
- [ ] Admin and HR check in from the app; they appear in the Attendance tab and in the attendance report.
- [ ] App Home: attendance percent card. Tap it: calendar of the month; tap a day: check-in and check-out with date and time, active hours.
- [ ] Previous month arrow works; the next arrow is disabled on the current month. A day with no check-out shows "Missing".
- [ ] Admin, HR and manager see a Dashboard tab in the app with the same numbers as the web dashboard. Employees do not.
- [ ] `/developer.html`: wrong key is refused; correct key sets the admin and HR limits.
- [ ] Main admin gives HR access until the limit is used; the next one is refused with a clear message. Removing access frees a seat.
- [ ] A normal admin cannot give admin access, and cannot change or reset the main admin. HR cannot give HR or admin access.

## Update v3 checks
1. Restart the backend, hard-refresh the browser. Dashboard shows a real percent (no NaN) and no "undefined".
2. Dashboard cards: Active employees opens the list (no add form); Present / On leave / legend items open Today's attendance with the matching filter; Leave requests opens the Leaves tab.
3. Click any item low in the web sidebar: the sidebar stays where it was and the current section stays visible.
4. Access and roles: employee and role dropdowns are filled; People with access lists the admins/HR.
5. App Profile: add a photo (camera and gallery), see Basic / Work / Emergency / Bank details, edit contact number, pull down to refresh.
6. App menu: open with the three lines, search "leave", tap a result, LOGOUT works.
7. App Home: Attendance card shows the percent; tap + to add a tile, remove one with long-press, restart the app and check the tiles are remembered.
8. App More: every card shows a count; bookmark a card and see it on Home.

## Update v4 checks
1. Open Live tracking and press F5: you stay on Live tracking. Same for Payroll and Leaves.
2. Type in the top search box on Employees, Reports, Leave and WFH, any module page: rows filter live; a message shows when nothing matches.
3. My profile (sidebar or top bar): upload a photo, edit contact numbers, change password. The photo also shows in the app and in the top bar.
4. Attendance tab: date arrows and Today button, Present / Absent counts, status badges.

## Update v6 checks (Office tab)
1. Click Edit on an office, change the radius, press Update office: the same row changes, no new row appears.
2. Delete works for an office with no employees; with employees it explains what to do first.
3. Saving the same office twice is refused. If old duplicates exist, the Remove duplicate offices button appears.

## Update v7 checks (office location)
1. Admin in the app: Profile > Office location > stand inside the office > Set my current location as office. Then check in as an employee: it works.
2. A too-far check-in now shows your phone location, the saved office location and the distance.
3. Web Office tab: Use my current location fills the coordinates (laptop location can be off; the phone is more exact).

## Employee web portal
- [ ] Employee login on the website lands on My portal; the menu has no admin pages; opening /settings.html or /staff.html returns to My portal.
- [ ] Attendance, Leaves (apply + history), WFH, Holidays and Payslips tabs work.
- [ ] App: Expenses > New shows 'Attach document' and a bill photo can be chosen.
