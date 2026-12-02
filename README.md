# FORM Fitness Club

A joint Web Development project for Fitness Club Management: public website, online booking,
member accounts, a trainer area and a club administration with statistical reports.

| Role | Sign-in | Can do |
|------|---------|--------|
| Visitor | none | browse the site, schedule with live free places, prices and coaches, send a message. *Book* asks to sign in |
| Member | self-registration at `/account/login.php` | manage own bookings, profile, reviews, see membership |
| Trainer | account created by an admin, staff sign-in `/admin/login.php` | see own sessions and who booked, mark attendance, edit own profile |
| Administrator | staff sign-in `/admin/login.php` | manage the whole club, trainer sign-ins, reports |

**Stack:** HTML, CSS, vanilla JavaScript (Fetch API + JSON), PHP 8.1+, PostgreSQL 14+.

## Quick start for team members

1. **Install PostgreSQL 14+** (https://www.postgresql.org/download/windows/). pgAdmin is optional —
   you can untick it in the installer. Remember the password you set for the `postgres` user.
2. **Install PHP 8.1+** and enable PostgreSQL support. In the PHP folder copy `php.ini-development`
   to `php.ini`, then uncomment (remove the `;`):
   ```ini
   extension_dir = "ext"
   extension=pdo_pgsql
   extension=pgsql
   ```
   Check with `php -m` — the list must contain `pdo_pgsql`.
3. **Create the database** (from the project folder). The script asks for the `postgres` password,
   creates the `form_club` database, a dedicated application user and an ignored `config.local.php`:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-postgres.ps1
   ```
   If `php` is not in PATH, pass it explicitly: `-Php 'C:\php\php.exe'`.
4. **Load demo data** (members, bookings, payments, reviews, news):
   ```powershell
   php scripts/seed-demo.php
   ```
5. **Run the site:**
   ```powershell
   php -S 127.0.0.1:8000 router.php
   ```
   Open http://127.0.0.1:8000.

### Test accounts (created by `scripts/seed-demo.php`, local demo only)

| Role | Email | Password | Sign in at |
|------|-------|----------|-----------|
| Administrator | `admin@form.test` | `DemoAdmin2026!` | `/admin/login.php` |
| Member | `member@form.test` | `DemoMember2026!` | `/account/login.php` |
| Trainer (Sophia Williams) | `trainer@form.test` | `DemoTrainer2026!` | `/admin/login.php` |
| Other trainers | `olivia.brown@form.test`, `emma.thompson@form.test`, `alex.morgan@form.test`, `aliya.nurmagambetova@form.test` | `DemoTrainer2026!` | `/admin/login.php` |
| Other members | `daniyar.seitkali@form.test`, `madina.omarova@form.test`, … | `DemoMember2026!` | `/account/login.php` |

Change or remove these accounts before using a public deployment.

## Use an existing PostgreSQL database

Copy `config.example.php` to `config.local.php` and enter your connection settings. Initialise the
empty database (`--empty` skips the default club content):

```powershell
php scripts/init-db.php
```

Connection settings can also come from `CLUB_DB_HOST`, `CLUB_DB_PORT`, `CLUB_DB_NAME`, `CLUB_DB_USER`,
`CLUB_DB_PASSWORD` and `CLUB_DB_SSLMODE` (useful on hosting). `CLUB_DB_SCHEMA` defaults to `public`.

`init-db.php` and `seed-demo.php` are safe to re-run: `schema.sql` only uses `CREATE … IF NOT EXISTS`,
so an existing midterm database gets the new `payments` table and indexes without losing data.

Create an additional administrator:

```powershell
php scripts/create-admin.php admin@example.com "Club administrator"
```

## Features

### Public website (`index.html`)
Home, Sport zones, Coaches, Memberships & Pricing, Schedule, Group exercises, Online booking,
News, Reviews, FAQ and Contacts — one navigation, header and footer, responsive layout.
Coach cards are loaded from the `trainers` table (photo, bio, experience and the classes each coach
teaches); admins and trainers edit them. Schedule filtering by day and class, coach and class filters,
live availability. Booking is for members:
a visitor who picks a class is asked to sign in or register, the choice is kept, and after sign-in the
*Online booking* page confirms it in one click.

### Member account (`/account`)
Registration, sign in/out, profile and password changes, schedule for the next 28 days, booking and
cancelling classes, upcoming / past bookings, current membership.

- **One class at a time:** a member cannot hold two confirmed bookings
  whose times overlap. Back-to-back classes are allowed. The schedule marks clashing sessions as
  *Time conflict*; the server enforces the rule inside the booking transaction.
- Capacity is checked inside a transaction with a PostgreSQL row lock, so a class cannot be overbooked.

### Trainer area (`/trainer`)
Trainers do not register themselves: an administrator opens *Trainers*, clicks **Create sign-in** and
gives the trainer an email and a temporary password (the trainer changes it in *My profile*).
Trainers and administrators use the same **Staff access** page (`/admin/login.php`); after sign-in each
role is sent to its own area. The old `/trainer/login.php` address redirects there.

- **My schedule:** the trainer's sessions for a week (previous/next week, up to 28 days back and ahead)
  with bookings and how many attendees are already marked.
- **Who is coming / Attendance:** list of members booked for a session. After the session
  starts the trainer marks each person *Present* or *Absent* (clicking again clears the mark).
- **My profile:** specialization, experience and education shown on the website; password change.
- Every request is checked on the server: a trainer only sees and changes bookings of their own classes,
  cannot mark a session before it starts or older than 28 days, and cannot use member or admin APIs.

### Administration (`/admin`, admins only)
CRUD for trainers, classes, schedule, memberships, news, FAQ; moderation of reviews and the inbox;
user management; membership assignment with payment; club information.

- Tables have live search and sorting by column (no page reload).
- **Bookings:** server-side search, status/type/date filters, sorting and pagination (JSON API);
  admins can cancel or restore any reservation (capacity and time conflicts are re-checked).
- **Schedule rules:** a room or a trainer cannot have two overlapping sessions on the same weekday.
- **Trainers:** a *Sign-in* column shows which trainers can use the trainer area; *Create sign-in*,
  *Reset password* (signs the trainer out on all devices) and *Remove sign-in* manage it. Deleting a trainer also deletes their sign-in.
- **Reports:** 11 statistical reports for a chosen period, including attendance and no-show rate per class.

## End-term requirements map

| Requirement | Where |
|-------------|-------|
| 8–10 pages / sections, navigation, responsive design | `index.html` (11 sections), `account/` (4), `trainer/` (2), `admin/` (13 + memberships page), `style.css` |
| Valid semantic HTML | All pages pass the W3C Nu HTML Checker with 0 errors — server output and the DOM after JavaScript renders data (one intentional warning: `role="list"` on the pricing list keeps it announced as a list in Safari/VoiceOver) |
| Search, filter, sort, pagination | Schedule filters (`script.js`), admin table search/sort and bookings browser (`admin/script.js`, `backend/reports.php`) |
| User and admin interfaces with different permissions | Three account roles (member, trainer, admin) plus visitors without an account — `member_required()`, `trainer_required()`, `is_admin()` in `api.php`, `backend/*-api.php`, `account/`, `trainer/`, `admin/` |
| Registration, login, logout, profile | `backend/member-api.php`, `account/` |
| Server-side validation and error handling | `text_field`, `number_field`, `date_field` in `api.php`; PDO errors → 409/503 JSON |
| CRUD for main entities | `api.php` `save`/`delete` (trainers, classes, schedule, memberships, news, FAQ), bookings, users, memberships |
| ≥ 8 related tables, PK/FK/constraints | `backend/schema.sql` — 14 tables: users, trainers, classes, schedule, bookings, memberships, user_memberships, payments, reviews, news, faqs, messages, settings, rate_limits |
| ≥ 8 non-trivial queries, ≥ 3 multi-table with aggregates | `backend/reports.php` (12 queries: JOIN, LEFT JOIN, subqueries, NOT EXISTS, COUNT/AVG/SUM/MAX, GROUP BY/HAVING, date functions), shown on *Admin → Reports* |
| Transactions | Booking (`backend/member-api.php`), membership + payment (`admin/member-plans.php`), user deletion, admin booking status |
| ≥ 3 JavaScript features, DOM, events, client validation | Schedule & booking, account page, admin editors, live table search/sort, sign-in/registration and profile form validation, confirmation dialogs |
| ≥ 2 AJAX operations, JSON endpoints, loading/empty/error states | `api.php?action=public-schedule`, `member-schedule`, `admin-bookings`, `admin-reports`, … |
| Security | Prepared statements, `password_hash`, CSRF tokens, escaping (`escape()` / `escapeHtml`), rate limiting, session regeneration, ownership checks, whitelisted table/sort names |
| Testing (≥ 10 cases) | `TESTING.md` (31 cases), `tests/member-integration.cjs` (60 check groups) |

## Run the automated tests

Requires Node.js 18+ and PHP CGI (`php-cgi.exe`, included in the Windows PHP zip).
Tests create an isolated `form_test_*` schema in the configured database and drop it at the end.

```powershell
$env:PHP_BINARY = 'php'
$env:PHP_CGI_BINARY = 'php-cgi'
node tests/member-integration.cjs
```

## Deployment notes

Any PHP host with `pdo_pgsql` works (Apache uses `.htaccess`, which blocks `backend/`, `scripts/`,
`tests/`, `config*.php` and `.sql` files). For the database you can use a hosted PostgreSQL
(e.g. Neon, Supabase, Render). Set the `CLUB_DB_*` environment variables (with `CLUB_DB_SSLMODE=require`),
run `php scripts/init-db.php` and `php scripts/seed-demo.php` once, and create a real administrator.
Never commit `config.local.php`.

The included `Dockerfile` (PHP 8.4 + Apache + `pdo_pgsql`) runs the site on Render or any Docker host:
it listens on `$PORT`, applies `.htaccess`, and marks the session cookie `Secure` behind an HTTPS proxy.
To fill a hosted database from your own computer, set the `CLUB_DB_*` variables in that terminal first,
then run `php scripts/init-db.php` and `php scripts/seed-demo.php`.
