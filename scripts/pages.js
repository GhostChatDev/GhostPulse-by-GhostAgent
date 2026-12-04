// Writes dist/index.html: a small info page for GitHub Pages. GhostPulse itself needs a server
// (Vercel or `npm start`) with a Neon database, so Pages only explains where the real app runs.
import { mkdirSync, writeFileSync } from 'node:fs';

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GhostPulse: uptime monitoring for small teams</title>
<style>
:root{--bg:#F6F8F7;--surface:#FFFFFF;--border:#DDE5E1;--text:#14231D;--muted:#55665F;--accent:#0F7A57;--r:12px}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:640px;margin:0 auto;padding:48px 16px}
.card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r);padding:24px}
h1{font-size:32px;line-height:1.2;margin:0 0 8px}h2{font-size:20px;margin:24px 0 8px}
.muted{color:var(--muted)}a{color:var(--accent)}
a.btn{display:inline-flex;align-items:center;min-height:44px;padding:8px 16px;margin-top:16px;border-radius:var(--r);background:var(--accent);color:#fff;text-decoration:none;font-weight:600}
</style>
</head>
<body>
<main>
  <div class="card">
    <h1>GhostPulse</h1>
    <p class="muted">Uptime monitoring for small teams</p>
    <p>GhostPulse checks your websites every few minutes from a cron job, keeps the history in a Neon Postgres database and sends an alert email when a site goes down or comes back.</p>
    <h2>Where it runs</h2>
    <p>The monitor needs a server and a database, so this page is only an overview. Deploy your own copy on Vercel in 3 steps: the README's "Deploy on Vercel" section shows how.</p>
    <a class="btn" href="https://github.com/GhostChatDev/GhostPulse-by-GhostAgent#deploy-on-vercel">Read the deploy steps</a>
  </div>
</main>
</body>
</html>
`;

mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/index.html', import.meta.url), html);
console.log('Built dist/index.html (Pages overview)');
