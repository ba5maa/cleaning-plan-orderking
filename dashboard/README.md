# Admin dashboard (React + Vite + Tailwind)

Admin-only web app: KPIs, rooms & schedules with printable QR codes, proof trail with exports and audit verification,
password reset page, and a live scan feed. TypeScript strict, Tailwind v4, React Router 7, TanStack Query.

## Setup

```bash
cd dashboard
nvm use                       # Node 22.13+
npm install
cp .env.example .env          # public values only: Supabase URL, anon/publishable key, API URL
npm run dev                   # http://localhost:5173  (backend must be running on :3000)
```

`.env` holds **only public values**. The Supabase service-role key must never be placed here.

| Variable | |
|---|---|
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | Used for sign-in (Supabase Auth) and the Realtime live feed |
| `VITE_API_URL` | Backend base URL (default `http://localhost:3000`) |
| `VITE_APP_TIMEZONE` | Optional display timezone, default `Africa/Cairo` (match the backend's `APP_TIMEZONE`) |

Demo login: `admin@orderking.test` / `Demo#Pass2026!`. **Staff accounts are refused** (no session is kept).

## Scripts

`npm run dev` · `npm run build` (typecheck + production build) · `npm run preview` (serves `dist` on :5173) ·
`npm run typecheck` · `npm run lint`

## Pages

| Route | |
|---|---|
| `/login` | Supabase Auth, then `GET /auth/me`; non-admins are signed out immediately with a message. Forgot-password link |
| `/` | KPI cards (cleanings today, overdue/missed rooms, staff on duty), each opens a list whose rows open a detail panel; live scan feed |
| `/rooms` | Create/edit rooms, schedules (frequency, days, window incl. past-midnight, staff), deactivate, QR modal, **regenerate QR with confirmation** |
| `/print/qr/:roomId`, `/print/qr` | Print-friendly QR pages (one room per A4 page) |
| `/proof` | Cleanings table with room / staff / period filters, photo preview (signed URL), Overdue view, Audit log, **PDF / CSV export**, **Verify audit chain** |
| `/reset-password` | Public. Reads the recovery token from the URL fragment, **strips it from the address bar**, sends it to `POST /auth/reset-password` |

## Detail panels

One panel system (`src/components/Panels.tsx`): a right-hand drawer with a stack, **Back** and **Esc**, opened from KPI
lists, Proof Trail rows (and the room / staff cells), overdue rows, the Rooms page and live-feed items.
- **Scan**: large photo (signed URL), room and staff links, scanned (device clock) vs synced (server clock), checklist
  with notes, audit entries with `prev_hash` / `hash` (copyable) and the chain status.
- **Room**: schedules, today, last cleaned, recent scans, 14-day overdue history, QR (black on white) + print link.
- **Staff**: on duty, today, assigned rooms, recent scans.

## Theme

Light / System / Dark switch in the sidebar (persisted in `localStorage`, Tailwind `dark` class, applied before first
paint). Dark mode remaps the colour variables in `src/index.css`; QR codes and the print page stay black on white.

## Notes

- **Auth provider**: the router renders a spinner (never a redirect) until the stored session has been checked once,
  so reloading a deep link does not bounce through `/login`. `detectSessionInUrl` is off, so a recovery link can never
  silently become a (possibly non-admin) login session.
- **Live feed** (bonus): a Supabase Realtime `postgres_changes` subscription on `public.scans`. RLS decides who
  receives events: only admins (policy `scans_select`).
- Responsive: full sidebar on desktop, icon rail on tablet, drawer on small screens.
- The Supabase redirect URL `http://localhost:5173/reset-password` must be allow-listed (Authentication → URL Configuration).
