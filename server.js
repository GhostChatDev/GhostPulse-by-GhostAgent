import http from 'node:http';
import { handle } from './lib/app.js';
import { runDue } from './lib/monitor.js';
import { ready } from './lib/db.js';
import { sendMonthlyReports } from './lib/reports.js';

const port = Number(process.env.PORT || 3000);
http.createServer(handle).listen(port, () => console.log(`GhostPulse on http://localhost:${port}`));

// Local scheduler (on Vercel, vercel.json's cron calls /api/cron instead).
if (process.env.LOCAL_SCHEDULER !== 'off' && process.env.DATABASE_URL) {
  setInterval(() => runDue().then(async () => sendMonthlyReports(await ready())).catch((e) => console.error('scheduler:', e.message)), 30000).unref();
}
