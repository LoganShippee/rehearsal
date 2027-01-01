# Rehearsal Online Homework — Production Deploy & Classroom Pilot Guide

This checklist deploys the **Rehearsal Online Homework** backend (`rehearsal-hw`) to Cloudflare Workers + D1 + R2 and walks through the 5-device pre-launch classroom pilot.

---

## 1. Create Cloudflare D1 Database & Apply Schema

```bash
cd tools/hw-worker
npx wrangler login
npx wrangler d1 create rehearsal-hw
```

1. Copy the returned `database_id` into [`wrangler.toml`](./wrangler.toml) under `[[d1_databases]]`.
2. Apply the schema remotely:

```bash
npx wrangler d1 execute rehearsal-hw --remote --file=./schema.sql
```

---

## 2. Create R2 Bucket & 90-Day Audio Expiration Lifecycle Rule

```bash
npx wrangler r2 bucket create rehearsal-hw-media
```

In the Cloudflare Dashboard → **R2** → `rehearsal-hw-media` → **Settings** → **Object lifecycle rules**:
- Add rule for prefix `audio/` → **Delete object after 90 days**.
- The daily Worker cron (`0 7 * * *` in `src/cron.js`) also sweeps expired `audio_r2_key` references in D1 while preserving student numeric scores and feedback.

---

## 3. Configure Secrets (`wrangler secret put`)

Generate a strong 32-byte `SESSION_PEPPER`:

```bash
openssl rand -hex 32
```

Upload required & feature secrets from `tools/hw-worker/`:

```bash
npx wrangler secret put SESSION_PEPPER         # Required in production (from openssl rand -hex 32)
npx wrangler secret put RESEND_API_KEY         # Teacher 6-digit login code emails
npx wrangler secret put GOOGLE_CLIENT_ID       # Optional Google SSO (scopes: openid email profile)
npx wrangler secret put STRIPE_SECRET_KEY      # Teacher billing Checkout & Customer Portal
npx wrangler secret put STRIPE_WEBHOOK_SECRET  # Stripe webhook signing secret (whsec_...)
npx wrangler secret put ADMIN_SECRET           # Shared secret for School PO license grants
```

---

## 4. Configure Google OAuth, Resend & Stripe

### Google Cloud Console (Optional SSO)
1. Create an **OAuth 2.0 Web Client ID** requesting **only** `openid`, `email`, and `profile`.
2. Under **Authorized JavaScript origins**, add:
   - `https://loganshippee.github.io` (and any custom production domain)
3. Set `GOOGLE_CLIENT_ID` via `wrangler secret put` and configure the matching `HW_GOOGLE_CLIENT_ID` on the frontend if Google Sign-In is enabled.

### Resend
1. Verify your sending domain in Resend (e.g. `rehearsalapp.com`).
2. Set `FROM_EMAIL = "Rehearsal <noreply@rehearsalapp.com>"` in [`wrangler.toml`](./wrangler.toml).

### Stripe Billing
1. Run `tools/hw-worker/stripe-setup.py KEY_FILE SERVER_URL WEBHOOK_SECRET_OUT` (add `--live` only for the real go-live, with Logan's OK). It makes the $9/month and $79/year prices, the `EARLY49` code ($30 off the first year), the Manage billing page (cancel at the end of the period, switch month/year) and the webhook, and is safe to run again.
2. Put the two `price_...` IDs it prints into the wrangler config (`STRIPE_PRICE_ID_MONTHLY`, `STRIPE_PRICE_ID_ANNUAL`), and set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` with `wrangler secret put NAME < FILE`. The app shows the prices from `PRICE` in `web/hw-billing.js`.
3. The Stripe account uses **Managed Payments** (Stripe is the seller, files sales tax and answers payment questions, for 3.5% extra). It needs the product's tax code, which the script sets. On staging, `tools/hw-worker/stripe-trial.py TEST_KEY_FILE` tries buying, cancelling, a failed card and deleting an account.
4. Before real charging, in the live Stripe Dashboard: turn on renewal reminder and failed-card emails, set the support email and the terms and privacy links for Checkout, and look at the Managed Payments refund setting. Tell teachers who already have accounts first (`site/pricing.html` promised notice), and publish `site/` in the same sitting (`site/terms.html` holds the refund rules).
5. **Refund requests** (yearly, within 30 days, 10 scans or fewer since the payment): look up the count with `npx wrangler d1 execute rehearsal-hw --remote --command "SELECT COUNT(s.file_key) AS scans, t.plan_interval FROM teachers t LEFT JOIN scan_usage s ON s.teacher_id = t.id AND s.created_at >= t.plan_period_start WHERE t.email = 'THEIR EMAIL'"`, then refund and cancel in Stripe.
6. The webhook is only a nudge: `src/stripe-sync.js` re-reads the customer's subscriptions from Stripe each time, so resending an old event from the Dashboard is always safe and fixes a plan that looks wrong.
7. Billing (and the scan limits in `src/scan-usage.js`) is on only while `STRIPE_SECRET_KEY` and a price ID are set. Removing the price IDs switches both off.

---

## 5. Deploy Worker & Smoke-Check

Update `[vars]` in [`wrangler.toml`](./wrangler.toml):
- `DEV_MODE = "false"`
- `APP_ORIGINS = "https://loganshippee.github.io"` (plus any custom school host)
- `PRIVACY_URL = "https://loganshippee.github.io/rehearsal/privacy.html"`

Deploy:

```bash
cd tools/hw-worker
npx wrangler deploy
```

Verify deployed endpoints:

```bash
curl -sS https://<your-worker>.workers.dev/api/health
curl -sSI https://<your-worker>.workers.dev/privacy
```

Run automated test suites locally from the repo root:

```bash
/usr/bin/python3 tests/hw-schema-test.py
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/hw-worker-unit.mjs
```

---

## 6. Cross-Device Classroom Pilot Checklist

Verify all 5 target environments end-to-end against staging/production before district rollout:

| Device / Client | Must Verify |
| --- | --- |
| **Mac Desktop App** | Email 6-digit login, Desktop Google OAuth system-browser polling (`hw-oauth.html`), Assign from Sight Reading & Score Practice, printable cut-out Student Code Sheet, Gradebook audio playback |
| **Windows Desktop App** | Email 6-digit login, Desktop Google OAuth system-browser polling (`hw-oauth.html`), Class creation & CSV export |
| **School Chromebook** | Student Portal (`hw.html?code=...`), Personal 6-char Code login, mic capture + 8-tap Audio Sync Check, True Sight-Read study timer lock, IndexedDB offline queue + Retry Upload after toggling Wi-Fi |
| **iPad Safari** | Touch Tap Pad rhythm grading, microphone recording playback, Audio Sync Check calibration |
| **iPhone / Android Phone** | Responsive Student Portal layout, code input formatting, Audio-Only recording submission & status refresh |

---

## 7. Issuing a School Purchase Order (PO) License

```bash
curl -X POST https://<your-worker>.workers.dev/api/admin/po-grant \
  -H "Authorization: Bearer $ADMIN_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "director@lincolnhigh.edu",
    "name": "Ms. Rivera",
    "poReference": "PO-2026-4412",
    "durationDays": 365,
    "studentSoftCap": 600
  }'
```

---

## 8. Practice tracks (migration 0006)

Practice tracks let a teacher share MusicXML files with a whole class for free practice (not graded). Routes: `GET/POST /api/classes/:id/practice-tracks`, `PATCH/DELETE /api/practice-tracks/:id`, `GET /api/practice-tracks/:id/score`, `GET /api/student/practice-tracks`. Files live in R2 under `practice/<classId>/<trackId>.mxl|xml`.

Deploy order: run `tools/hw-worker/backup-d1.sh`, apply `migrations/0006_practice_tracks.sql` (staging first with `tools/staging.sh`, then production), deploy the worker, and only then publish the web UI.

---

## 9. Guest practice with just the Class Code (migration 0008)

Students can enter only the Class Code to use games, sight reading and practice tracks (no homework). Routes: `POST /api/auth/guest/join`, `GET /api/auth/guest/me`; guest tokens (`rg_…`) also work on `GET /api/student/practice-tracks` and `GET /api/practice-tracks/:id/score`. Adds `classes.guest_seat_cap` (default 40, so it is on for every class; 0 turns it off) and the `guest_devices` table.

Deploy order matters: the class list query reads `guest_devices`, so a worker deployed before the migration breaks every teacher's class list. Run `tools/hw-worker/backup-d1.sh`, apply `migrations/0008_guest_access.sql` (staging first with `tools/staging.sh`, then production), deploy the worker, and only then publish the web UI.

Guest tokens and device IDs are keyed with `SESSION_PEPPER` and do not use `PREVIOUS_SESSION_PEPPERS`: rotating the pepper signs every guest out (they just type the Class Code again), and each device may count twice toward its class's weekly limit for up to 7 days.

---

## 10. Game hours (migration 0009)

Teachers can choose when students may open the games (Rhythm Rush, Solfege Rocket) on the student page: any time, only on chosen days and times (in the teacher's time zone), or off. Set with `PATCH /api/classes/:id { gameHours }` (`null` = any time, `{ mode: 'off' }`, or `{ mode: 'times', days, from, to, tz }`). It comes back as `class.gameHours` on the class list, student sign-in, `GET /api/auth/student/me`, and guest responses. Adds the nullable `classes.game_hours` column. The games are static pages, so the student page enforces the hours, not the server.

Deploy order matters: student sign-in reads `c.game_hours`, so a worker deployed before the migration signs every student out. Run `tools/hw-worker/backup-d1.sh`, apply `migrations/0009_game_hours.sql` (staging first with `tools/staging.sh`, then production), deploy the worker, and only then publish the web UI.

---

## 11. Assign to chosen parts or students (no migration)

`src/recipients.js` keeps an assignment with `config.targetGroup` of `parts` or `students` from everyone else in the class, and strips the lists from every student reply. Deploy order: the worker first, then the web UI. The form shows "Chosen parts" and "Chosen students" only when `GET /api/auth/teacher/me` answers `capabilities.recipients: true`, so a newer app on an older server can't send a private assignment to the whole class. The other way round, an older app saving an edit doesn't send `knowsRecipients`, so the worker keeps the saved list. Don't roll the worker back past this once teachers use it: an older one shows those assignments to everyone. Worksheets don't have it yet (they would need a new column).

## 12. Mark several students at once (no migration)

`PUT /api/classes/:id/marks` also takes `studentIds` (up to 500) in place of `studentId`: one mark, one statement, all or nothing. Private notes are kept, except when clearing, which deletes the whole mark. Deploy order: the worker first, then the web UI. On an older worker **Mark several** saves nothing and says the server needs an update.

## 13. In-class grades (no migration)

An in-class grade is an `audio` assignment with `config.inClass = { points }` that the worker never publishes (`src/in-class.js`), so every student query already leaves it out, on older workers too. Scores are ordinary `grade_marks` percents, saved with `entries` on `PUT /api/classes/:id/marks`. Deploy order: the worker first, then the web UI, which checks `capabilities.inClass`. An app from before this shows the column as a draft recording with its scores.

`GET /api/student/assignments` also returns `inClassGrades`: the signed-in student's own result on each one they have a mark on (name, date, points, percent, Excused or Absent), never the teacher's note. An older student page ignores it; on an older worker the page just shows none.
