# Finance OS

**Self-hostable, open-source invoicing and expense management for freelancers, small businesses and individuals. Your financial data stays on your own server.**

[![CI](https://github.com/Hasaan-Ahmad/Finance-os/actions/workflows/ci.yml/badge.svg)](https://github.com/Hasaan-Ahmad/Finance-os/actions/workflows/ci.yml)
License: [Apache-2.0](./LICENSE)

---

## Project Status

> 🧪 **Status: In development — pre-alpha.**
>
> The invoicing, payments, expenses and budgets core works and is covered by automated tests (unit tests plus integration tests against a real PostgreSQL 18). Several features from the [PRD](./PRD.md) are **not built yet** (see [Core Features](#core-features)). Do not use it for real financial records until the first alpha release.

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
- ✅ Reusable customers (individuals and companies), archive or delete-if-unused, duplicate warnings in the service layer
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

Next.js 16 (App Router) · React 19.3 · TypeScript (strict) · Node.js 24 LTS · PostgreSQL 18 · Prisma ORM 7 (with `@prisma/adapter-pg`) · Better Auth (organization plugin) · Tailwind CSS 4 · Zod 4 · React Hook Form · Recharts · pg-boss 12 · @react-pdf/renderer · Vitest. Details: [Architecture §5](./Architecture.md#5-technology-stack).

---

## System Requirements

| Requirement | Detail |
|---|---|
| Node.js | 24 LTS and npm |
| Database | PostgreSQL 18 (dedicated database, UTF-8) |
| Storage | A persistent directory for files |
| Optional | SMTP server (verification, password reset, invitation emails) |

No Redis or other services are required.

---

## Installation

### Native installation (verified on a development machine)

```bash
git clone https://github.com/Hasaan-Ahmad/Finance-os.git
cd Finance-os
npm install                 # also runs `prisma generate`
cp .env.example .env        # then edit .env (see Configuration)
npx prisma migrate deploy   # create tables, constraints and triggers
npm run db:seed             # reference data (ISO 4217 currencies)
npm run build
npm start                   # web app on http://localhost:3000
npm run worker              # in a second terminal: background jobs
```

Open `http://localhost:3000/sign-up` — the **first** account bootstraps the instance. Then fill in **Settings → Business profile** (legal name) before issuing invoices.

> npm 11 may ask you to approve install scripts for `prisma`, `@prisma/engines` and `esbuild`; they are listed under `allowScripts` in `package.json`.

### Docker Compose (unverified)

A `Dockerfile` and `docker-compose.yml` (services `db`, `migrate`, `app`, `worker`) are included but **have not been tested yet**. Set `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `APP_ENCRYPTION_KEY` and `APP_URL` in `.env`, then `docker compose up -d`. Feedback and fixes are welcome.

> PostgreSQL 18 images store data under `/var/lib/postgresql`; volumes from PostgreSQL ≤ 17 need a dump and restore.

---

## Configuration

| Variable | Required | Purpose |
|---|---|---|
| `APP_URL` | Yes | Public base URL (links, cookies) |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `BETTER_AUTH_SECRET` | Yes | ≥ 32 random characters |
| `APP_ENCRYPTION_KEY` | Yes | 32 random bytes, base64 (reserved for encrypting stored secrets) |
| `REGISTRATION_MODE` | No | `invite_only` (default), `open`, `closed` |
| `TRUSTED_ORIGINS` | No | Extra allowed origins, comma-separated |
| `STORAGE_LOCAL_PATH` | No | Persistent file directory (default `./.data/files`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | No | Outgoing email |
| `LOG_LEVEL` | No | `info` (default), `debug`, `warn`, `error` |
| `POSTGRES_PASSWORD` | Docker only | Password of the bundled database |

Generate secrets with `openssl rand -base64 32`. The app refuses to start with missing or weak secrets and names the variable (never the value). **Without SMTP**, email verification and emailed password resets are off and invitations are shared as links.

---

## Database

- Schema changes are Prisma migrations in `prisma/migrations/`; financial invariants (immutability, allocation sums, append-only audit) live in hand-written SQL in the `*_constraints` migration.
- Apply with `npx prisma migrate deploy` before starting a new version.
- **Back up** with `pg_dump -Fc` (database) plus your `STORAGE_LOCAL_PATH` directory, and keep `BETTER_AUTH_SECRET` / `APP_ENCRYPTION_KEY` safely and separately. Encrypt backups.

---

## Development

```bash
npm run db:local          # local PostgreSQL 18 via embedded binaries (dev only), port 5433
npm run dev               # Next.js dev server
npm run worker            # background worker
npm run typecheck
npm test                  # unit + integration tests
```

Integration tests start a throwaway PostgreSQL 18 automatically (or use `TEST_DATABASE_URL` if set). The local `.env` for `db:local` uses `DATABASE_URL=postgresql://postgres:postgres@localhost:5433/finance_os`.

Test coverage includes: invoice calculation (PRD worked examples + randomized invariant checks), concurrent gap-free numbering, database-level immutability, over-allocation under concurrency, idempotent payments, workspace isolation (application and database level), budgets and audit immutability.

---

## Data and Privacy

Your data lives only in your PostgreSQL database and file directory. Finance OS sends **no telemetry**. Outbound connections happen only for SMTP if you configure it. Logs contain IDs and counts, never amounts, descriptions or secrets.

---

## Security

Please report vulnerabilities **privately** via [GitHub private vulnerability reporting](https://github.com/Hasaan-Ahmad/Finance-os/security/advisories/new) — not public issues. Threat model: [Architecture §22](./Architecture.md#22-security-architecture-and-threat-model).

---

## Contributing

Issues and pull requests are welcome at [github.com/Hasaan-Ahmad/Finance-os](https://github.com/Hasaan-Ahmad/Finance-os). Reference requirement IDs (e.g. `INVOICE-005`) in pull requests, keep money as decimal strings / `Decimal` (never JavaScript numbers), authorize every action on the server, and add tests — tenant-scoped features must be covered by isolation tests. Changes to the invariants in [Architecture §13](./Architecture.md#13-domain-rules-and-invariants) need an ADR. Never attach real financial data to issues.

---

## Roadmap

| Release | Theme | State |
|---|---|---|
| 0.1 Foundation | Accounts, workspaces, roles, invitations, audit, health | ✅ mostly done |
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
