# GhostPulse

Uptime monitoring for small teams, built for web agencies. Self-host GhostPulse to organise websites by client, send outage and recovery alerts, and share printable monthly reports. The agency owns the deployment and database.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FGhostChatDev%2FGhostPulse-by-GhostAgent&env=DATABASE_URL,DASHBOARD_PASSWORD,SESSION_SECRET,CRON_SECRET,RESEND_API_KEY,ALERT_EMAIL,ALERT_FROM&project-name=ghostpulse)

**Requirements:** Node.js 22, PostgreSQL, a Resend account with a verified sender, and a scheduler. Hosting, database and email services are separate from this source-code product. Confirm their current plans and limits before buying.

## Deploy on Vercel

Buyer setup — three steps:

1. **Prepare your services.** Create an empty PostgreSQL database (Neon or another provider), a Resend API key and verified sending address. Copy `.env.example` to `.env` and replace its example values. Set a strong `DASHBOARD_PASSWORD`, independent random `SESSION_SECRET` and `CRON_SECRET`, and your database and email settings. Never commit `.env`.
2. **Deploy.** Use the Vercel button above, enter the environment variables, and deploy. The included `vercel.json` routes requests to the server and schedules `/api/cron` every minute. Choose a Vercel plan that supports this cron frequency. If using an external scheduler instead, remove the Vercel cron entry from your own deployment configuration and call `/api/cron` every minute with `Authorization: Bearer <your CRON_SECRET>`. Do not put the secret in the URL.
3. **Connect a client.** Open your deployment, sign in with the dashboard password, and follow **Add your first monitor**. Add the client’s contact email and optional Slack or Discord webhook, add their website and select that client, then save and press **Check now**. Check email delivery and a controlled outage/recovery on a site you own before onboarding paying clients.

Database migrations in `migrations/` are applied in filename order by the app when it first connects. Use an account that can create the tables and functions. Back up an existing database before upgrading.

### Run locally

```bash
npm install
cp .env.example .env
# Edit .env with your own service settings before continuing.
node --env-file=.env server.js
```

Open `http://localhost:3000`. The app does not automatically load `.env`; use the command above or export the variables before `npm start`. The local scheduler wakes every 30 seconds and checks only due monitors. Set `LOCAL_SCHEDULER=off` when another scheduler handles the same deployment.

On Vercel, or with `REQUIRE_DASHBOARD_PASSWORD=1`, the dashboard password must be configured before sign-in. Local first-password setup exists for development; do not expose an unconfigured deployment publicly.

## Agency features

- **Client organisation:** client names, logos, accents and contact destinations; assign monitors and filter by client.
- **Real URL checks:** expected HTTP status, optional keyword, response time, pause/resume and intervals of at least one minute.
- **Client outage alerts:** one failed check alone does not mark the monitor down. A second consecutive failure confirms the outage; the first subsequent successful check sends recovery. Quick confirmation checks can occur within the same scheduled run. Email and Slack/Discord webhooks use the assigned client’s destinations, not another client’s inbox.
- **Legacy compatibility:** unassigned monitors retain the original three-failure rule and agency email destination. Assign a client to use the two-failure rule. No repeated down alert while a monitor remains down.
- **Delivery tracking:** outage/recovery channels are recorded separately. Failed alerts retry on later cron runs, up to five attempts. Configure and test both destinations; webhook URLs are secrets.
- **Monthly reports:** in **Clients**, open the client’s report and use **Print report** to print or save as PDF. Reports cover the previous UTC calendar month: uptime percentage, incident count and average response time. The scheduler emails clients with a contact email on the first UTC day of the month; a durable delivery record prevents ordinary duplicate sends.
- **SSL expiry:** active HTTPS monitors are inspected at most daily after a successful inspection. Certificates entering the 14-day warning window notify the monitor’s client destinations; successful warnings are remembered per certificate. Inspection failures do not count as successful checks. HTTP monitors have no certificate to inspect.
- **First-run guide and demo:** three setup steps plus **Load demo data**. The demo creates a labelled client and paused example monitor, never invented uptime or alert history. Repeated clicks do not create duplicate demo records; existing monitors are left alone.
- **Public status pages:** share only pages intended to be public. The agency dashboard and client reports require the dashboard session.

## Environment reference

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string; required. Use the provider’s TLS settings. |
| `DASHBOARD_PASSWORD` | Shared agency dashboard password, at least eight characters; required for public deployments. |
| `REQUIRE_DASHBOARD_PASSWORD` | Set `1` to enforce configured-password setup outside Vercel too. |
| `SESSION_SECRET` | Independent long random string for signing sessions; set for production. |
| `CRON_SECRET` | Independent long random string for authenticated scheduler calls. |
| `RESEND_API_KEY` | Resend key for actual email delivery. |
| `ALERT_FROM` | Verified sending address, for example `GhostPulse <monitor@example.com>`. |
| `ALERT_EMAIL` | Agency email for unassigned monitors. Client destinations are set in the dashboard. |
| `RESEND_API_URL` | Optional email API override; normally leave empty. |
| `STATUS_SLUG` | Agency public status path suffix; default `status` gives `/status/status`. |
| `BUSINESS_NAME`, `BUSINESS_LOGO_URL`, `BRAND_ACCENT` | Agency public-page branding; accent uses `#RRGGBB`. |
| `PORT` | Local HTTP port; default `3000`. |
| `LOCAL_SCHEDULER` | Set `off` to disable the local scheduler. |
| `TEST_DATABASE_URL` | Disposable PostgreSQL database for database tests; never a production database. |

Missing email configuration is reported as a delivery failure, not a successful send. No global webhook environment variable is needed: enter each client’s webhook in their client form.

## What you are buying — and the limits

This is source code for one agency-operated installation, not a hosted monitoring service or a complete subscription business. There is one shared dashboard password, not individual staff accounts or client logins. Clients receive alerts, reports and deliberately public status links; do not give clients the agency password.

Uptime is based on recorded scheduled checks, not a contractual availability guarantee. Confirmation probes are excluded from uptime samples. Monthly report membership reflects current monitor-to-client assignments; moving or deleting monitors can change historical totals. No samples means **No data**, not 100% uptime. Keep the scheduler running throughout the first UTC day to send monthly emails; there is no later-day catch-up job.

There are no billing tools, SMS alerts, multi-region probes, maintenance windows or incident-note editor. The SSL feature is an expiry warning, not a certificate-renewal service. Monitor only systems you own or have permission to test. Review privacy, retention, backups, monitoring load and provider limits for your own operation.

GitHub Pages serves a static overview only. It cannot run the real dashboard, scheduler or database. Deploy the server to Vercel or a Node.js host.

## Verification before handing to a client

Use a **disposable** PostgreSQL database; some existing tests truncate tables.

```bash
# Export both to the same disposable database, never your live data:
export DATABASE_URL='postgres://USER:PASSWORD@HOST/ghostpulse_test'
export TEST_DATABASE_URL="$DATABASE_URL"
npm test
npm run build
```

The database CI workflow supplies PostgreSQL and runs the full test suite and build. Added tests cover client alert rules and destinations, fixed calendar-month report data and duplicate delivery, fake certificate expiry dates, and persistent, duplicate-safe demo loading. Existing tests are retained.

Before selling a hosted installation, also sign in and check the dashboard at 320px and desktop widths, add and edit a client and monitor, reload, trigger a controlled outage and recovery, confirm both alert channels, print a monthly report, and verify your scheduler and sender configuration. An unauthenticated screenshot does not verify the dashboard.

## Licence

MIT; see [LICENSE](LICENSE). Commercial use, modification, redistribution and sale are permitted with the copyright and licence notice retained. The software is supplied without warranty. This licence does not include third-party hosting, email service, support commitments or exclusive ownership.

---
Built with [Ghost Code](https://ghostchat.tech).
