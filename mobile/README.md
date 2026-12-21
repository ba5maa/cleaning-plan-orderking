# Mobile app (Expo SDK 58, React Native, Expo Router)

Staff app: today's rooms, QR scan with optional checklist + photo, **offline queue with automatic sync**, history and
profile. TypeScript strict. **No Supabase keys in this app**: it only talks to the backend API.

## Setup

```bash
cd mobile
nvm use                 # Node 22.13+
npm install             # .npmrc sets legacy-peer-deps
npx expo start          # scan the QR with Expo Go (Android) or the Camera app (iOS)
```

1. Start the backend first (`cd ../backend && npm run dev`, listens on `0.0.0.0:3000`).
2. Phone and PC must be on the **same Wi-Fi**. The app derives the API host from the Expo dev server (your PC's LAN IP),
   port 3000. Override with `EXPO_PUBLIC_API_URL=http://<ip>:3000` (see `.env.example`).
3. Allow inbound TCP **3000** (and 8081) for Node in the Windows firewall if the phone can't connect.
4. Sign in with the demo account: `staff@orderking.test` / `Demo#Pass2026!`.
5. Print a room's QR from the dashboard (Rooms & Schedules → QR → Print page) or show it on screen, and scan it.

The camera scanner needs a **real device or an emulator with a camera feed**; QR content is `orderking://room/<room_id>/<qr_token>`.

## Scripts

| Script | |
|---|---|
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint (expo config) |
| `npm test` | vitest: sync engine, queue state machine, local reminders, theme contrast, QR parsing |
| `npm run test:e2e` | needs a running backend: `E2E_API_URL=http://localhost:3000 npm run test:e2e`. Runs the real `api()` + `runSync()` + `uploadScanPhoto()` code against it (photo stored, signed URL returns the same bytes, retry safe) |
| `npm run doctor` | `expo-doctor` |
| `npm run export:android` / `export:ios` | production bundle export (compiles the whole app with Hermes) |

## Structure

```
app/                     Expo Router screens
  (auth)/                login · register · forgot-password
  (tabs)/                index (Rooms) · scan · history · profile
  scan-details.tsx       checklist + photo after a scan (modal)
  scan-result.tsx        confirmation: confirmed / saved offline / rejected
  change-password.tsx · edit-name.tsx · appearance.tsx · notifications.tsx
  sync.tsx               Sync details: every queue item, its scan/photo state, last error, Retry / Skip photo / Discard
  room/[roomId].tsx      room detail · scan/[id].tsx confirmed scan detail · queue/[id].tsx pending item detail
src/lib/
  api.ts                 fetch wrapper: timeout, standard error shape, 401 → logout (not for login/change-password)
  auth.tsx · storage.ts  session in expo-secure-store, auto-logout at token expiry and on any 401
  sync-engine.ts         PURE offline algorithm (unit tested)
  sync.tsx               provider: persists the queue, NetInfo + AppState + interval triggers, single-flight lock
  queue-store.ts         AsyncStorage queue (per user) + queued photo files in the documents directory
  qr.ts                  QR payload parser
src/lib/queue-model.ts   PURE queue state machine (scan_state / photo_state, summary for the banner)
src/features/            SyncBanner, notifications (remote + local reminders), reminders.ts (pure)
src/ui/                  ThemeProvider + palettes (light/dark), components, Logo (react-native-svg, same mark as the dashboard)
```

## How offline works

1. **Scan** (`expo-camera`) → `scanned_at` is captured the moment the code is read.
2. **Confirm**: the cleaning is *always* written to the local queue first with a client `scan_id` (UUID from
   `expo-crypto`). The photo is resized (1600 px, JPEG 0.7) and copied into the documents directory so the OS can't
   purge it.
3. **Two independent steps with separate state**: `scan_state` (pending → synced | rejected) and `photo_state`
   (none | pending | uploaded | failed), each with its own error text and attempt counter. The scan is marked synced
   the moment the server has it (`created` or `duplicate`); the photo is retried on its own until it is attached
   (`already_attached` counts as done). An item is **complete only when both are done**, then it leaves the queue.
   A permanent photo error (e.g. the file is not an image) becomes *failed* with the file kept: retry or skip it, it
   never blocks the scan or the banner forever.
4. **Triggers**: reconnect (NetInfo), app foreground, a 45 s timer while something waits, right after confirming, and
   **Sync now**. Single-flight. NetInfo's reachability probe points at the API's `/health`, so a LAN-only Wi-Fi without
   internet is not mistaken for "offline".
5. **Banner** (every tab): offline · syncing · N waiting (with the short last error) · needs attention · "all synced"
   flash, then it disappears. Tap it (or Profile → Sync details) for the per-item view.

### The bug this fixed

Expo SDK 52+ `fetch` does not understand React Native's legacy FormData part `{ uri, name, type }`; it threw a
`TypeError`, which the API wrapper mapped to "network error", so the engine treated every photo upload as *offline* and
retried forever (banner stuck on "waiting to sync", scans on the dashboard but no photo). The upload now appends a
`File` from `expo-file-system` (a Blob), exactly like the avatar fix in the time-tracker project, genuine local errors
are classified as `client` (never "offline"), and the photo state is separate from the scan state. `npm run test:e2e`
reproduces the old shape as a documented failing case.

Scan history is judged by the device time of the scan, not the sync time, so a cleaning scanned offline at 08:10 and
synced at 11:00 still counts for the 08:00–10:00 window.

## Keyboard, safe areas, theme

- `KeyboardAwareScrollView` (react-native-keyboard-controller, included in Expo Go) on every form: the focused field
  scrolls above the keyboard, taps outside dismiss it, return keys chain (next → done), and multiline/numeric fields
  get an iOS "Done" bar (`InputAccessoryView`).
- The tab bar and every detail screen add the device's safe-area inset (home indicator / Android nav bar) plus padding.
- Light / dark / system theme (Profile → Appearance). The status bar follows it.

## Notifications

Profile → Notifications. Remote push needs `EXPO_PUBLIC_EAS_PROJECT_ID` (see `.env.example` and the root README);
otherwise the app uses local reminders at the end of each still-due window, cancelled when the room is scanned.
Tapping either opens that room's detail. Remote push works in Expo Go on iOS, not on Android.

## Known limits

- The token is not refreshed: per the brief the app **logs out at token expiry** (Supabase default 1 h). The queue is
  stored per user and survives logout; it syncs after the next sign-in.
- Offline, the room name is only known if the room was in today's cached list; otherwise the queue shows "Room".
