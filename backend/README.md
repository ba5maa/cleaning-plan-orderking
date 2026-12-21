# Backend API (Fastify 5 + Supabase)

REST API for the OrderKing Cleaning Plan Manager. TypeScript (strict), Node **22.13+**, Fastify 5, Zod
(`fastify-type-provider-zod`), `@supabase/supabase-js`. It is the **only** component that holds the Supabase
service-role key; the mobile app talks only to this API, the dashboard talks to this API plus Supabase Auth /
Realtime with the public key.

## Setup

```bash
cd backend
nvm use            # Node 22.13+ (.nvmrc)
npm install
cp .env.example .env   # then fill in the three SUPABASE_* values
npm run doctor         # checks tables, grants, buckets, auth admin API
npm run seed           # demo data (see root README for what it resets)
npm run dev            # http://0.0.0.0:3000  (reachable from a phone on your LAN)
```

The database must have the migrations from `../supabase/migrations` applied first (see the root README).

### Environment (`.env.example`)

| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | Project URL |
| `SUPABASE_ANON_KEY` | Publishable key. Used for sign-in and password-reset emails |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret.** Server only. Bypasses RLS |
| `HOST` / `PORT` | Listen address. `0.0.0.0` so a phone can reach it by your PC's LAN IP (default port 3000) |
| `CORS_ORIGINS` | Comma separated allowed web origins (default `http://localhost:5173`) |
| `APP_TIMEZONE` | IANA zone for schedule windows (default `Africa/Cairo`) |
| `PASSWORD_RESET_REDIRECT_URL` | Where the reset email links to (the dashboard `/reset-password`). Must be allow-listed in Supabase |
| `AUTH_RATE_LIMIT_MAX`, `RATE_LIMIT_MAX` | Optional. Per-minute limits (defaults 10 for auth routes, 300 otherwise) |
| `SIGNED_URL_TTL_SECONDS`, `EXPORT_URL_TTL_SECONDS` | Optional. Photo URLs 1 h, export URLs 5 min |
| `PUSH_JOB_ENABLED`, `PUSH_LOOKBACK_MINUTES`, `EXPO_PUSH_URL` | Optional. Overdue push job (default on, 120 min lookback, Expo's public push endpoint). Needs migration `0004` |

The server refuses to start (naming the variable, never its value) if the configuration is invalid.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` / `npm start` | Run the API (`tsx`) |
| `npm run build` | Compile to `dist/` (`node dist/server.js` afterwards) |
| `npm test` | Unit tests (vitest): status calculation, timezones / midnight windows, **hash chain, append-only triggers and scan idempotency run against the real migrations in an in-memory Postgres (PGlite)**, recovery-token check |
| `npm run smoke` | End-to-end test of **every route** against your Supabase project (see below) |
| `npm run doctor` | Verifies table access (catches the `42501` grants problem), RPCs, private buckets |
| `npm run seed` | Rerunnable demo data. Refuses when `NODE_ENV=production` |
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint |

### `npm run smoke`

Boots the API in-process, creates throw-away users and rooms through the real endpoints and checks ~120
assertions: auth (including wrong current password = 400, forgot/reset with a real recovery token, a login token
being refused by reset), role denial on every admin route (guard runs before validation), idempotent
`POST /scans`, `POST /scans/sync` with duplicates and a retried batch, photo upload (byte sniffing, 5 MB limit,
private bucket, signed URL), pagination, filters, overdue report, CSV (formula guard) and PDF export through the
private bucket, QR regeneration, audit verify + tamper attempts + concurrent writers, rate limiting. It cleans up
its own rows (audit entries are append-only and stay, the chain remains valid). `SMOKE_KEEP=1` keeps the data.

## Routes

Error format everywhere: `{ "statusCode": 400, "error": "Bad Request", "message": "…", "code"?: "…" }`.

| Method | Route | Who | Notes |
|---|---|---|---|
| POST | `/auth/register` | public | `{name,email,password}`. Role is always `staff` |
| POST | `/auth/login` | public | → `{access_token, expires_at, user}` |
| POST | `/auth/forgot-password` | public | Supabase email. Always `200` (no account enumeration) |
| POST | `/auth/reset-password` | public | `{access_token,password}`. Accepts **only** a fresh recovery-link token |
| GET / PATCH | `/auth/me` | any | profile incl. role / update name |
| POST | `/auth/change-password` | any | wrong current password → **400** (not 401) so apps don't auto-logout |
| GET | `/rooms/my` | any | today's occurrences for the caller with status `due|done|overdue` (never returns QR tokens) |
| GET / POST | `/rooms` | admin | list incl. `qr_token` + schedules / create (token generated) |
| PATCH | `/rooms/:id` | admin | edit, activate/deactivate, `regenerate_qr: true` |
| POST | `/rooms/:id/schedules` | admin | frequency, `days_of_week`, `window_start/end` (local `HH:MM`), assignee |
| PATCH | `/schedules/:id` | admin | update / deactivate (`is_active:false`) |
| POST | `/scans` | any | **Idempotent on `scan_id`** (201 new, 200 duplicate). Unknown/inactive room → clear 404/409. `scanned_at` >5 min in the future → 400 |
| POST | `/scans/sync` | any | Batch ≤ 50. Per-item result `created|duplicate|rejected|failed`. Replaying a batch never creates a second cleaning |
| POST | `/scans/:id/photo` | owner | multipart field `photo`, JPEG/PNG/WebP sniffed by magic bytes, ≤ 5 MB, private bucket. Second upload is a no-op |
| GET | `/scans/my` | any | paginated (`page`, `page_size`), optional `room_id`, signed photo URLs |
| GET | `/scans` | admin | filters `room_id`, `staff_id`, `from`, `to` (dates are local days in `APP_TIMEZONE`) |
| GET | `/reports/overdue` | admin | missed cleanings per schedule occurrence (default last 7 days, max 62) |
| GET | `/reports/proof?format=pdf\|csv` | admin | uploads to the private `exports` bucket, returns `{url, expires_in: 300}` |
| GET | `/audit/verify` | admin | recomputes the whole chain, reports the first broken link |
| GET | `/audit` | admin | paginated audit entries |
| GET | `/scans/:id` | owner or admin | one scan with signed photo URL; admins also get its audit entries (hashes) and the chain status. Someone else's scan → 404 |
| GET | `/rooms/:id` | admin | room detail: schedules, last cleaned, recent scans, today, 14-day overdue history |
| GET | `/staff/:id` | admin | staff detail: on duty, today, assigned rooms, recent scans |
| POST / DELETE | `/push/register` | any | store / remove this phone's Expo push token (`ExponentPushToken[...]`, validated). Needs `0004` |
| GET | `/staff` | admin | staff list for assignment / filters |
| GET | `/dashboard/summary` | admin | KPI numbers + detail lists |
| GET | `/health` | public | liveness |

## Overdue push job

`src/jobs/overdue-notifier.ts`, started from `server.ts` only (never in tests/smoke), every 60 s. The pure parts
(`src/lib/push.ts`) are unit tested; the smoke test drives `runOverdueNotifier()` with a fake sender: one push per
occurrence, nothing on the second run, dead tokens removed, no throw when the push service is down. If migration `0004`
has not been run the job logs one clear line and disables itself instead of failing every minute.

## Design notes

- **Auth**: tokens are verified with `supabase.auth.getUser(token)` (no local JWT secret). The role is read from the
  `profiles` row on every request, never from the request body or token claims. `authenticate` and `requireAdmin`
  run in Fastify's `onRequest` hook, i.e. **before** body validation, so an unauthorised caller learns nothing about
  the schema.
- **Idempotency** lives in Postgres: `scans.id` *is* the client UUID and `create_scan()` uses
  `INSERT … ON CONFLICT DO NOTHING`, writing the audit row in the same transaction.
- **Audit chain**: `append_audit()` takes an advisory lock, reads the previous hash and inserts the next row, so
  concurrent scans cannot fork the chain. Rows are written for scan creation, photo attachment (with the file's
  SHA-256), room/schedule changes, QR regeneration, exports and password events.
- **Status logic** is pure TypeScript in `src/lib/status.ts` (unit tested). Rules and edge cases are in the root README.
- **Rate limiting** (`@fastify/rate-limit`): 300/min globally, 10/min on auth routes. **helmet**, **CORS** allow-list,
  1 MB JSON body limit, 5 MB file limit.
- Errors from Postgres/Supabase are logged server-side and returned as a generic `500`.
