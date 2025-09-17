# Old Age Home Booking - MVP (Postgres + Node)

This is a simple, mobile-first responsive web app to let donors book event visits (birthdays, festival visits etc.). It uses Node.js + Express and Postgres, and includes a reminder worker that emails donors 24 hours and 1 hour before approved appointments.

This package includes:
- Server: `server.js`
- Postgres initialization: `db.js`
- Reminder worker: `reminder_worker.js` (cron job, scheduled by node-cron)
- Frontend: `public/` (mobile-first responsive, Tailwind CDN)
- Docker Compose for local Postgres
- `.env.example` for environment variables

---

## Quick local run (recommended for testing)

### Requirements
- Node.js 18+ and npm
- Postgres (local or via Docker Compose)
- SMTP credentials (SendGrid / Gmail App Password / any SMTP)

### Option A: Run Postgres with Docker Compose (quick)
```bash
docker-compose up -d
# this starts Postgres on localhost:5432 with:
# user=postgres, pass=postgres, db=oldagebook
```

Set env variables (create `.env` from `.env.example`):
```
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/oldagebook
DATABASE_SSL=false
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=admin123
ADMIN_JWT_SECRET=change_this_secret
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-pass
FROM_EMAIL="Old Age Home" <noreply@example.com>
BASE_URL=http://localhost:3000
```

Install and run:
```bash
npm install
npm run dev
# Server runs at http://localhost:3000
# Worker can be started with: npm run worker
```

Open `http://localhost:3000` in your phone or desktop browser.

---

## Deploying to a managed host (Render, Heroku, Railway)

### 1) Create a Postgres managed DB
- On Render / Railway / Heroku, create a new Postgres database.
- Copy the connection string (something like `postgresql://user:pass@host:5432/dbname`).

### 2) Create the Web Service
- Create a new Web Service (Render) or App (Heroku).
- Set the build & start commands:
  - Build: `npm install`
  - Start: `npm start`
- Set environment variables (in the dashboard or CLI):
  - `DATABASE_URL` = your Postgres URL
  - `DATABASE_SSL` = `true` if your DB requires SSL (many managed DBs do)
  - `ADMIN_EMAIL` = admin@example.com
  - `ADMIN_PASSWORD` = a secure password (change default)
  - `ADMIN_JWT_SECRET` = a long random secret
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`
  - `FROM_EMAIL` = e.g. "Old Age Home" <noreply@yourdomain>
  - `BASE_URL` = https://your-app-url.example

### 3) Reminder Worker
You need the reminder worker to run on schedule:
- **Render:** create a Cron Job or a Background Worker. Use command: `node reminder_worker.js` and schedule every 15 minutes.
- **Heroku:** add the Heroku Scheduler add-on and schedule `node reminder_worker.js` to run every 10-15 minutes.
- **Railway:** create a recurring job or separate worker service.

### 4) Domains & TLS
- Attach custom domain in hosting provider UI.
- Managed hosts provide automatic TLS (Let's Encrypt) — enable it.

### 5) Notes for production
- Use `DATABASE_SSL=true` if your managed Postgres requires SSL.
- Use a proper secret for `ADMIN_JWT_SECRET`.
- Do not store credentials in repo. Use environment variables in host dashboard.
- Consider using a persistent session store or prefer JWT (this project uses JWT for admin).

---

## Files & scripts

- `npm start` → runs server
- `npm run dev` → runs nodemon (development)
- `npm run worker` → runs reminder worker immediately (useful for testing)
- static frontend pages in `public/`

---

## How the reminder worker works

`reminder_worker.js` uses node-cron (default schedule is `*/15 * * * *`) and:
- Finds approved appointments occurring within the next 24 hours and sends 24h reminders (once).
- Finds approved appointments occurring within the next 1 hour and sends 1h reminders (once).
- Marks flags (`reminder_24_sent`, `reminder_1_sent`) to avoid duplicate reminders.

You can adjust schedule via `REMINDER_CRON` env var in `.env`.

---

## Switching to a production-ready deployment
- Replace `nodemailer` SMTP with SendGrid or Mailgun for better deliverability.
- Add a persistent session/cache if you plan to extend sessions.
- Add monitoring (Sentry), logging, and health checks.
- Move attachments and media (if added later) to an object store (S3).

---

If you want, I can now:
- create a GitHub-ready repo structure with commit-ready files,
- provide a single-click Render deployment template (steps),
- or create a short video-style checklist you can follow to go live.

