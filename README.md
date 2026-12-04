# GhostPulse

Uptime monitoring for small teams. It checks your websites on a schedule, keeps the history in Postgres, emails you when a site goes down and again when it comes back, and gives you a public status page.

## What it does

- **Checks your URLs.** Each monitor has a URL, a name, an interval (1 minute or more), an expected HTTP status and an optional keyword. Every check records the status code, the response time in ms and whether the keyword was in the page.
- **Keeps history.** All checks are stored in Postgres. The dashboard shows uptime % for the last 24 hours, 7 days and 30 days, and the average response time.
- **Sends alerts.** After 3 failed checks in a row it sends one "down" email. When the site answers correctly again it sends one "recovered" email. One failed check alone sends nothing. Every alert is logged with its time.
- **Manages monitors.** Add, pause, resume, edit and delete monitors from the dashboard.
- **Public status page.** `/status/<slug>` needs no login. It shows each monitor as up or down with its 30-day uptime, your logo and your accent colour.
- **One password.** The dashboard has a single password. There are no accounts or sign-ups.

## What it does not do

- No billing, subscriptions, SMS, users, roles or teams.
- No checks more often than once a minute, and no checks from several regions.
- No incident notes or maintenance windows.

The monitor is `server.js` / `api/index.js` with a Neon database, cron checks and alert emails; `/` serves the dashboard (`public/dashboard.html`). If `DATABASE_URL` is missing, every page says "Database not set up" instead of failing. `npm run build` also writes `dist/index.html`, a short overview page for GitHub Pages that links to the deploy steps.

## Run it locally

Needs Node 20+ and a Postgres database.

```bash
npm install
export DATABASE_URL=postgres://user:pass@localhost:5432/ghostpulse
export RESEND_API_KEY=re_YOUR_KEY        # optional locally: without it alerts are logged as "not sent"
export ALERT_EMAIL=you@example.com
npm start                                # http://localhost:3000
```

The database tables are created on first start from `migrations/001_init.sql`. Locally, `server.js` runs the scheduler every 30 seconds (set `LOCAL_SCHEDULER=off` to stop it).

Locally, the first password you enter on the dashboard becomes the dashboard password, unless you set `DASHBOARD_PASSWORD`. On Vercel (or anywhere with `REQUIRE_DASHBOARD_PASSWORD=1`) that first-sign-in setup is switched off and `DASHBOARD_PASSWORD` is required, so a stranger can't claim a public deployment.

Checks run on a fixed schedule from when the monitor was added, so a cron run that arrives a few seconds late doesn't skip a check. If an alert email fails (for example Resend times out), it is retried on the next runs, up to 5 attempts; every attempt is logged on the alert.

## Deploy on Vercel

1. **Get your keys.** Create a Neon Postgres database and copy its connection string, then create a Resend API key and verify the domain you send alerts from.
2. **Import and configure.** In Vercel, choose Add New → Project, import this repository, and add the environment variables listed in `.env.example` (table below). `DATABASE_URL`, `DASHBOARD_PASSWORD`, `CRON_SECRET`, `RESEND_API_KEY` and `ALERT_EMAIL` are required.
3. **Deploy and check.** Press Deploy. `vercel.json` already sends every path to the app and runs `/api/cron` every minute. Open your Vercel URL, sign in with your dashboard password, add a monitor and press Check now.

Environment variables:

| Variable | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | yes | Neon connection string |
| `DASHBOARD_PASSWORD` | yes | the one dashboard password (sign-in stays off until it is set) |
| `SESSION_SECRET` | recommended | a long random string for signing sessions |
| `CRON_SECRET` | yes | a long random string; Vercel cron sends it to `/api/cron` |
| `RESEND_API_KEY` | yes | your Resend key |
| `ALERT_EMAIL` | yes | where alerts go |
| `ALERT_FROM` | no | sender, default `GhostPulse <onboarding@resend.dev>` |
| `STATUS_SLUG` | no | the status page path, default `status` → `/status/status` |
| `BUSINESS_NAME` | no | shown on the status page |
| `BUSINESS_LOGO_URL` | no | logo shown on the status page |
| `BRAND_ACCENT` | no | accent colour as `#RRGGBB` |

The cron job in `vercel.json` calls `/api/cron` every minute:

```json
{ "crons": [{ "path": "/api/cron", "schedule": "* * * * *" }] }
```

Each run checks only the monitors whose interval has passed. Vercel's Hobby plan runs cron jobs at most once a day, so one-minute checks need a paid Vercel plan (or any outside scheduler that calls `/api/cron` with `Authorization: Bearer $CRON_SECRET`).

## Tests

```bash
DATABASE_URL=postgres://... npm test
```

The tests run against a real Postgres and cover: one failed check sends no alert, three in a row send one down email, recovery sends one email, alerts are logged, intervals and pausing are respected, uptime and average response time come from stored checks, the dashboard API refuses requests without the password, and the status page loads without login.

---
<img src="https://ghostchat.tech/icons/ghost-code-dev.png" width="20" height="20" alt="" align="top"> Built by [Ghost Code Dev](https://ghostchat.tech)
