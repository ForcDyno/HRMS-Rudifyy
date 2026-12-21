<p align="center">
  <img src="backend/public/brand/logo-full.png" alt="Rudifyy HRMS" width="260">
</p>

<h3 align="center">Attendance, leave, payroll and field tracking for growing teams, in one simple system.</h3>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-Express-1f43b3?logo=node.js&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-database-0eb6d3?logo=postgresql&logoColor=white">
  <img alt="Expo" src="https://img.shields.io/badge/Expo-React%20Native-142a5c?logo=expo&logoColor=white">
  <img alt="Google Sign-In" src="https://img.shields.io/badge/Google-Sign--In-1cbf8a?logo=google&logoColor=white">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-installable-1f43b3">
  <img alt="Status" src="https://img.shields.io/badge/status-production%20ready-1cbf8a">
</p>

---

## Table of contents

1. [What is Rudifyy HRMS?](#1-what-is-rudifyy-hrms)
2. [Feature map](#2-feature-map)
3. [System architecture](#3-system-architecture)
4. [Roles and access](#4-roles-and-access)
5. [Project flows](#5-project-flows)
   - [5.1 Sign-in](#51-sign-in-password-or-google)
   - [5.2 Daily attendance](#52-daily-attendance)
   - [5.3 Leave](#53-leave)
   - [5.4 Work from home](#54-work-from-home-wfh)
   - [5.5 Expenses](#55-expenses-manager-first-then-hr)
   - [5.6 Payroll](#56-payroll)
   - [5.7 Live field tracking](#57-live-field-tracking)
   - [5.8 Employee lifecycle](#58-employee-lifecycle)
   - [5.9 Safe for many users at once](#59-safe-for-many-users-at-once)
   - [5.10 A day with Rudifyy](#510-a-day-with-rudifyy)
6. [Data model](#6-data-model)
7. [Project structure](#7-project-structure)
8. [Tech stack](#8-tech-stack)
9. [Getting started](#9-getting-started)
10. [Configuration](#10-configuration)
11. [API overview](#11-api-overview)
12. [Tools and scripts](#12-tools-and-scripts)
13. [Security design](#13-security-design)
14. [Deployment](#14-deployment)
15. [Testing](#15-testing)
16. [Roadmap and known limits](#16-roadmap-and-known-limits)
17. [Developers and contact](#17-developers-and-contact)

---

## 1. What is Rudifyy HRMS?

Rudifyy HRMS replaces spreadsheets, WhatsApp approvals and paper registers with one system:

- Employees use a **mobile app** (and a web portal) to mark attendance, apply for leave, request WFH, claim expenses and read payslips.
- Managers approve what their team asks for.
- HR and admins run people operations, payroll and reports from a **web admin panel**.
- Field teams share their live location so the office always knows who is where.

Everything is stored in **your own PostgreSQL database**. No third-party HR service holds your employees' data.

```text
 ┌──────────────┐     ┌───────────────┐     ┌────────────────┐
 │  Employee    │     │  Manager      │     │  HR / Admin    │
 │  mobile app  │ ──▶ │  approves     │ ──▶ │  payroll,      │
 │  & web       │     │  team requests│     │  reports, setup│
 └──────────────┘     └───────────────┘     └────────────────┘
          │                    │                      │
          └────────────────────┴──────────────────────┘
                               ▼
                 Node.js API  ──▶  PostgreSQL
```

## 2. Feature map

| Area | What it does | Who uses it |
|---|---|---|
| **Attendance** | Check in / out with a **compulsory selfie** and GPS inside the office radius. Fake-location and poor-GPS checks. Manual correction by HR. | Everyone, HR |
| **Shifts and reports** | Shift timings, late / half-day / early check-out / overtime, monthly report with CSV export, "Today" view. | HR, Manager |
| **Leave** | Paid and unpaid leave types, days per month, **carry forward or lapse**, balance check, approve / reject. | Everyone, HR |
| **WFH** | Request with a reason, monthly limit set by admin, approval by HR, office-radius check skipped on approved days (selfie still needed). | Everyone, HR |
| **Holidays and weekly off** | Company holidays, Saturday policy (working, 2nd and 4th off, all off). Used by leave, payroll and reports. | HR |
| **Payroll** | Salary structure, PF and ESI, professional tax, TDS, bonus / overtime / deductions, payslip view and PDF, bank transfer CSV. | HR, Employee |
| **Expenses** | Bill upload is **compulsory**. The reporting manager approves first, then HR, then it is marked paid. | Everyone |
| **Live tracking** | Field staff share location while on duty. Map with photo pins and day-wise route history. | Admin, HR, Manager |
| **Hiring** | Job postings, candidate pipeline, **convert a selected candidate into an employee** in one click. | HR |
| **Onboarding / offboarding** | Checklists, resignation requests, exit status. | HR, Employee |
| **Company** | Announcements, helpdesk tickets, departments, HR letters (offer, joining, experience, relieving). | Everyone, HR |
| **Access control** | Roles, a main admin, and limits on how many admins / HRs can exist (set by the software provider). | Admin |
| **Sign-in** | Email and password, or **Continue with Google** for emails already added by HR. | Everyone |
| **PWA** | The website can be installed on a phone's home screen. | Everyone |

## 3. System architecture

```mermaid
flowchart LR
  subgraph CLIENTS["📱 Clients"]
    APP["Employee mobile app<br/>Expo / React Native"]
    WEB["Admin and HR web panel<br/>HTML + JavaScript"]
    PWA["Installable web app<br/>PWA"]
  end
  subgraph EDGE["🔒 Edge"]
    PROXY["HTTPS reverse proxy<br/>Caddy / Nginx / IIS"]
  end
  subgraph SERVER["⚙️ Node.js API · Express"]
    AUTH["Auth and roles<br/>JWT"]
    CORE["Attendance · Leave · WFH<br/>Payroll · Reports"]
    MOD["Module engine<br/>expenses · helpdesk · hiring · more"]
    TX["Transactions and locks"]
  end
  subgraph DATA["🗄️ Data"]
    PG[("PostgreSQL")]
    FILES[("Selfies, bills, photos<br/>server disk or Amazon S3")]
  end
  subgraph EXT["🌐 External"]
    GOOG["Google Sign-In"]
    OSM["OpenStreetMap map tiles"]
  end
  APP & WEB & PWA --> PROXY --> AUTH
  AUTH --> CORE
  AUTH --> MOD
  CORE --> TX
  MOD --> TX
  TX --> PG
  CORE --> FILES
  MOD --> FILES
  AUTH -. verifies ID token .-> GOOG
  WEB -. loads tiles .-> OSM
  classDef client fill:#e8edfb,stroke:#1f43b3,color:#142a5c;
  classDef edge fill:#fff4d6,stroke:#b7791f,color:#5c3b06;
  classDef srv fill:#dff6fb,stroke:#0eb6d3,color:#08516b;
  classDef data fill:#e1f3e8,stroke:#1cbf8a,color:#14532d;
  classDef ext fill:#f1f1f4,stroke:#8a96a8,color:#41506a;
  class APP,WEB,PWA client
  class PROXY edge
  class AUTH,CORE,MOD,TX srv
  class PG,FILES data
  class GOOG,OSM ext
```

## 4. Roles and access

```mermaid
flowchart TD
  DEV["🧰 Software provider<br/>sets the maximum number of admins and HRs<br/>(Developer page, protected by DEVELOPER_KEY)"]
  OWN["👑 Main admin (owner)<br/>the only one who can create or change admins"]
  ADM["🛡️ Admin<br/>full control of the system"]
  HR["🧑‍💼 HR<br/>people, leave, payroll, hiring, reports"]
  MGR["👔 Manager<br/>team attendance, approvals, live map"]
  EMP["🙂 Employee<br/>own attendance, leave, WFH, expenses, payslips"]
  DEV --> OWN --> ADM --> HR --> MGR --> EMP
  classDef a fill:#142a5c,color:#fff,stroke:#142a5c;
  classDef b fill:#1f43b3,color:#fff,stroke:#142a5c;
  classDef c fill:#0eb6d3,color:#fff,stroke:#08516b;
  classDef d fill:#1cbf8a,color:#fff,stroke:#0f7a57;
  class DEV a
  class OWN,ADM b
  class HR,MGR c
  class EMP d
```

| Capability | Employee | Manager | HR | Admin |
|---|:--:|:--:|:--:|:--:|
| Own attendance, leave, WFH, expenses, payslips | ✅ | ✅ | ✅ | ✅ |
| Approve expenses of people who report to them | – | ✅ | ✅ | ✅ |
| Live tracking map | – | ✅ | ✅ | ✅ |
| Attendance reports and dashboard | – | ✅ | ✅ | ✅ |
| Approve leave and WFH | – | ✅ (leave) | ✅ | ✅ |
| Add and edit employees, reset passwords | – | – | ✅ | ✅ |
| Payroll, salary structure, bank file | – | – | ✅ | ✅ |
| Leave types, holidays, shifts, hiring | – | – | ✅ | ✅ |
| WFH monthly limit | – | – | – | ✅ |
| Create or change admin accounts | – | – | – | Main admin only |

> Every request re-checks the user's current role and status in the database, so a deactivated or demoted user loses access immediately.

## 5. Project flows

### 5.1 Sign-in (password or Google)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant C as App or Web
  participant S as Node API
  participant G as Google
  participant DB as PostgreSQL
  alt Email and password
    U->>C: Enter email and password
    C->>S: POST /api/auth/login
    S->>DB: Find the active employee by email
    S->>S: Compare the bcrypt hash
  else Continue with Google
    U->>C: Tap Continue with Google
    C->>G: Google consent screen
    G-->>C: ID token
    C->>S: POST /api/auth/google
    S->>G: Verify the token and the client ID
    S->>DB: Is this email registered and active?
  end
  alt Registered and active
    S-->>C: 7 day token and user info
    C-->>U: Dashboard opens
  else Not registered or wrong password
    S-->>C: Clear error message
    C-->>U: Ask HR to add your email
  end
```

Google sign-in never creates accounts by itself. HR adds an employee first; Google then simply proves who that person is.

### 5.2 Daily attendance

```mermaid
flowchart TD
  START(["👆 Employee taps Check in"]) --> SELFIE["📸 Take a selfie<br/>(compulsory)"]
  SELFIE --> GPS["📍 Read GPS position and accuracy"]
  GPS --> MOCK{"Mock or fake<br/>location?"}
  MOCK -- Yes --> R1[/"❌ Rejected: fake location"/]
  MOCK -- No --> ACC{"GPS accuracy<br/>good enough?"}
  ACC -- No --> R2[/"❌ Move to an open area and retry"/]
  ACC -- Yes --> WFH{"Approved WFH<br/>today?"}
  WFH -- Yes --> DUP
  WFH -- No --> RAD{"Inside the<br/>office radius?"}
  RAD -- No --> R3[/"❌ You are X metres from the office"/]
  RAD -- Yes --> DUP{"Already checked in<br/>today?"}
  DUP -- Yes --> R4[/"❌ Already checked in"/]
  DUP -- No --> SAVE[("✅ Save time, distance and selfie")]
  SAVE --> LATER["🌆 Evening: Check out with another selfie"]
  LATER --> REP["📊 Reports: late · half day · early out · overtime"]
  classDef ok fill:#e1f3e8,stroke:#1cbf8a,color:#14532d;
  classDef bad fill:#fae2df,stroke:#c2413a,color:#7a1f1a;
  classDef step fill:#e8edfb,stroke:#1f43b3,color:#142a5c;
  class SAVE,LATER,REP ok
  class R1,R2,R3,R4 bad
  class SELFIE,GPS step
```

HR can also correct a day by hand (present, WFH, field or absent) when something goes wrong.

### 5.3 Leave

```mermaid
stateDiagram-v2
  direction LR
  [*] --> Apply: Employee picks type and dates
  Apply --> Refused: Not enough balance or only holidays
  Apply --> Pending: Balance checked under a lock
  Pending --> Approved: Manager, HR or admin approves
  Pending --> Rejected: Rejected
  Approved --> PaidDays: Counted as paid days in payroll
  Refused --> [*]
  Rejected --> [*]
  PaidDays --> [*]
  note right of Pending
    First decision wins.
    A second person sees
    already decided.
  end note
```

```mermaid
flowchart LR
  M(["🗓️ Every month"]) --> C["Each paid leave type<br/>adds its days per month"]
  C --> T{"Unused days<br/>at month end"}
  T -- "Carry forward type" --> A["➕ Added to the next month"]
  T -- "Lapse type" --> L["🗑️ Expire"]
  U["Unpaid leave type"] --> D["💸 Salary is deducted<br/>for those days"]
  classDef g fill:#e1f3e8,stroke:#1cbf8a,color:#14532d;
  classDef r fill:#fae2df,stroke:#c2413a,color:#7a1f1a;
  class A g
  class L,D r
```

### 5.4 Work from home (WFH)

```mermaid
flowchart LR
  E["🙂 Employee asks for a WFH day<br/>with a reason"] --> L{"Within this month's<br/>limit set by admin?"}
  L -- No --> X["❌ Refused with a clear message"]
  L -- Yes --> P["⏳ Pending"]
  P --> H{"HR decides"}
  H -- Approve --> A["✅ Approved<br/>(limit is checked again)"]
  H -- Reject --> R["❌ Rejected"]
  A --> D["📍 On that day: check in from anywhere<br/>selfie and GPS are still required"]
  D --> S["Marked as WFH in reports"]
```

### 5.5 Expenses (manager first, then HR)

```mermaid
stateDiagram-v2
  direction LR
  [*] --> PendingManager: Employee submits with a bill photo or PDF (compulsory)
  [*] --> PendingHR: No reporting manager is assigned
  PendingManager --> PendingHR: Reporting manager approves
  PendingManager --> Rejected: Manager rejects (reason required)
  PendingHR --> Approved: HR or admin approves
  PendingHR --> Rejected: HR rejects (reason required)
  Approved --> Paid: HR marks as paid
  Rejected --> [*]
  Paid --> [*]
```

- A claim without a supporting document is not accepted.
- Only the employee's own reporting manager can do the first approval, never the employee.
- Approve, reject and pay buttons are available both on the web and in the mobile app.

### 5.6 Payroll

```mermaid
flowchart LR
  subgraph IN["📥 Inputs"]
    I1["Attendance"]
    I2["Approved paid leave"]
    I3["Holidays and weekly off"]
    I4["Salary structure<br/>basic · HRA · allowances"]
    I5["Bonus · overtime · deductions"]
  end
  subgraph CALC["🧮 Monthly run (one run per month at a time)"]
    P1["Paid days =<br/>present + paid leave + holidays + weekly off"]
    P2["Earned salary =<br/>structure × paid days ÷ days in month"]
    P3["Deductions<br/>PF · ESI · professional tax · TDS"]
    P4["Net pay =<br/>earned + bonus − deductions"]
  end
  subgraph OUT["📤 Outputs"]
    O1["Payslip on web and PDF"]
    O2["Payslip in the employee app"]
    O3["Bank transfer CSV"]
  end
  I1 & I2 & I3 --> P1 --> P2
  I4 --> P2
  P2 --> P3 --> P4
  I5 --> P4
  P4 --> O1 & O2 & O3
  classDef i fill:#e8edfb,stroke:#1f43b3,color:#142a5c;
  classDef c fill:#dff6fb,stroke:#0eb6d3,color:#08516b;
  classDef o fill:#e1f3e8,stroke:#1cbf8a,color:#14532d;
  class I1,I2,I3,I4,I5 i
  class P1,P2,P3,P4 c
  class O1,O2,O3 o
```

Default statutory rules in the code: PF is 12% of earned basic (basic counted up to Rs. 15,000) and ESI is 0.75% of gross when gross is up to Rs. 21,000. Professional tax and TDS are fixed monthly amounts taken from the salary structure. **Have your accountant confirm these rules for your company.**

### 5.7 Live field tracking

```mermaid
sequenceDiagram
  autonumber
  actor F as Field employee
  participant A as Mobile app
  participant S as Node API
  participant DB as PostgreSQL
  participant M as Admin, HR or Manager map
  F->>A: Turn on Duty tracking
  A->>A: Background task starts (about every minute or 25 metres)
  loop While on duty
    A->>S: POST /api/tracking/ping (lat, lng)
    S->>DB: Store the point with time
  end
  loop Every 15 seconds
    M->>S: GET /api/tracking/live
    S->>DB: Latest point of each person
    S-->>M: Positions with profile photos
  end
  M->>S: GET /api/tracking/route (employee, date)
  S-->>M: All points of the day, drawn as a route
```

Only admin, HR and managers can open the live map. Employees can only send their own location.

### 5.8 Employee lifecycle

```mermaid
flowchart LR
  J["📢 Job posting"] --> CA["👤 Candidate<br/>applied → shortlisted → interview → selected"]
  CA -- "Convert to employee<br/>(employee ID is generated)" --> ON["🧳 Onboarding checklist"]
  ON --> WORK["🏢 Daily work<br/>attendance · leave · WFH · expenses · payroll"]
  WORK --> RES["📝 Resignation request"]
  RES --> OFF["📦 Offboarding checklist"]
  OFF --> EXIT["🚪 Status resigned or terminated<br/>login is switched off"]
  classDef a fill:#e8edfb,stroke:#1f43b3,color:#142a5c;
  classDef b fill:#e1f3e8,stroke:#1cbf8a,color:#14532d;
  classDef c fill:#fff4d6,stroke:#b7791f,color:#5c3b06;
  class J,CA a
  class ON,WORK b
  class RES,OFF,EXIT c
```

### 5.9 Safe for many users at once

When several people use the system together, nobody silently overwrites anybody else.

```mermaid
sequenceDiagram
  autonumber
  participant A as HR user 1
  participant B as HR user 2
  participant S as Node API
  participant DB as PostgreSQL
  A->>S: Save employee (opened at version 5)
  B->>S: Save the same employee (also opened at version 5)
  S->>DB: BEGIN and lock the row
  DB-->>S: Version matches, update, now version 6
  S-->>A: Saved
  S->>DB: Second request gets its turn, row is at version 6
  S-->>B: 409 Someone else changed this record, reload and try again
```

| Risk | How it is handled |
|---|---|
| Two people edit the same record | Version check on save plus a row lock |
| Two leave or WFH requests use the last allowed day | Balance check and insert happen together under a per-employee lock |
| One request approved and rejected at the same time | The first decision wins, the other gets a clear message |
| Two HRs add staff together | One at a time, so role limits and employee codes stay correct |
| Two people press Generate payroll | One run per month at a time |
| Double tap on Submit | The app ignores an identical request that is still in flight |

### 5.10 A day with Rudifyy

```mermaid
journey
  title One working day with Rudifyy HRMS
  section Morning
    Open the app: 5: Employee
    Check in with selfie and GPS: 5: Employee
    Server verifies the location: 4: System
  section During the day
    Request WFH or leave: 4: Employee
    Approve a team expense: 4: Manager
    Field team shares live location: 5: Field staff, System
    Answer a helpdesk ticket: 4: HR
  section Month end
    Generate payroll: 4: HR
    Payslip appears in the app: 5: Employee
    Download the bank transfer file: 4: HR
```

## 6. Data model

```mermaid
erDiagram
  OFFICES ||--o{ EMPLOYEES : "works at"
  EMPLOYEES ||--o{ EMPLOYEES : "manages"
  EMPLOYEES ||--o{ ATTENDANCE : "marks"
  EMPLOYEES ||--o{ LEAVES : "requests"
  LEAVE_TYPES ||--o{ LEAVES : "classifies"
  EMPLOYEES ||--o{ WFH_REQUESTS : "requests"
  EMPLOYEES ||--o| SALARY_STRUCTURE : "has"
  EMPLOYEES ||--o{ PAYSLIPS : "receives"
  EMPLOYEES ||--o{ LOCATION_PINGS : "shares"
  EMPLOYEES ||--o{ M_EXPENSES : "claims"
  EMPLOYEES ||--o{ M_ADJUSTMENTS : "gets"
  EMPLOYEES ||--o{ M_RESIGNATIONS : "submits"
  M_JOBS ||--o{ M_CANDIDATES : "receives"
  M_SHIFTS ||--o{ EMPLOYEES : "assigned to"
  OFFICES {
    int id PK
    string name
    float lat
    float lng
    int radius_m
  }
  EMPLOYEES {
    int id PK
    string emp_code UK
    string email UK
    string role
    int reporting_manager_id FK
    int office_id FK
    boolean active
    boolean is_owner
  }
  ATTENDANCE {
    int id PK
    int employee_id FK
    date work_date
    timestamp check_in_at
    timestamp check_out_at
    string check_in_selfie
    string status
  }
  LEAVES {
    int id PK
    int employee_id FK
    int leave_type_id FK
    date from_date
    date to_date
    string status
  }
  PAYSLIPS {
    int id PK
    int employee_id FK
    string month
    numeric gross
    numeric net
  }
  M_EXPENSES {
    int id PK
    int employee_id FK
    numeric amount
    string document
    string status
  }
```

The other modules (departments, shifts, jobs, candidates, announcements, helpdesk, checklists, resignations, adjustments) share one pattern: a table named `m_<module>` defined in `backend/modules.js` and served by the generic engine in `backend/generic.js`. Adding a simple new module means adding one definition.

## 7. Project structure

```text
.
├── schema.sql                  # Database for a fresh install
├── migration_*.sql             # Only for upgrading an older database
├── TESTING_CHECKLIST.md        # Step-by-step manual tests
├── backend/
│   ├── server.js               # API: auth, attendance, leave, WFH, payroll, tracking, reports
│   ├── generic.js              # Module engine: CRUD, permissions, approvals, dashboard counts
│   ├── modules.js              # Definitions of expenses, helpdesk, hiring and more
│   ├── calendar.js             # Weekly off, holidays and "today" helpers
│   ├── seed_demo.js            # Optional demo data (and --remove)
│   ├── tools/concurrency_test.js
│   ├── .env.example
│   └── public/                 # Web panel
│       ├── index.html          #   admin panel (attendance, payroll, leaves, live map)
│       ├── dashboard.html  me.html  today.html  staff.html  profile.html
│       ├── policy.html  settings.html  reports.html  letter.html  payslip.html
│       ├── access.html  developer.html  module.html
│       ├── ui.css  shell.js    #   shared design and layout
│       ├── manifest.webmanifest  sw.js   # PWA
│       └── brand/              #   logo and icons
└── app/                        # Expo mobile app
    ├── App.js
    ├── app.json
    └── assets/
```

## 8. Tech stack

| Layer | Technology |
|---|---|
| Mobile app | Expo SDK 58, React Native 0.88, React 19, expo-camera, expo-location, expo-task-manager, expo-secure-store, expo-auth-session |
| Web panel | Plain HTML, CSS and JavaScript, Leaflet maps, installable as a PWA |
| API | Node.js, Express 4, JSON Web Tokens, bcryptjs, multer |
| Database | PostgreSQL, accessed with `pg` (transactions and advisory locks) |
| File storage | Server disk (default) or Amazon S3 with short-lived signed links |
| Sign-in | Email and password, Google Sign-In (`google-auth-library`) |

## 9. Getting started

**You need:** Node.js 20 or newer, PostgreSQL, and a phone with Expo Go (or an Android emulator).

```bash
# 1. Database
createdb hrms
psql hrms -f schema.sql

# 2. Backend
cd backend
npm install
cp .env.example .env        # then edit .env (see Configuration)
npm start                   # http://localhost:3000

# 3. Mobile app (new terminal)
cd app
npm install
npx expo start              # scan the QR code with Expo Go
```

1. Open `http://localhost:3000` and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from your `.env`. The first admin account is created automatically on the first start.
2. Admin panel → **Office**: paste your office coordinates and set the radius.
3. **Manage Staff**: add employees and set each person's reporting manager. New employees get the default password from `DEFAULT_EMPLOYEE_PASSWORD`.
4. In the app, open **Server settings** on the login screen and enter `http://YOUR-COMPUTER-IP:3000` (phone and computer on the same WiFi).

All other tables are created automatically when the server starts.

## 10. Configuration

Set these in `backend/.env`:

| Variable | Purpose |
|---|---|
| `PORT` | Server port (default 3000) |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Long random text used to sign login tokens. Never share it. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First admin account (created only when the database has no employees) |
| `DEFAULT_EMPLOYEE_PASSWORD` | Password given to newly added employees |
| `TZ` | Time zone, for example `Asia/Kolkata`. Attendance dates depend on it. |
| `S3_BUCKET`, `AWS_REGION` | Use Amazon S3 for selfies and bills. Leave `S3_BUCKET` empty to store files on the server. |
| `MAX_GPS_ACCURACY_M` | Reject check-ins when the GPS error is larger than this |
| `LATE_GRACE_MIN`, `HALF_DAY_HOURS` | Rules used by the attendance report |
| `GOOGLE_WEB_CLIENT_ID` | Google OAuth Web client ID (used by the website button) |
| `GOOGLE_CLIENT_IDS` | Comma-separated Web, Android and iOS client IDs the server accepts |
| `GOOGLE_ALLOWED_DOMAIN` | Optional: only allow Google Workspace accounts of one domain |
| `DEVELOPER_KEY` | Protects the Developer page that sets admin / HR limits. Leave empty to keep that page off. |

**Set up Google sign-in:** create an OAuth consent screen and a Web client ID in Google Cloud Console, add `http://localhost:3000` (and your real website address) as an authorised JavaScript origin, put the IDs in `.env`, and restart. The Android and iOS app additionally need their own client IDs and a development build (it does not work inside Expo Go).

## 11. API overview

| Group | Endpoints |
|---|---|
| Auth | `POST /api/auth/login` · `POST /api/auth/google` · `GET /api/auth/google-config` · `POST /api/auth/change-password` |
| Me and profile | `GET /api/me` · `GET/PUT /api/profile` · `POST /api/profile/photo` · `GET /api/my-office` |
| Attendance | `POST /api/attendance/check-in` · `POST /api/attendance/check-out` · `GET /api/attendance/me` · `GET /api/attendance/month` · `GET /api/today` · `POST /api/attendance/manual` |
| Leave | `GET /api/policy` · `POST /api/leaves` · `GET /api/leaves/me` · `PUT /api/leaves/:id` · `POST/PUT /api/leave-types` |
| WFH | `POST /api/wfh` · `GET /api/wfh/me` · `PUT /api/wfh/:id` · `PUT /api/settings/wfh` |
| Payroll | `PUT /api/salary/:id` · `POST /api/payroll/run` · `GET /api/payroll` · `GET /api/payslips/me` · `GET /api/payslip/:id` · `GET /api/payroll/bank-report` |
| Tracking | `POST /api/tracking/ping` · `GET /api/tracking/live` · `GET /api/tracking/route` |
| People | `GET/POST /api/employees` · `PUT /api/employees/:id` · `POST /api/employees/:id/reset-password` · `GET /api/access` |
| Company setup | `/api/offices` · `/api/holidays` · `/api/settings` · `GET /api/dashboard` · `GET /api/reports/attendance` |
| Modules | `GET /api/m` · `GET/POST /api/m/:name` · `PUT/DELETE /api/m/:name/:id` · `POST /api/m/expenses/:id/(approve｜reject｜pay)` · `POST /api/m/candidates/:id/convert` |
| Health | `GET /api/health` |

## 12. Tools and scripts

| Script | What it does |
|---|---|
| `node seed_demo.js` / `--remove` | Adds or removes demo employees with history, for presentations. |
| `node tools/concurrency_test.js <url> <admin email> <password>` | Fires many requests at the same moment and checks nothing is overwritten or exceeded. |

## 13. Security design

- Passwords are stored as **bcrypt** hashes; logins use **JWT** tokens valid for 7 days.
- The role and active status are re-read from the database on **every request**.
- Google sign-in accepts only emails that HR has already registered.
- Selfies, bills and photos are served only through **short-lived signed links**.
- Uploads are limited to photos and PDF files up to 5 MB.
- Employees can only reach their own records; managers see only their team's expenses.
- Rejecting an expense needs a written reason; approvals follow the manager → HR order.
- Admin and HR counts can be capped by the software provider.

## 14. Deployment

```mermaid
flowchart LR
  USER(["📱💻 Employees and HR"]) -->|HTTPS 443| FW["🛡️ Firewall<br/>only 80 and 443 open"]
  FW --> PROXY["Caddy / Nginx / IIS<br/>automatic HTTPS"]
  PROXY --> NODE["Node.js API<br/>pm2 or a Windows service"]
  NODE --> PG[("PostgreSQL<br/>listens on this machine only")]
  NODE --> FILES[("uploads/ folder<br/>or Amazon S3")]
  PG -. nightly pg_dump .-> BK[("💾 Backup drive or second machine")]
  FILES -. nightly copy .-> BK
  classDef n fill:#e8edfb,stroke:#1f43b3,color:#142a5c;
  classDef d fill:#e1f3e8,stroke:#1cbf8a,color:#14532d;
  classDef w fill:#fff4d6,stroke:#b7791f,color:#5c3b06;
  class PROXY,NODE n
  class PG,FILES,BK d
  class FW w
```

- **Own server (Windows Server or Linux):** PostgreSQL on the same machine, Node.js as a service, a free HTTPS certificate through Caddy, and a nightly backup. This is enough for a team of about 50 people.
- **Cloud (for example AWS):** RDS for PostgreSQL, S3 for files, EC2 for the API.
- **Never expose the database port (5432) to the internet.** The mobile app needs an `https://` address for camera and GPS outside your own WiFi.
- **Mobile app:** build with EAS (`eas build --platform android`) for the Play Store, or share the APK directly for internal use.

## 15. Testing

- Walk through `TESTING_CHECKLIST.md` with one admin, one HR and two employee accounts.
- Run `node tools/concurrency_test.js` against a **test copy** of the server to confirm that simultaneous users are handled safely.

## 16. Roadmap and known limits

- [x] Attendance with selfie and GPS, WFH, leave, payroll, expenses, tracking, hiring, helpdesk
- [x] Google sign-in, PWA support, concurrency protection
- [ ] Email / SMS / WhatsApp notifications
- [ ] Biometric device integration
- [ ] Full and final settlement
- [ ] File upload for employee documents and resumes (links only for now)
- [ ] Automatic salary deduction for late and half-day (the report shows them but does not deduct)
- [ ] Offline attendance queue in the mobile app

## 17. Developers and contact

| Role | Name | Contact |
|---|---|---|
| Product owner and main admin | digital@forcdyno.com | rudhra@forcdyno.com |
| Lead developer | Rudhra Pratap Singh | rudhrapratapsingh.5.rs@gmail.com | (https://github.com/RUDHRAPRATAPSINGH) · 
(https://www.linkedin.com/in/rudhrapratapsingh/) |
| Lead developer | Rudhra Pratap Singh | rudhrapratapsingh.5.rs@gmail.com · https://github.com/RUDHRAPRATAPSINGH · [_LinkedIn_](https://www.linkedin.com/in/rudhrapratapsingh/) |

**Support and bug reports:** open a GitHub issue, or write to rudhra@forcdyno.com with the screen, what you did, and the error message.

**License:** private, all rights reserved. Update this line if you choose an open-source license.

<p align="center"><sub>Rudifyy HRMS · People operations without the paperwork</sub></p>
