# Test plan — FORM Fitness Club (end-term)

Automated checks live in `tests/member-integration.cjs` (run instructions in README.md).
They run against an isolated `form_test_*` PostgreSQL schema that is dropped afterwards.
Manual cases can be repeated in the browser with the demo accounts from `scripts/seed-demo.php`.

| # | Area | Steps / input | Type | Expected result |
|---|------|---------------|------|-----------------|
| 1 | Registration | Register with first name, last name, email, 12+ character password and matching confirmation | valid | Account created with role `user`, member is signed in |
| 2 | Registration | Leave first name empty, or omit last name | missing data | 422 "Please complete first name / last name" |
| 3 | Registration | Password of 11 characters; password 73 bytes | boundary | 422, password must be 12–72 bytes |
| 4 | Registration | Email already used by another account | invalid | 409 "An account with this email already exists" |
| 5 | Login | Wrong password / admin account on the member form | invalid | 401, generic message (no hint which part is wrong); 11th attempt in 10 min → 429 |
| 6 | Booking | Member books a class tomorrow that has free places | valid | Booking confirmed, appears in *My bookings*, free places decrease by 1 |
| 7 | **Booking conflict (midterm bug)** | Member booked 18:30–19:30, then tries 19:00–20:00 the same day | business rule | 409 "You already have … You cannot attend two classes at the same time." Schedule shows *Time conflict* and disables the button |
| 8 | Booking conflict | Member booked 18:30–19:30, then books 19:30–20:30 | boundary | Allowed: a class ending exactly when the next starts is not a conflict |
| 9 | Members only | Visitor without an account clicks *Book Now*, or sends `member-book` / the old `guest-book` request directly | unauthorized | Page shows *Sign in to book* and keeps the chosen class; API answers 401 |
| 10 | Booking conflict | Two booking requests from one member sent at the same moment for overlapping classes | concurrency | Only one succeeds: requests are serialised by `pg_advisory_xact_lock` inside the transaction |
| 11 | Capacity | Class with capacity 1 already taken; a second member books | boundary | 409 "This class is full" |
| 12 | Booking dates | Date in the past, more than 28 days ahead, or a weekday when the class does not run | invalid | 422 / 409 with a clear message |
| 13 | Cancel | Member cancels own future booking, then rebooks it | valid | Status `cancelled`, then `confirmed` again (same record) |
| 14 | Access control | Member B sends `member-cancel` with member A's booking id | unauthorized | 409, nothing changes; B never sees A's bookings |
| 15 | Access control | Anonymous or member calls `admin-data`, `admin-reports`, `booking-status`, `save` | unauthorized | 401 "Please sign in as an administrator" |
| 16 | CSRF | POST with a missing or wrong `X-CSRF-Token` | invalid | 403 "Your form expired" |
| 17 | SQL injection | Admin booking search `'; DROP TABLE bookings;--`, sort `id;DROP` | security | Treated as plain text / ignored: 0 results, table intact |
| 18 | XSS | Review or contact message containing `<script>alert(1)</script>` | security | Stored as text, displayed escaped (no script runs) |
| 19 | Admin schedule | Add a session in a room that is already used at an overlapping time | business rule | 409 "This room already has …"; same check for the trainer |
| 20 | Membership | Assign a plan without payment method; then with method; then an overlapping plan | missing data / business rule | Error, success (membership + payment saved in one transaction), then "already has a membership" |
| 21 | Reports | Open *Reports*, period From > To, or an invalid date | invalid | 422 with message; valid period shows 10 tables calculated by SQL |
| 22 | Bookings list | Search "pilates", filter Cancelled, sort by member, go to page 99 | valid / boundary | Server filters the rows; page number is clamped to the last page |
| 23 | Database down | Stop PostgreSQL and open the site | error handling | API answers 503 "The database is unavailable…", pages show a friendly message, details only in the PHP error log |
| 24 | Trainer sign-in | Admin clicks *Create sign-in* for a trainer; email already used / password under 12 characters | valid / invalid | Sign-in created and works on the staff sign-in `/admin/login.php`; 409 / 422 for bad input; a second sign-in for the same trainer → 409 |
| 25 | Staff sign-in | Admin and trainer sign in on `/admin/login.php`; member credentials there; old `/trainer/login.php`; trainer opens `/admin/index.php` or calls `admin-data` / `member-data` | valid / unauthorized | Admin → administration, trainer → trainer area; member gets "no staff access"; old address redirects (301); trainer is sent back to the trainer area; 401 / 403 from the APIs |
| 26 | Trainer data isolation | Trainer requests `trainer-session` or `trainer-attendance` for another trainer's class (changing ids in DevTools) | unauthorized | 404 "not in your schedule / not in one of your sessions" |
| 27 | Attendance timing | Mark attendance for a session that has not started; for one older than 28 days | boundary | 409 with an explanation; buttons are disabled in the UI before the start |
| 28 | Attendance | Mark Present, switch to Absent, click again to clear; invalid value `late` | valid / invalid | Summary updates without reload; 422 for `late`; *Reports → Attendance and no-shows* counts the marks |
| 29 | Remove sign-in | Admin removes a trainer's sign-in while the trainer is signed in | business rule | The trainer's next request returns 401 and redirects to sign-in |
| 30 | Coaches page | Open *Coaches*; admin edits a trainer's bio/photo, tries photo `../config.local.php` | valid / security | Cards show database trainers with their classes; only images from `assets/` are accepted (422 otherwise) |
| 31 | Trainer password reset | Admin clicks *Reset password* for a trainer and sets a new password (also try 11 characters, and a member calling the API) | valid / invalid / unauthorized | Trainer is signed out everywhere; old password fails, new one works; 422 for a short password; 401 for non-admins; 409 if the trainer has no sign-in |

## Errors and edge cases to demonstrate

1. **Double booking at the same time** (case 7): sign in as `member@form.test`, open *My account → Schedule*,
   pick a Monday–Friday date and book the **12:00** class (e.g. Yoga on Tuesday). The demo **Boxing 12:30** session is then marked
   *Time conflict*. Sending the request directly (e.g. from DevTools) is still rejected by the server
   (`find_time_conflict()` in `backend/bootstrap.php`).
2. **Last free place** (case 11): two members try to take the last place. The schedule row is locked
   with `SELECT … FOR UPDATE`, so capacity cannot be exceeded.
3. **Invalid and malicious input** (cases 3, 12, 17, 18): every value is validated on the server
   (`text_field`, `number_field`, `date_field`), queries use prepared statements, output is escaped.
4. **Session expiry / password change** (README): changing the password signs out other sessions.
5. **Trainer isolation** (cases 26–27): sign in as `trainer@form.test`, open a session, then in DevTools send
   `trainer-session` with another trainer's `schedule_id` → 404, or mark a future session → 409.
