# Finance OS

**Self-hostable, open-source invoicing and expense management for freelancers, small businesses and individuals. Your financial data stays on your own server.**

[![CI](https://github.com/Hasaan-Ahmad/Finance-os/actions/workflows/ci.yml/badge.svg)](https://github.com/Hasaan-Ahmad/Finance-os/actions/workflows/ci.yml)
License: [Apache-2.0](./LICENSE)

---

## Project Status

> 🧪 **Status: In development — pre-alpha.**
>
> The invoicing, payments, expenses and budgets core works and is covered by automated tests (unit tests, integration tests against a real PostgreSQL 18, and an end-to-end Docker smoke test). Several features from the [PRD](./PRD.md) are **not built yet** (see [Core Features](#core-features)). Do not use it for real financial records until the first alpha release.

| Stage | State |
|---|---|
| Planning | ✅ Done ([Architecture.md](./Architecture.md), [PRD.md](./PRD.md)) |
| In development | ✅ Current |
| Alpha / Beta / Stable | ⏳ Not yet |

---

## Introduction

Finance OS helps you:

- **Send correct invoices** — reusable customers, live preview, gap-free numbering such as `INV-2026-001`, server-generated PDFs.
- **Know who owes you what** — real partial payments: every payment is recorded and allocated, balances and overdue status are always derived from data.
- **Understand where your money goes** — expenses and refunds, explainable category suggestions, monthly budgets.

It is **not** a double-entry accounting system, tax-filing tool, payment processor or bank-connection service, and makes no compliance claims.

---

## Core Features

**Legend:** ✅ implemented · 📋 planned (documented, not built yet)

### Invoicing
- ✅ Business profile used on new invoices; issued invoices keep an immutable snapshot (with SHA-256 hash)
- ✅ Reusable customers (individuals and companies), archive or delete-if-unused
- ✅ Invoice editor with **live preview** that runs the same calculation code as the server (`calc_v1`)
- ✅ Line items, invoice-level percentage or fixed discount (allocated proportionally), multiple tax rates per line
- ✅ Decimal-exact money (`NUMERIC` + decimal.js), per-currency minor units, half-up or half-even rounding
- ✅ Configurable, **concurrency-safe, gap-free numbering** assigned at issue (year from the invoice date)
- ✅ Issue, void (blocked while payments are applied), edit due date; issued invoices are immutable — also enforced by database triggers
- ✅ Server-side PDF download (no external service)
- ✅ Statuses derived from data: Draft, Pending, Partially paid, Overdue, Paid, Void
- ✅ Receivables per currency on the dashboard: invoiced, collected, outstanding, overdue, unapplied credit
- 📋 Logo upload · invoice email · duplicate invoice · credit notes

### Payments
- ✅ Record payments and split them across invoices; unapplied amount kept as customer credit
- ✅ Over-allocation impossible (row locks + database constraint trigger); concurrency-tested
- ✅ Duplicate protection (idempotency key per form) and duplicate-payment warning
- ✅ Reverse an allocation, void a payment (allocations reversed; nothing is deleted)

### Expenses and budgets
- ✅ Manual expenses and refunds, financial accounts, categories, soft delete with restore
- ✅ Explainable category suggestions: your rules (no regex) first, then your history
- ✅ Monthly overall and per-category budgets (spent = expenses − refunds; other currencies reported, not mixed)
- ✅ Dashboard with monthly spending chart (with table alternative)
- 📋 CSV/Excel bank-statement import · recurring-payment detection · Excel export · receipt attachments

### Teams and security
- ✅ Email/password accounts (Better Auth), personal workspace per user, business workspaces
- ✅ Roles: Owner, Admin, Member, Viewer — one central permission catalog, enforced server-side
- ✅ Invitations (48 h, single use; copyable link when email is not configured)
- ✅ Registration policy: `invite_only` (default, first user bootstraps), `open`, `closed`
- ✅ Workspace isolation: membership checked on every request, composite foreign keys in the database, isolation test suite
- ✅ Append-only audit log (database-enforced), security headers with CSP nonce, DB-backed auth rate limits
- ✅ Health endpoints and a background worker (pg-boss) with heartbeat and daily maintenance
- 📋 Two-factor authentication · OAuth sign-in · full data export · workspace deletion

### Later releases (planned)
- 📋 REST API v1 + OpenAPI, workspace API keys, optional **Agency OS** integration with signed webhooks
- 📋 Optional AI category suggestions with **your own** provider credentials (off by default)

---

## Why This Project?

- **Open source** (Apache-2.0) — read, audit, modify, contribute.
- **Self-hosted** — no account with us, no subscription, no telemetry.
- **Correct by design** — the financial rules ([Architecture §13](./Architecture.md#13-domain-rules-and-invariants)) are enforced in code *and* in the database.
- **Independent** — needs only PostgreSQL and a disk; never requires Agency OS or Viral Trend Analyzer.

---

## Screenshots

> 🖼️ Screenshots will be added with the first alpha release.

---

## Technology Stack

Next.js 16 (App Router) · React 19.3 · TypeScript (strict) · Node.js 24 LTS · PostgreSQL 18 · Prisma ORM 7 (with `@prisma/adapter-pg`) · Better Auth (organization plugin) · Tailwind CSS 4 · Zod 4 · React Hook Form · Recharts · pg-boss 12 · @react-pdf/renderer · Vitest · Docker. Details: [Architecture §5](./Architecture.md#5-technology-stack).

---

## Installation

There are two ways to run Finance OS:

| | **Option 1 — Docker** (recommended) | **Option 2 — Native** |
|---|---|---|
| You install | Docker only | Node.js 24 + PostgreSQL 18 |
| Database | Included (PostgreSQL 18 container) | You provide it |
| Best for | Most people, home servers, VPS | Developers, existing PostgreSQL servers |

---

## Option 1 — Run with Docker (recommended)

Docker runs Finance OS and its database in isolated containers, so you don't need to install Node.js or PostgreSQL yourself. Everything stays on your machine.

> ✅ This setup is tested automatically on every change: CI builds the image, starts the full stack on Linux, runs an end-to-end smoke test and checks that data survives a restart. Docker Desktop on Windows and macOS uses the same images.

### What gets started

| Container | What it does |
|---|---|
| `db` | PostgreSQL 18 database (data kept in the `pgdata` volume) |
| `migrate` | Runs once at every start: creates/updates the database tables, then exits |
| `app` | The Finance OS website on port 3000 |
| `worker` | Background jobs (daily maintenance, health heartbeat) |

Uploaded files are kept in the `appdata` volume. Volumes survive restarts and updates.

### Step 0 — Install Docker

- **Windows / macOS:** install [Docker Desktop](https://docs.docker.com/desktop/) and start it (on Windows, use the WSL 2 backend).
- **Linux:** install [Docker Engine](https://docs.docker.com/engine/install/) and the Compose plugin.

Check that it works:

```bash
docker --version
docker compose version     # must print v2.x
```

Plan for about 3 GB of free disk space and 2 GB of free memory.

### Step 1 — Download Finance OS

```bash
git clone https://github.com/Hasaan-Ahmad/Finance-os.git
cd Finance-os
```

No Git? Download the ZIP from the GitHub page (**Code → Download ZIP**), extract it and open a terminal in that folder.

### Step 2 — Create your configuration file

Copy the example file:

```bash
# macOS / Linux / Git Bash
cp .env.example .env
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

Generate three random secrets. This command works on every operating system (it only needs Docker):

```bash
docker run --rm node:24-alpine node -e "const c=require('crypto');console.log('BETTER_AUTH_SECRET='+c.randomBytes(32).toString('base64'));console.log('APP_ENCRYPTION_KEY='+c.randomBytes(32).toString('base64'));console.log('POSTGRES_PASSWORD='+c.randomBytes(24).toString('hex'))"
```

It prints three lines. Open `.env` in a text editor and replace the empty lines with them (copy the whole line, including the `=` sign and any trailing `=`):

> ⚠️ **Don't type your own passwords here.** These must be long random values. A short or hand-typed value stops Finance OS from starting, and `docker compose up` tells you which line is wrong.

```ini
APP_URL=http://localhost:3000
BETTER_AUTH_SECRET=<first generated value>
APP_ENCRYPTION_KEY=<second generated value>
POSTGRES_PASSWORD=<third generated value>
```

> 🔐 Keep `.env` private and back it up somewhere safe. Never commit it or share it.
>
> `APP_URL` must be **exactly** the address you will type in the browser. Keep `http://localhost:3000` if you only use Finance OS on this computer.

### Step 3 — Start Finance OS

```bash
docker compose up -d --build
```

The first start downloads and builds everything and takes a few minutes. Later starts take seconds.

Check that everything is running:

```bash
docker compose ps
```

You should see `db` **healthy**, `migrate` **exited (0)**, `app` **healthy** (it shows `health: starting` for up to a minute) and `worker` **running**. You can also open <http://localhost:3000/api/health/ready> — it should say `"status":"ok"`.

### Step 4 — Create your account

1. Open **<http://localhost:3000>** and choose **Create account**.
2. The **first** account becomes the owner of this installation. After that, new people can only join through an invitation (see `REGISTRATION_MODE`).
3. Go to **Settings → Business profile** and enter at least your **legal name** — it is required before you can issue invoices.

That's it — you're running Finance OS. 🎉

### Everyday commands

Run these from the `Finance-os` folder:

| Task | Command |
|---|---|
| See status | `docker compose ps` |
| Follow the logs | `docker compose logs -f app worker` |
| Stop (keeps everything) | `docker compose stop` |
| Start again | `docker compose start` |
| Remove containers (keeps your data) | `docker compose down` |
| Start after `down` | `docker compose up -d` |
| ⚠️ Delete **everything, including all data** | `docker compose down -v` |

Containers restart automatically after a reboot as long as Docker itself starts (enable "Start Docker Desktop when you sign in" on Windows/macOS).

### Updating to a new version

1. **Back up first** (see below).
2. Get the new code and rebuild:

   ```bash
   git pull
   docker compose up -d --build
   ```

The `migrate` container upgrades the database automatically before the new version starts. Read the release notes for any manual steps.

### Backups and restore

Back up **three things**: the database, your uploaded files, and your `.env` file.

**Back up** (works on Windows, macOS and Linux):

```bash
# 1. Database → finance-os-db.dump
docker compose exec -T db pg_dump -U finance_os -Fc -f /tmp/finance-os-db.dump finance_os
docker compose cp db:/tmp/finance-os-db.dump ./finance-os-db.dump

# 2. Uploaded files → finance-os-files/
docker compose cp app:/data/files ./finance-os-files

# 3. Copy your .env file somewhere safe as well
```

Store backups somewhere other than this computer and preferably encrypted — they contain your financial data.

**Restore** into a fresh installation (same `.env`):

```bash
docker compose up -d db                                     # start only the database
docker compose cp ./finance-os-db.dump db:/tmp/restore.dump
docker compose exec -T db pg_restore -U finance_os -d finance_os --clean --if-exists /tmp/restore.dump
docker compose up -d                                        # start everything else
docker compose cp ./finance-os-files/. app:/data/files     # put files back
```

Test a restore occasionally — a backup you have never restored is not yet a backup.

### Using it from other devices or the internet

**On your home or office network:** in `.env` set

```ini
APP_BIND=0.0.0.0
APP_URL=http://192.168.1.50:3000      # this computer's network address
```

then run `docker compose up -d`. Open exactly that `APP_URL` from other devices.

**On the internet (VPS / domain):** never expose plain `http` publicly. Keep `APP_BIND=127.0.0.1` and put a reverse proxy with HTTPS in front, for example [Caddy](https://caddyserver.com/) with this `Caddyfile`:

```
finance.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

and set `APP_URL=https://finance.example.com` in `.env`, then `docker compose up -d`.

### Troubleshooting

| Problem | Fix |
|---|---|
| `Set POSTGRES_PASSWORD in .env` | `.env` is missing or `POSTGRES_PASSWORD` is empty (Step 2). |
| Port 3000 is already in use | Set `APP_PORT=3001` and `APP_URL=http://localhost:3001` in `.env`, then `docker compose up -d`. |
| Sign-in or sign-up silently fails | `APP_URL` must match the browser address exactly (including `http`/`https` and port). |
| `service "migrate" didn't complete successfully: exit 1` | Run `docker compose logs migrate`. If it says **your .env file has a problem**, it names the variable and prints a command to generate a valid value — paste it into `.env`, then `docker compose up -d`. Otherwise the database password probably changed — see next row. |
| Changed `POSTGRES_PASSWORD` after the first start | The database keeps the password it was created with. Put the old one back, or (⚠️ deletes data) `docker compose down -v` and start fresh. |
| Readiness shows `"worker":"degraded"` | `docker compose logs worker`; then `docker compose restart worker`. |
| Browser shows "This page couldn't load … A server error occurred" | Run `docker compose logs app`. `Invalid configuration` means a value in `.env` is wrong. The log names the variable (never its value). Fix it as above, then `docker compose up -d`. |
| Using an old PostgreSQL ≤ 17 volume | PostgreSQL 18 stores data differently; migrate with a dump and restore. |

---

## Option 2 — Native installation

Requirements: **Node.js 24 LTS**, npm, and a **PostgreSQL 18** database (UTF-8) with a dedicated user.

```bash
git clone https://github.com/Hasaan-Ahmad/Finance-os.git
cd Finance-os
npm install                 # also runs `prisma generate`
cp .env.example .env        # set APP_URL, DATABASE_URL, BETTER_AUTH_SECRET, APP_ENCRYPTION_KEY
npx prisma migrate deploy   # create tables, constraints and triggers
npm run db:seed             # reference data (ISO 4217 currencies)
npm run build
npm start                   # web app on http://localhost:3000
npm run worker              # in a second terminal: background jobs
```

Open `http://localhost:3000/sign-up` — the first account becomes the owner. Use a process manager (systemd, pm2, …) to keep `npm start` and `npm run worker` running, and a reverse proxy for HTTPS.

> npm 11 may ask you to approve install scripts for `prisma`, `@prisma/engines` and `esbuild`; they are listed under `allowScripts` in `package.json`.

---

## Configuration

All settings live in `.env` (see [`.env.example`](./.env.example)).

| Variable | Required | Purpose |
|---|---|---|
| `APP_URL` | Yes | Exact public address of the app (scheme, host, port) |
| `BETTER_AUTH_SECRET` | Yes | ≥ 32 random characters |
| `APP_ENCRYPTION_KEY` | Yes | 32 random bytes, base64 |
| `POSTGRES_PASSWORD` | Docker | Password of the bundled database (letters and digits) |
| `APP_PORT` / `APP_BIND` | Docker | Host port (default `3000`) and interface (`127.0.0.1` local only, `0.0.0.0` network) |
| `DATABASE_URL` | Native | PostgreSQL connection string (Docker sets this itself) |
| `REGISTRATION_MODE` | No | `invite_only` (default), `open`, `closed` |
| `TRUSTED_ORIGINS` | No | Extra allowed origins, comma-separated |
| `STORAGE_LOCAL_PATH` | No | File directory (Docker uses `/data/files` on a volume) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | No | Outgoing email |
| `LOG_LEVEL` | No | `info` (default), `debug`, `warn`, `error` |

The app refuses to start with missing or weak secrets and names the variable (never the value). **Without SMTP**, email verification and emailed password resets are off and invitations are shared as links.

---

## Database

- Schema changes are Prisma migrations in `prisma/migrations/`; financial invariants (immutability, allocation sums, append-only audit) live in hand-written SQL in the `*_constraints` migration.
- Docker applies migrations automatically (`migrate` container). Natively, run `npx prisma migrate deploy` before starting a new version.
- Back up the database **and** the file directory, and keep `BETTER_AUTH_SECRET` / `APP_ENCRYPTION_KEY` safely and separately.

---

## Development

```bash
npm run db:local          # local PostgreSQL 18 via embedded binaries (dev only), port 5433
npm run dev               # Next.js dev server
npm run worker            # background worker
npm run typecheck
npm test                  # unit + integration tests
node scripts/smoke-test.mjs http://localhost:3000   # end-to-end check of a FRESH instance (creates a user)
```

Integration tests start a throwaway PostgreSQL 18 automatically (or use `TEST_DATABASE_URL` if set). With `db:local`, use `DATABASE_URL=postgresql://postgres:postgres@localhost:5433/finance_os`.

CI runs typecheck, unit tests, integration tests (PostgreSQL 18), the production build, and the full Docker stack with the smoke test on every push and pull request.

---

## Data and Privacy

Your data lives only in your PostgreSQL database and file directory (with Docker: the `pgdata` and `appdata` volumes). Finance OS sends **no telemetry**. Outbound connections happen only for SMTP if you configure it. Logs contain IDs and counts, never amounts, descriptions or secrets.

---

## Security

Please report vulnerabilities **privately** via [GitHub private vulnerability reporting](https://github.com/Hasaan-Ahmad/Finance-os/security/advisories/new) — not public issues. Threat model: [Architecture §22](./Architecture.md#22-security-architecture-and-threat-model).

Hosting checklist: use HTTPS for anything beyond your own computer, keep `.env` private, keep the database port closed (the Docker setup never publishes it), update regularly, and encrypt backups.

---

## Contributing

Issues and pull requests are welcome at [github.com/Hasaan-Ahmad/Finance-os](https://github.com/Hasaan-Ahmad/Finance-os). Reference requirement IDs (e.g. `INVOICE-005`) in pull requests, keep money as decimal strings / `Decimal` (never JavaScript numbers), authorize every action on the server, and add tests — tenant-scoped features must be covered by isolation tests. Changes to the invariants in [Architecture §13](./Architecture.md#13-domain-rules-and-invariants) need an ADR. Never attach real financial data to issues.

---

## Roadmap

| Release | Theme | State |
|---|---|---|
| 0.1 Foundation | Accounts, workspaces, roles, invitations, audit, health, Docker | ✅ mostly done |
| 0.2 Invoicing core | Profile, customers, taxes, numbering, drafts, preview, issue, PDF, void | ✅ done (logo pending) |
| 0.3 Payments | Payments, allocations, credits, void | ✅ done |
| 0.4 Expenses & import | Expenses ✅ · categories & rules ✅ · **bank-statement import** 📋 | in progress |
| 0.5 Budgets & insights | Budgets ✅ · dashboard ✅ · recurring detection 📋 · Excel export 📋 | in progress |
| 0.6+ | REST API, Agency OS integration, 2FA, data export, optional AI | planned |

---

## License

Licensed under the [Apache License 2.0](./LICENSE).

## Ecosystem

Part of an independent open-source ecosystem with **Agency OS** (CRM and marketing analytics) and **Viral Trend Analyzer** (content research). Each product runs on its own; connecting them is optional.
