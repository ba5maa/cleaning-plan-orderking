# OrderKing Cleaning Plan Manager

One connected system: an **Expo mobile app** for cleaning staff (QR scan, offline queue, photo proof), a **Fastify
REST API**, and a **React admin dashboard**, all on **Supabase** (Postgres, Auth, Storage, Realtime). TypeScript
(strict) throughout. Requires **Node 22.13+** (`.nvmrc`, `engines` in every package).

| Folder | What | Docs |
|---|---|---|
| [`mobile/`](mobile/README.md) | Expo SDK 58, React Native, Expo Router, TanStack Query | rooms, scan, history, profile, offline buffer |
| [`backend/`](backend/README.md) | Node 22, Fastify 5, Zod, Supabase JS | every route, tests, seed, smoke, doctor |
| [`dashboard/`](dashboard/README.md) | React, Vite, Tailwind, React Router | KPIs, rooms & QR, proof trail, exports |
| [`supabase/migrations/`](supabase/migrations) | SQL | schema, RLS, triggers, buckets, grants |
| [`docs/`](docs) | Video scripts, hand-in checklist | |

## Videos

- 4–5 min walkthrough (mobile offline → sync, dashboard proof trail + export, code structure): [Watch the walkthrough](https://drive.google.com/file/d/1Rdbfctx0Dhl8CL9utooG42Zq9d77mL_Z/view?usp=drivesdk)
- 2–3 min Mobile Application Strength Showcase: [Watch the showcase](https://drive.google.com/file/d/1gJiQUhVg-pM75jsP-GZJZO5n0I46Kqa7/view?usp=drivesdk)

Scripts for both: [`docs/video-scripts.md`](docs/video-scripts.md).

## Architecture

```
┌──────────────┐  HTTPS/JSON (JWT)   ┌────────────────────┐  service-role key   ┌───────────────────────────┐
│ Mobile (Expo)│ ──────────────────▶ │  Fastify API       │ ──────────────────▶ │ Supabase                  │
│ no DB keys   │   LAN IP :3000      │  Zod · role guards │                     │  Postgres + RLS + triggers│
│ SecureStore  │ ◀────────────────── │  PDF/CSV · audit   │ ◀────────────────── │  Auth · Storage (private) │
│ offline queue│                     └────────────────────┘                     │  Realtime                 │
└──────────────┘                              ▲                                 └───────────────────────────┘
                                              │ JWT (admin)                                ▲   ▲
┌──────────────┐  sign-in + Realtime (anon key, RLS)                                       │   │
│ Dashboard    │ ──────────────────────────────────────────────────────────────────────────┘   │
│ (React/Vite) │ ───────────── REST for everything else ────────────────────────────────────────┘
└──────────────┘
```

- **Mobile** never sees a Supabase key. It logs in through `POST /auth/login` and keeps the JWT in SecureStore.
- **Dashboard** signs in with Supabase Auth (public key), then asks the API who it is; non-admins are signed out. It uses
  Supabase directly only for sign-in and the Realtime feed (RLS-protected); everything else goes through the API.
- **Backend** is the only holder of the service-role key. It verifies tokens with `supabase.auth.getUser`, reads the role
  from the DB, validates every input with Zod and writes through SQL functions that keep the audit chain consistent.
- **Database** enforces what must never depend on application code: RLS, role-escalation trigger, append-only audit log,
  hash chaining under a lock, idempotent scan insert.

## Setup from a fresh Supabase project

1. Create a project at supabase.com. Authentication → URL Configuration → add `http://localhost:5173/reset-password`
   to **Redirect URLs**.
2. SQL editor → run, **in order**, each file in full:
   1. `supabase/migrations/0001_schema.sql`: tables, RLS, triggers, hash chain functions, private buckets
      `scan-photos` and `exports`, Realtime publication
   2. `supabase/migrations/0002_grants.sql`: explicit grants. New Supabase projects do **not** auto-grant API roles on
      public tables (error `42501`)
   3. `supabase/migrations/0003_fix_reset_demo_data.sql`: Supabase enables `pg_safeupdate`, which rejects `DELETE`
      without `WHERE`. `0001` already contains the fix, so `0003` only matters for a database that ran an earlier
      copy of `0001`; it is safe to run either way
   4. `supabase/migrations/0004_push_notifications.sql`: `push_tokens` and the `overdue_notifications` dedupe table
      (RLS + grants). Only needed for the overdue push bonus; everything else works without it
3. `cd backend && cp .env.example .env`, fill `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
   `npm install && npm run doctor && npm run seed`.
4. `cd dashboard && cp .env.example .env` (URL + publishable key + API URL), `npm install`.
5. `cd mobile && npm install`.

Run everything (three terminals):

```bash
cd backend   && npm run dev          # API on 0.0.0.0:3000
cd dashboard && npm run dev          # http://localhost:5173
cd mobile    && npx expo start       # open in Expo Go, same Wi-Fi as the PC
```

### Credentials (created by `npm run seed`)

| Role | Email | Password | Use |
|---|---|---|---|
| admin | `admin@orderking.test` | `Demo#Pass2026!` | **dashboard** demo account |
| staff | `staff@orderking.test` | `Demo#Pass2026!` | **mobile** demo account (Sara Ahmed) |
| staff | `staff2@orderking.test` | `Demo#Pass2026!` | Omar Khaled |
| staff | `staff3@orderking.test` | `Demo#Pass2026!` | Mona Fathy |

To make a real admin by hand: register normally, then in the SQL editor
`update public.profiles set role = 'admin' where email = 'you@example.com';` (the SQL editor is the only place besides the
service role where a role can change).

### What `npm run seed` resets

Refuses to run if `NODE_ENV=production`. It **deletes and recreates**: all `scans`, `cleaning_schedules`, `rooms`, the
whole `audit_log`, and the demo users' photos in `scan-photos`. The four demo users are created or updated in place
(password reset to the shared demo password). Other users you registered are kept, but their scans and schedules are
wiped. It then writes 12 rooms on 2 floors, 13 schedules (daily, weekdays, weekly, one crossing midnight), one week of
scans with checklists, ~14 proof photos, some scans queued offline then synced late, **three missed cleanings**, and three
schedule windows generated relative to the current time so there are always rooms **due, overdue and upcoming today**.
History is written chronologically through `append_audit()`, so the resulting hash chain verifies (the script checks it).

**How a rerun is possible although `audit_log` is append-only.** UPDATE/DELETE/TRUNCATE are blocked by triggers *and*
revoked from every role, including `service_role`. The only exception is the SQL function `reset_demo_data()`:
`SECURITY DEFINER`, `EXECUTE` granted to `service_role` only, **never called by any API route**, and it first calls
`assert_demo_reset_enabled()`, which requires `app_config.demo_reset_enabled = 'true'`. It disables the triggers, empties
the log and re-enables them in one transaction (an error rolls the DDL back too). Seed back-dating (`append_audit` with a
timestamp) is behind the same switch. **Before real use, switch it off:**

```sql
update public.app_config set value = 'false' where key = 'demo_reset_enabled';
```

After that neither the reset nor back-dating works, even with the service-role key.

## Business rules

**Roles.** `staff` and `admin`, stored in `profiles.role`. Every new auth user becomes `staff` (signup trigger; a fallback
`ensureProfile` in register/login/token verification). The role is read from the database on every request, never from
client input. A trigger plus a column-level grant stop API users from changing a role.

**Schedules.** `frequency` = `daily`, `weekdays` (Mon–Fri) or `weekly` + `days_of_week` (ISO: 1 = Mon … 7 = Sun), with a
`window_start` / `window_end` given as **local wall-clock times in `APP_TIMEZONE`** (default `Africa/Cairo`, DST aware).

**Status of an occurrence** for a local day (computed in `backend/src/lib/status.ts`):

| Status | Rule |
|---|---|
| **done** | a scan **by the assigned user** in that room with `scanned_at` inside `[window_start, window_end]` (both ends inclusive) |
| **overdue** | not done and the window has ended |
| **due** | otherwise (before the window, or inside it without a scan) |

Edge cases, decided deliberately:

- **Scan slightly outside the window** (e.g. 07:59 for an 08:00 window, or 10:01 for a ..10:00 window): it is
  recorded, audited and shown in the proof trail, but it does **not** satisfy the occurrence. There is no grace period;
  an admin who wants one widens the window.
- **Windows crossing midnight** (`22:00 → 02:00`): the occurrence belongs to the day it *starts*; it ends the next local
  day. A scan at 00:30 counts for yesterday's occurrence. For "today" the app shows yesterday's occurrence while it is
  still running, and the frequency (`weekdays`/`weekly`) is evaluated on the *start* day.
- **Offline scans** are judged by `scanned_at` (device time of the scan), never `synced_at` (server time).
  A scan whose `scanned_at` is more than **5 minutes in the future** is rejected; `synced_at` is always the server clock.
- **Someone else scans the room**: allowed and recorded (audit shows who), but it does not complete the assignee's
  occurrence.
- **New or edited schedules are not retroactive**: an occurrence whose window ended before the schedule was created is
  ignored, so creating a schedule never produces instant "missed" cleanings. Deactivated schedules (and inactive rooms)
  drop out of status and reports.
- **Multiple schedules** for one room are independent occurrences.
- DST gaps resolve forward; windows are stored as local times, so a 08:00 window stays 08:00 across a DST change.

**Scans.** A cleaning exists only through a scan; there is no manual check-off anywhere. `scans.id` is the client UUID,
so `POST /scans` and `/scans/sync` are idempotent and duplicate deliveries return the existing scan. Unknown, regenerated
or inactive-room QR codes return a clear error (`404 unknown_qr` / `409 room_inactive`); a *replay* of an already stored
scan still succeeds even if the room was deactivated afterwards.

**QR codes.** `orderking://room/<room_id>/<qr_token>`; the token is 256 bits of randomness (base64url). The room id only
lets the phone show a name/badge offline; the server trusts the token alone. Regenerating a code invalidates the old one
immediately (the dashboard asks for confirmation, and warns that queued scans for the old code will be rejected).

**Audit log.** Append-only hash chain, `hash = sha256(prev_hash | canonical_json(payload))`, genesis `0…0`. Written on
scan creation, photo attachment (includes the photo's SHA-256), room created/updated/QR regenerated, schedule
created/updated/deactivated, exports and password changes. `GET /audit/verify` recomputes everything and reports the first
broken link (modified entry vs removed/reordered entry).

## Security notes

- **Secrets**: only `backend/.env` has the service-role key. `dashboard/.env` has the public URL + publishable key; the
  mobile app has none. `.env*` is git-ignored (`.env.example` files are committed).
- **RLS on every table**, deny by default. Staff cannot read `rooms` (the QR token is a credential), only their own
  schedules/scans; admins read via `is_admin()` (reads the DB role). Nothing is granted to `anon`.
- **Role escalation** blocked three ways: no `UPDATE` privilege on `profiles.role`, trigger `guard_profile_columns`, and the
  signup trigger always assigns `staff`.
- **Tokens** verified with `auth.getUser` (revocation-aware, no JWT secret in the API). Admin guard runs before validation.
  Mobile keeps the JWT in SecureStore and logs out on expiry / any 401.
- **Passwords**: wrong current password → `400` (so the app doesn't auto-logout); forgot-password never reveals whether an
  email exists; `reset-password` accepts only a fresh email-link session (rejects ordinary login tokens); the dashboard
  strips the token from the URL.
- **Uploads**: type decided by magic bytes (JPEG/PNG/WebP), 5 MB cap, stored under `<user>/<scan>.<ext>` in a **private**
  bucket, served only through short-lived signed URLs; only the scan's owner can attach, once.
- **Exports** are written to a private bucket and returned as 5-minute signed URLs; **CSV cells beginning with
  `= + - @` are prefixed with `'`** to block spreadsheet formula injection.
- **Transport/abuse**: helmet, CORS allow-list from `CORS_ORIGINS`, rate limits (stricter on auth), body/file limits,
  generic 500s that never leak database errors.
- **Registration** creates confirmed accounts (no email round-trip) to keep the demo usable; for production enable email
  confirmation and move registration behind an invite or admin approval.

## Theme (light / dark / system)

Both apps follow the OS by default and have a manual **Light / System / Dark** switch (dashboard: sidebar; mobile:
Profile → Appearance). The choice is persisted (`localStorage` key `orderking.theme`; AsyncStorage `orderking.theme.v1`).
Colours are tokens, never hard-coded: the dashboard remaps the Tailwind slate/status variables under `.dark`
(`dashboard/src/index.css`), the mobile app has two palettes (`mobile/src/ui/palette.ts`) and a unit test that enforces
WCAG AA contrast for every text/background pair. **QR codes are always black on white** (on-screen and the print page,
which also forces the light theme), otherwise they would not scan. An inline script in `index.html` applies the saved
theme before first paint; the mobile splash and status bar have light and dark variants.

## Live scan feed (Supabase Realtime)

The dashboard subscribes to `INSERT` on `public.scans` (the table is in the `supabase_realtime` publication, `0001`).
RLS means only admins receive events. New scans slide in at the top with a toast, every item opens the scan detail
panel, and the badge shows **Connecting / Live / Reconnecting**; after a reconnect the KPIs are refetched so nothing is
missed. The dashboard talks to Supabase directly **only** for login and this subscription, with the publishable key.

## Overdue push notifications

- **Remote push** (bonus): the app registers an Expo push token after login (asks politely first; a denial is respected
  and remembered, and the user can switch it on later in Profile → Notifications). The API stores tokens in
  `push_tokens` and runs a job **every minute** inside the server process (`backend/src/jobs/overdue-notifier.ts`).
  It finds occurrences whose window ended in the last `PUSH_LOOKBACK_MINUTES` (default 120) with no scan, **claims**
  each one by inserting into `overdue_notifications` (primary key schedule + local date, `ON CONFLICT DO NOTHING`)
  and only the run that inserted the row sends, so there is exactly one push per occurrence even with several API
  instances. If Expo itself is unreachable the claim is released and the next minute retries; dead tokens
  (`DeviceNotRegistered`) are deleted; failures are logged and never crash the API. Tapping the notification opens
  that room's detail screen. Set `PUSH_JOB_ENABLED=false` to turn the job off.
- **Needs an EAS project id.** Expo will not issue a push token without one: run `npx eas-cli login`, then
  `eas init` inside `mobile/`, and put the printed id in `mobile/.env` as `EXPO_PUBLIC_EAS_PROJECT_ID`
  (restart `expo start -c`). No paid plan or build is needed.
- **Expo Go limits.** Remote push works in Expo Go on **iOS**. On **Android** Expo Go cannot receive remote push since
  SDK 53 (needs a development build). Remote push also needs internet on the phone, not just the LAN.
- **Fallback that works in Expo Go everywhere:** when no remote token is registered the app schedules a **local**
  notification at the end of every still-due window today and cancels it as soon as that room is scanned (also when a
  scan is only queued offline). It is skipped while remote push is active so nobody gets two alerts. Local reminders
  only exist while the phone has the app's schedule cached (they are refreshed whenever the Rooms list loads).

## Testing (what has been run)

`backend`: `npm test` (33 unit tests incl. the push dedupe table), `npm run smoke` (131 end-to-end assertions, plus 12 push checks once `0004` is applied), `npm run doctor`.
`mobile`: `npm test` (68: sync engine, queue state machine, local reminders, theme contrast, QR), `npm run test:e2e` (5 tests that run the REAL client upload code against a running backend), typecheck, lint, `expo-doctor` (20/20), Android + iOS production bundle exports.
`dashboard`: typecheck, lint, production build, and a Playwright-driven real Chrome run (staff refused at login, room
create, schedule, QR print page, regenerate with confirmation, proof-trail filters, photo preview, CSV/PDF export, audit
verify, reset-password page, the clickable detail panels, the live feed with toast, the light/dark/system theme with QR codes staying black on white, responsive layouts).
**Not tested on a real phone** (needs hardware): camera QR scanning, the camera photo flow, true airplane-mode
offline behaviour, keyboard/safe-area behaviour, how the mobile screens look in light/dark, and real push delivery.
The mobile screens were never rendered in a simulator here: they are covered by typecheck, lint, unit tests and the
Android/iOS bundle exports. The offline algorithm and the photo upload are tested for real against the running API
(`npm run test:e2e`) and the API side by the smoke test.

## Future work

- Token refresh in the mobile app (the brief asks for auto-logout at expiry) and biometric re-entry.
- Configurable grace period per schedule; "start soon" status; bulk schedule import.
- Admin user management (invite staff, promote/demote) instead of SQL.
- Photo thumbnails and EXIF stripping server-side; antivirus scan on upload.
- Periodic external anchoring of the audit head hash (e.g. email/WORM storage) to detect whole-log truncation.
- Optional expo-sqlite queue for very large offline backlogs; background fetch sync.
- CI pipeline (lint, typecheck, unit tests, smoke on a Supabase preview branch).
