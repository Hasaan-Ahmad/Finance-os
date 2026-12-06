# Finance OS — Architecture Specification

> **This document describes the target architecture.** Implementation has started (pre-alpha). §0 lists what exists today and where the code deliberately deviates from this design; everything not listed there is still design.

## 0. Implementation Status (2026-12-07)

| Area | Status |
|---|---|
| Stack | Implemented with the pinned versions: Next.js 16.5, React 19.3.1, Prisma 7.10.1 (`prisma-client` generator, `@prisma/adapter-pg`, `prisma.config.ts`), Better Auth 1.7, pg-boss 12, Zod 4, Tailwind 4, Vitest 5. |
| Database | Schema in `prisma/schema.prisma`; composite tenant FKs for required relations; CHECK constraints and triggers for INV-05, INV-06, INV-09, INV-13/14, INV-28 and the append-only audit log in `prisma/migrations/*_constraints`. |
| Implemented modules | workspace (bootstrap, context), auth (registration policy, personal workspace hook, viewer role, invitations), authz (single permission catalog), customers, settings (profile, taxes, numbering), invoicing (calc_v1, drafts, issue with locked counter and snapshot hash, void, due date, PDF), payments (allocations with row locks, idempotency, duplicate warning, reversal, void), expenses (categories, rules, history suggestions, accounts, soft delete), budgets, insights (dashboard, monthly spending), audit, health endpoints, worker (pg-boss maintenance + heartbeat). |
| Not yet implemented | Bank-statement import (§17), recurring detection (§13.7), Excel export, file uploads (logo/receipts, §19), REST API and webhooks (§14–16), AI (§20), 2FA/OAuth, workspace/account deletion, full data export, Prisma guard extension (§12.3 layer 3), ESLint boundary rules. |
| Deviations | (1) Optional relations (`expense.financialAccountId`, `budget.categoryId`, `businessProfile.logoFileId`, `invoice.seriesId`) use single-column FKs because Prisma requires all fields of an optional composite relation to be optional; workspace ownership is verified in the service layer. (2) Draft invoices require a customer (composite FK cannot be null-partial in Prisma) — PRD INVOICE-001 updated. (3) Application services access Prisma directly via workspace-scoped queries instead of a separate repository layer. (4) Line reordering uses accessible up/down buttons; dnd-kit is not used yet. (5) PDFs use built-in Helvetica (Latin-1) and ISO currency codes instead of symbols. (6) Workspace deletion will need an ordered deletion job because financial FKs use `ON DELETE RESTRICT`. |
| Verification | 45 unit + 24 integration tests (real PostgreSQL 18) pass; production build passes; HTTP smoke test of all routes passed. Docker Compose stack (build, start, smoke test, restart, backup and restore) is verified in CI on every push. |

---

## 1. Document Control

| Field | Value |
|---|---|
| Product | Finance OS |
| Repository | `finance-os` |
| Document version | 0.1.0 (initial architecture baseline) |
| Status | **Draft for owner review.** Planning phase, pre-implementation |
| Last updated | 2026-12-06 |
| Architecture owner | Repository owner (to be named, placeholder: `<ARCHITECTURE_OWNER>`) |
| Companion documents | [`PRD.md`](./PRD.md) (what the product must do), [`README.md`](./README.md) (public introduction) |
| Scope | Technical architecture of the self-hostable Finance OS application: runtime, modules, data model, security, integration contracts, operations, and testing. Covers Finance OS only. Agency OS and Viral Trend Analyzer appear only as optional integration peers. |

### 1.1 Decision status legend

Every significant decision in this document carries one of these labels:

| Label | Meaning |
|---|---|
| **Approved** | Follows directly from the mandated project baseline (stack, ecosystem rules) or from a non-negotiable correctness or security requirement. Change only through a new ADR. |
| **Provisional** | A reasoned default chosen by the architect. Implementation should proceed with it, but it is open to revision once real implementation evidence exists. |
| **Deferred** | Intentionally not decided or not built in the MVP. Has a documented trigger for revisiting. |
| **Verify** | Depends on an external library behaviour or version that must be confirmed against official documentation when implementation starts. |

### 1.2 How to use this document (for humans and AI coding agents)

1. Treat §13 (Domain Rules and Invariants) and §12 (Data Ownership and Isolation) as **non-negotiable**. Code that breaks them is a defect, whatever the convenience.
2. Before changing a database structure, read §11 and §30. Every schema change needs a migration plan.
3. Requirement identifiers such as `INVOICE-004` come from `PRD.md`. Invariant identifiers such as `INV-07` come from §13 of this document. Code comments, tests, and pull requests should cite them.
4. When this document and the code disagree, the disagreement is a bug in one of them. Resolve it explicitly and update the document in the same pull request.

---

## 2. Executive Summary

**Finance OS** is a self-hostable, open-source financial management application for freelancers, consultants, individuals, agencies, and small businesses. It combines two closely related capabilities:

1. **Invoice management.** A reusable business profile and customers, invoice drafting with a live preview, transactional invoice numbering, branded PDF output, partial payments with explicit allocation, and receivables tracking.
2. **Expense management.** Manual expenses with attachments, CSV and Excel bank-statement import through a reviewable pipeline, explainable categorization, monthly budgets, spending analytics, recurring-payment detection, and Excel export.

Finance OS is **not** a double-entry accounting system, an ERP, a tax-filing tool, or a payment processor. It does not claim jurisdiction-specific tax compliance.

### 2.1 Architecture in one paragraph

Finance OS is a **modular monolith** written in strict TypeScript on **Next.js 16 (App Router)** and **React 19.3**, running on **Node.js 24 LTS**. **PostgreSQL 18** is its only mandatory infrastructure dependency. Data access goes through **Prisma ORM 7** with the official PostgreSQL driver adapter. **Better Auth** and its organization plugin provide authentication and workspace membership. A **separate worker process**, built from the same codebase, runs background work through **pg-boss**, which stores its queue in PostgreSQL. Files go to a persistent local volume behind a storage adapter, so S3-compatible storage can be added later without changing callers. Financial values never use JavaScript floating-point numbers. They are stored as PostgreSQL `NUMERIC` and handled through a decimal `Money` value object. Optional interoperability with Agency OS uses versioned REST APIs (`/api/v1`) and HMAC-SHA256-signed webhooks fed by a transactional outbox. No database is ever shared. AI is optional, off by default, uses credentials the workspace supplies, and is never the source of truth for any calculation.

### 2.2 Deployment shape (MVP)

```
[ Reverse proxy / TLS (operator-provided) ]
            │
      ┌─────┴─────┐
      │  web app  │  (Next.js server, 1 instance in the reference topology)
      └─────┬─────┘
            │            ┌──────────┐
            ├────────────│  worker  │  (same image, different entrypoint)
            │            └────┬─────┘
      ┌─────┴─────────────────┴─────┐      ┌─────────────────────────────┐
      │   PostgreSQL 18             │      │ Persistent file volume       │
      │   (app schema + pgboss)     │      │ (attachments, logos, imports)│
      └─────────────────────────────┘      └─────────────────────────────┘
```

---

## 3. Goals and Non-Goals

### 3.1 Goals

| ID | Goal |
|---|---|
| G-1 | Run fully on infrastructure the user controls: the application, PostgreSQL, and a file volume. No mandatory third-party service and no dependency on the original developer. |
| G-2 | Correct money handling: decimal-exact arithmetic, defined rounding, currency awareness, immutable issued invoices, and auditable payment allocation. |
| G-3 | Strict workspace isolation, enforced on the server, structurally reinforced in the database, and covered by automated tests. |
| G-4 | Support individuals and teams through a single model: personal and business workspaces, roles, and invitations. |
| G-5 | Safe ingestion of untrusted bank statements, with full provenance and no silent data loss. |
| G-6 | Optional, explicit, revocable interoperability with Agency OS through documented API and webhook contracts. |
| G-7 | Optional AI assistance that the workspace controls, never authoritative and never required. |
| G-8 | An operable product: documented installation (Docker Compose and native), backups, upgrades, migrations, health checks, and structured logs. |
| G-9 | A codebase that stays maintainable for years: clear module boundaries, testable pure domain logic, and documented invariants. |

### 3.2 Non-Goals (explicit)

| ID | Non-Goal | Rationale |
|---|---|---|
| NG-1 | Double-entry general ledger, chart of accounts, journal entries, trial balance | Different product category. A future export to accounting software is the integration path. |
| NG-2 | Tax filing, jurisdiction-specific tax engines, e-invoicing mandates (for example Peppol, ZATCA, FatturaPA) | Requires per-jurisdiction legal expertise. Tax rates are user-configured only. |
| NG-3 | Payment processing (card or bank collection) and payment gateways | Avoids PCI scope and mandatory providers. May become an optional integration later. |
| NG-4 | Direct bank connections (open-banking aggregators) | Requires third-party aggregators and credentials. File import is the supported path. |
| NG-5 | Automatic currency conversion or live FX rates | Values are never converted silently. Explicit user-entered rates are a P2 feature. |
| NG-6 | Payroll, inventory, purchase orders, time tracking, CRM | Out of product scope. CRM belongs to Agency OS. |
| NG-7 | Multi-region, multi-database, microservices, Kubernetes-first deployment | Premature for the target audience. Horizontal scaling paths are documented in §26. |
| NG-8 | Hosted SaaS operated by the project | Self-hosting first. Nothing in the design should assume a central operator. |
| NG-9 | Regulatory compliance claims (GDPR, SOC 2, HIPAA, PCI DSS, and so on) | No verified compliance program exists. The design supports privacy-respecting operation but makes no certification claims. |
| NG-10 | Automatically cancelling subscriptions or taking any action against external accounts | The product only *identifies* candidates. |

---

## 4. Architecture Principles

| # | Principle | What it means in practice |
|---|---|---|
| P-1 | **Self-hosting first** | PostgreSQL and a writable volume are the only mandatory dependencies. SMTP, OAuth, AI, and integrations are optional and degrade gracefully when absent. |
| P-2 | **Modular monolith** | One deployable codebase with two process entrypoints (web and worker). Modules have explicit public interfaces and owned tables. No module touches another module's tables directly. |
| P-3 | **Privacy by default** | No telemetry. No outbound traffic unless an operator or workspace configures it (SMTP, OAuth, AI, webhooks). Logs never contain financial line data or secrets. |
| P-4 | **Secure by design** | Authorization is centralized and enforced on the server. Every input is untrusted. Secrets are encrypted at rest. Outbound requests pass through an SSRF guard. |
| P-5 | **Workspace isolation** | Every tenant-owned row carries `workspace_id`. Repositories require a verified workspace context. Composite foreign keys stop cross-workspace references at the database level. |
| P-6 | **Data ownership** | Users can export their data. Deletion is explicit and documented. Import provenance is retained. |
| P-7 | **API-first interoperability** | Integrations use versioned REST plus signed webhooks with published contracts. Databases are never shared. |
| P-8 | **Correctness over convenience for money** | Decimal arithmetic, immutable issued documents, transactional numbering, and allocation invariants enforced in code and reinforced in the database. |
| P-9 | **Testability** | Financial calculations, status derivation, numbering formatting, import parsing, and categorization rules are pure functions with exhaustive unit tests. |
| P-10 | **Maintainability** | Prefer boring, well-supported libraries. Every significant choice is recorded in an ADR (§31). |
| P-11 | **Progressive scalability** | Single-instance by default. Indexes, pagination, background jobs, and stateless web processes make scaling out possible without a rewrite. |
| P-12 | **No unnecessary infrastructure** | No Redis, message broker, search engine, or object store is required. Each would need a documented requirement before being added. |

---

## 5. Technology Stack

### 5.1 Version verification summary

Versions were checked against official or primary sources on **2026-12-06**. Pin exact versions in `package.json` when implementation starts, and re-verify at that point.

| Technology | Target | Verification status |
|---|---|---|
| Node.js | 24 LTS | Approved baseline. Node 24 is in its LTS line. **Verify** the exact patch at implementation time. |
| Next.js | 16.x (App Router) | Verified: Next.js 16 requires Node.js ≥ 20.9, renames `middleware.ts` to `proxy.ts` (the Node.js runtime is the default for Proxy), and deprecates `middleware.ts`. |
| React / React DOM | 19.3 | Verified: React 19.3 was released 2026-09-09 (View Transitions and Fragment Refs are stable). **Verify** that the pinned Next.js 16.x minor declares compatibility with React 19.3. |
| TypeScript | 5.x, `strict: true` | **Verify** the minimum TypeScript version that Prisma 7 and Next.js 16 require. |
| PostgreSQL | 18 | Approved baseline. PostgreSQL 18 provides native `uuidv7()`. The official Docker image for 18+ declares its volume at `/var/lib/postgresql` with `PGDATA=/var/lib/postgresql/18/docker` (see §28). |
| Prisma ORM | 7.x stable (not 8 pre-releases) | Verified: Prisma 7 requires `prisma.config.ts` at the project root (the datasource URL is configured there, not in `schema.prisma`), requires a driver adapter for direct connections (`@prisma/adapter-pg` with `pg`), and does not load `.env` automatically. **Verify** ESM details and the generator name (`prisma-client` with an explicit `output`) against the v7 upgrade guide. |
| Better Auth | 1.x latest stable | **Verify**: the current docs show v1.6 docs, with v1.8 in beta. Pin the latest stable minor and confirm the organization-plugin option names (`invitationExpiresIn`, `createAccessControl`, `ac.newRole`, `beforeCreateInvitation`). |
| pg-boss | 12.x | Verified: the README requires Node ≥ 22.12 and PostgreSQL ≥ 13. Supports per-queue dead-letter queues, retries with exponential backoff, and scheduling. |
| Tailwind CSS | 4.x | Approved baseline. |
| shadcn/ui + Radix UI | current | Components are copied into the repository, so they are not a runtime dependency. Radix primitives are pinned. |
| Lucide React | current | Approved baseline. |
| Zod | 4.x | Approved baseline. Zod 4 provides native JSON Schema output, which we use for OpenAPI 3.1 (§14). |
| React Hook Form | 7.x | **Verify** React 19.3 compatibility. |
| TanStack Table | 8.x | Headless. **Verify** React 19.3 compatibility. |
| Recharts | 3.x | **Verify** React 19.3 compatibility. |
| dnd-kit | current | Used only for invoice line-item reordering and category ordering. |
| Vitest / React Testing Library / Playwright | current | Approved baseline. |
| decimal.js | 10.x | Provisional: the money arithmetic engine (§13.1). |
| @react-pdf/renderer | current | Provisional: server-side PDF generation (ADR-014). **Verify** React 19.3 support. |
| ExcelJS | 4.x | Provisional: XLSX read and write (ADR-016). **Verify** maintenance status. |
| csv-parse | current | Provisional: streaming CSV parsing. |
| pino | current | Provisional: structured logging. |
| nodemailer | current | Provisional: SMTP transport. |

### 5.2 Technology rationale

| Technology | Purpose | Why appropriate | Compatibility concerns | Alternatives considered | Why not chosen |
|---|---|---|---|---|---|
| **TypeScript (strict)** | Language | One language across UI, server, and worker. Type safety on money and domain types. | `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` recommended. `any` is forbidden by lint except at audited boundaries. | JavaScript, Go or Kotlin backend | Splitting languages adds operational and contributor cost. |
| **Next.js 16 App Router** | Web framework, SSR, routing, server actions, route handlers | Server-first rendering keeps financial data and logic on the server. One deployable unit. | `proxy.ts` replaces `middleware.ts`. Cache Components and `"use cache"` must **not** cache tenant data across users (§26). Output `standalone` for Docker. | Remix / React Router 7, SvelteKit, separate SPA + API | Mandated baseline. A separate SPA would duplicate the auth and API layers. |
| **React 19.3** | UI | Server Components and Actions. Mandated. | Third-party component compatibility (charts, forms, PDF). | — | Mandated. |
| **Node.js 24 LTS** | Runtime | LTS support window. Satisfies pg-boss 12 (≥ 22.12) and Next 16 (≥ 20.9). | Native addons (for example `sharp`) need matching prebuilt binaries in Docker. | Bun, Deno | Ecosystem maturity for Prisma, Next.js, and pg-boss. |
| **npm** | Package manager | Ubiquitous, no extra tooling for contributors. | Commit lockfile. Use `npm ci` in CI. | pnpm, yarn | Mandated. Fewer contributor surprises. |
| **PostgreSQL 18** | System of record, job queue storage | Transactions, `NUMERIC`, row locks, partial indexes, JSONB, native `uuidv7()`. One dependency covers data, jobs, rate limits, and sessions. | The Docker image volume path changed in 18 (§28). | MySQL, SQLite | `NUMERIC` and locking semantics, pg-boss requirement, mandated. SQLite cannot host concurrent web and worker safely at scale. |
| **Prisma ORM 7** | Schema, migrations, typed queries | Typed client, declarative schema, migration history, `Decimal` support. | Driver adapter mandatory (`@prisma/adapter-pg`). `prisma.config.ts`. No auto `.env` load. Generated client output path. Some constraints (CHECK, triggers, partial indexes) need hand-written SQL in migrations. | Drizzle ORM, Kysely, raw `pg` | Mandated. We accept raw SQL migrations for constraints that Prisma cannot express. |
| **Better Auth** | Authentication, sessions, organizations, invitations | Self-hosted, database-backed, Prisma adapter, organization plugin with roles and invitations, built-in rate limiting. | Organization-plugin role customization and option names must be verified (§21). Better Auth owns its tables and ID formats. | Auth.js, Lucia (deprecated), custom auth | Mandated. Avoids hand-rolled password and session security. |
| **Tailwind CSS 4 + shadcn/ui + Radix** | Styling and accessible primitives | Accessible primitives. Components are owned in the repo, so they can carry a product-specific design system. | Radix inline styles affect CSP `style-src` (§22). | MUI, Chakra, Mantine | Mandated. Owning the source avoids a dated "template dashboard" look. |
| **Zod 4** | Validation at every boundary | One schema drives runtime validation, TypeScript types, and OpenAPI JSON Schema. | Decimal inputs are validated as **strings**, never JS numbers (§13.1). | Valibot, Yup | Mandated. |
| **React Hook Form** | Complex forms (invoice editor, import mapping) | Performant uncontrolled forms with Zod resolver. | Server Actions integration patterns. | Conform, TanStack Form | Mandated. |
| **TanStack Table** | Lists (invoices, expenses, transactions) | Headless and works with server-side pagination. | Must be driven by server pagination, not client-side full loads. | AG Grid | Licensing and weight. |
| **Recharts** | Charts | Simple declarative charts for trends and breakdowns. | Charts receive **pre-aggregated strings converted to numbers for display only**. Never used for computation. | Chart.js, visx | Mandated. |
| **dnd-kit** | Drag-and-drop | Accessible (keyboard) drag-and-drop for line ordering. | — | react-beautiful-dnd (unmaintained) | Maintained and accessible. |
| **pg-boss 12** | Background jobs, schedules | PostgreSQL-backed, so no Redis. Retries, backoff, singleton keys, dead-letter queues, cron schedules. | Creates and migrates its own `pgboss` schema on start. Needs a DB role with DDL rights on that schema. | BullMQ (Redis), Graphile Worker | Mandated. Avoids Redis. |
| **Vitest / RTL / Playwright** | Testing | Fast unit tests, component tests, and real-browser E2E. | Integration tests need a real PostgreSQL 18 (§29). | Jest, Cypress | Mandated. |
| **decimal.js** | Arbitrary-precision decimal arithmetic | Same library family Prisma uses for `Decimal`. Configurable precision and rounding modes. | Never mix `Decimal` and `number`. Lint-banned arithmetic operators on money types. | big.js, dinero.js, integer minor units | Integer minor units were considered. `NUMERIC` + `Decimal` was chosen per the mandate and to support sub-minor unit prices (ADR-005). |

---

## 6. High-Level System Context

```mermaid
flowchart LR
    user["User<br/>(owner, admin, member, viewer)"]
    browser["Web browser"]
    subgraph host["Self-hosted deployment (operator controlled)"]
        proxy["Reverse proxy / TLS<br/>(operator provided)"]
        subgraph appproc["Finance OS web process (Next.js 16, Node.js 24)"]
            ui["App Router UI<br/>Server Components + Server Actions"]
            api["REST API /api/v1<br/>Route Handlers"]
            auth["Better Auth<br/>(in-process library)"]
            core["Domain modules<br/>(invoicing, payments, expenses, ...)"]
        end
        worker["Finance OS worker process<br/>(pg-boss handlers, same codebase)"]
        db[("PostgreSQL 18<br/>public schema + pgboss schema")]
        files[("Persistent file storage<br/>local volume via storage adapter")]
    end
    smtp["SMTP server<br/>(optional)"]
    oauth["OAuth providers<br/>(optional)"]
    ai["AI provider<br/>(optional, workspace configured)"]
    agency["Agency OS instance<br/>(optional, separately hosted)"]

    user --> browser
    browser -->|HTTPS| proxy
    proxy --> ui
    proxy --> api
    ui --> auth
    api --> auth
    ui --> core
    api --> core
    core --> db
    auth --> db
    core --> files
    worker --> db
    worker --> files
    auth -->|verification and reset mail| smtp
    worker -->|notification mail| smtp
    auth <-->|OAuth redirects| oauth
    worker -->|category suggestions, minimized data| ai
    agency -->|REST with workspace API key| proxy
    worker -->|HMAC signed webhooks| agency
```

Trust boundaries:

- **TB-1:** Internet to reverse proxy.
- **TB-2:** Web process to database and file volume.
- **TB-3:** Worker to external endpoints (SMTP, AI, webhook targets).
- **TB-4:** External integration callers to the REST API.
- **TB-5:** Uploaded files to the parsers.

---

## 7. Runtime Architecture

### 7.1 Processes

| Process | Entrypoint (planned) | Responsibilities | Scaling |
|---|---|---|---|
| **web** | Next.js standalone server | Serve UI (RSC), Server Actions, REST API, Better Auth endpoints (`/api/auth/*`), file downloads (authorized streaming), health endpoints. Enqueues jobs. **Never** runs long work inline: anything that can exceed about 2 s of CPU or depends on external I/O goes to a job. | Stateless. One instance in the reference topology. Can scale out (see §26). |
| **worker** | `src/worker/main.ts` compiled to a Node entrypoint | Runs pg-boss handlers: import parsing and commit, exports, outbox dispatch, webhook delivery, email, recurring detection, overdue scan, AI categorization, maintenance. | One instance by default. Can scale out, because pg-boss uses `SKIP LOCKED` row claiming. |
| **migrate** (one-shot) | `prisma migrate deploy` | Applies pending migrations before web and worker start (§30). | Exactly one run per deploy. |

Web and worker share **all** domain and application code. They differ only in entrypoint and in which adapters they activate. The worker does not import UI code.

### 7.2 Request lifecycle (interactive UI)

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant P as proxy.ts
    participant R as Route / Server Component / Server Action
    participant G as Workspace guard
    participant S as Application service
    participant D as Domain logic (pure)
    participant Repo as Repository (Prisma)
    participant DB as PostgreSQL

    B->>P: HTTPS request (session cookie)
    P->>P: Assign request id, set security headers and CSP nonce, coarse redirect if no session cookie
    P->>R: Forward
    R->>G: resolveWorkspaceContext(slug, session)
    G->>DB: Load session and membership (Better Auth tables)
    G-->>R: WorkspaceContext {workspaceId, userId, role, permissions} or 404
    R->>R: Zod-validate input
    R->>S: invoke use case (ctx, input)
    S->>S: authorize(ctx, permission, resource)
    S->>Repo: load aggregates scoped by ctx.workspaceId
    Repo->>DB: SQL with workspace_id predicate
    S->>D: apply domain rules and calculations
    S->>Repo: persist in a transaction (+ outbox + audit rows)
    Repo->>DB: COMMIT
    S-->>R: Result DTO (decimals serialized as strings)
    R-->>B: Rendered RSC payload or JSON
```

Rules:

1. `proxy.ts` is a **convenience layer only**: request IDs, headers, CSP nonce, and redirecting obviously unauthenticated page requests. Authorization is **never** decided there. The page, action, or route re-verifies everything. This is also defense against proxy and middleware bypass classes of vulnerability.
2. Every Server Action and Route Handler starts with `resolveWorkspaceContext` (UI) or `resolveApiContext` (API key or session) and Zod validation.
3. Business logic lives in **application services** and **pure domain functions**. It never lives in React components, Server Actions, or Route Handlers.
4. Client-provided totals, statuses, invoice numbers, or workspace IDs are never trusted.

### 7.3 Where business logic belongs

| Concern | Location |
|---|---|
| Money arithmetic, invoice totals, discount allocation, status derivation, numbering format, budget math, recurring detection scoring, categorization rule matching, import normalization | `modules/*/domain` (pure, no I/O, isomorphic where useful) |
| Use cases (issue invoice, record payment, commit import, and so on), transactions, authorization calls, outbox and audit writes | `modules/*/application` |
| SQL and Prisma access, mapping DB to domain | `modules/*/infrastructure` |
| HTTP, Server Action, and form concerns | `app/**` and `modules/*/interface` |
| Cross-cutting technical services (db client, auth, authorization, jobs, storage, email, crypto, logging, outbound HTTP guard) | `platform/*` |

---

## 8. Application Layer Architecture

### 8.1 Layers and dependency direction

```mermaid
flowchart TB
    pres["Presentation<br/>app/** pages, layouts, client components,<br/>Server Actions, Route Handlers"]
    appsvc["Application services<br/>modules/*/application (use cases)"]
    domain["Domain<br/>modules/*/domain (pure types, rules, calculations)"]
    infra["Infrastructure<br/>modules/*/infrastructure (repositories)<br/>platform/* (db, auth, jobs, storage, mail, crypto, http)"]
    ext["External adapters<br/>platform/adapters (SMTP, AI providers, webhook HTTP, storage drivers)"]

    pres --> appsvc
    appsvc --> domain
    appsvc --> infra
    infra --> domain
    infra --> ext
```

Dependency rules, to be enforced with ESLint `import/no-restricted-paths` or a boundary plugin (**Provisional**):

1. `domain` imports nothing outside `shared/` and `decimal.js`. No Prisma, no Next.js, no Node I/O.
2. `application` may import its own module's `domain` and `infrastructure`, other modules' **public `index.ts` only**, and `platform/*` interfaces.
3. `infrastructure` implements repository interfaces declared by the application layer. Only infrastructure imports the Prisma client.
4. `app/**` imports application services and DTO schemas only. **UI components never import Prisma, never compute authoritative financial values, and never import `server-only` modules into client components.** Server-only files must start with `import "server-only"`.
5. Modules never read or write another module's tables. They call that module's public service (in-process).

### 8.2 Isomorphic domain code (live preview)

The invoice calculation function (`calculateInvoice`) is pure and depends only on `decimal.js`. The **same function** runs:

- in the browser, for the live preview (non-authoritative, display only), and
- on the server, inside the save and issue use cases (authoritative; the result is persisted).

The server **never** accepts computed totals from the client. It recomputes from line inputs. This gives preview and persisted parity by construction (§17.5, INV-03).

---

## 9. Proposed Repository Structure

> Proposed layout only. Do not create these directories until implementation begins.

```text
finance-os/
├── Architecture.md / PRD.md / README.md
├── LICENSE                      # pending license decision (Apache-2.0 proposed)
├── package.json                 # npm, "type": "module"
├── prisma.config.ts             # Prisma 7 config (datasource URL from env)
├── prisma/
│   ├── schema.prisma            # app models (Better Auth models included)
│   ├── migrations/              # Prisma migrations + hand-written SQL (constraints, triggers)
│   └── seed/                    # reference data: ISO 4217 currencies, default categories
├── docker/                      # Dockerfile(s), compose file (future)
├── openapi/
│   └── finance-os.v1.json       # generated OpenAPI 3.1 snapshot, committed for review diffs
├── src/
│   ├── app/                     # Next.js App Router (presentation only)
│   │   ├── (auth)/              # sign-in, sign-up, verify, reset, accept-invite
│   │   ├── (app)/w/[workspaceSlug]/
│   │   │   ├── dashboard/  invoices/  customers/  payments/
│   │   │   ├── expenses/   imports/   budgets/    insights/
│   │   │   └── settings/   (profile, members, numbering, taxes, categories,
│   │   │                    rules, accounts, integrations, ai, data)
│   │   ├── api/
│   │   │   ├── auth/[...all]/   # Better Auth handler
│   │   │   ├── v1/              # versioned REST API
│   │   │   └── health/          # live / ready
│   │   └── layout.tsx …
│   ├── proxy.ts                 # request id, headers, CSP nonce, coarse redirects
│   ├── components/
│   │   ├── ui/                  # shadcn/ui generated primitives (owned)
│   │   └── …                    # shared product components (MoneyText, DataTable, …)
│   ├── modules/                 # domain modules (see §10)
│   │   └── <module>/
│   │       ├── domain/          # pure logic + types
│   │       ├── application/     # use cases
│   │       ├── infrastructure/  # repositories, mappers
│   │       ├── interface/       # Zod DTOs, server actions, API handlers glue
│   │       └── index.ts         # the ONLY import surface for other modules
│   ├── platform/                # cross-cutting technical services
│   │   ├── db/                  # Prisma client factory (adapter-pg), tx helpers
│   │   ├── auth/                # Better Auth config, session helpers
│   │   ├── authz/               # permission catalog, policies, guards
│   │   ├── jobs/                # pg-boss bootstrap, queue registry, enqueue API
│   │   ├── storage/             # StorageAdapter + local driver
│   │   ├── mail/                # Mailer interface + SMTP driver
│   │   ├── crypto/              # envelope encryption, hashing, HMAC
│   │   ├── http/                # SafeOutboundHttp (SSRF guard)
│   │   ├── logging/             # pino logger, redaction, request context
│   │   └── config/              # env parsing (Zod), feature flags
│   ├── shared/                  # isomorphic: Money, CurrencyCode, CalendarDate, Result
│   ├── generated/prisma/        # Prisma 7 generated client (gitignored)
│   └── worker/
│       ├── main.ts              # worker entrypoint, graceful shutdown
│       └── handlers/            # one file per queue, thin → application services
└── tests/
    ├── unit/                    # (co-located *.test.ts also allowed)
    ├── integration/             # real PostgreSQL, repositories, use cases, isolation
    ├── api/                     # REST contract tests
    ├── e2e/                     # Playwright journeys
    └── fixtures/                # sample bank statements (synthetic only)
```

| Directory | Responsibility |
|---|---|
| `src/app` | Routing, layouts, rendering, form wiring. Contains no business rules. |
| `src/modules` | All business capability, organized by bounded module. |
| `src/platform` | Infrastructure services shared by modules. Has no business rules. |
| `src/shared` | Value objects and utilities usable on client and server. |
| `src/worker` | Process bootstrap for background jobs. Handlers delegate to application services. |
| `prisma/` | The single source of truth for schema and migrations. |
| `openapi/` | Generated API contract snapshot (§14.10). |

---

## 10. Module Architecture

Each module **owns** its tables. Other modules interact only through the owning module's public interface (`index.ts`). Events below are **internal domain events** (in-process, recorded in the outbox when externally relevant). External webhook event names are listed in §15.4.

| Module | Responsibilities | Owned data | Public interface (examples) | Depends on | Events produced | Events consumed |
|---|---|---|---|---|---|---|
| **workspace** | Workspace (organization) lifecycle wrapper, workspace settings (timezone, default currency, rounding mode), personal-workspace bootstrap, membership queries, ownership transfer | `workspace_settings` (Better Auth owns `organization`, `member`, `invitation`) | `getWorkspaceContext`, `getSettings`, `updateSettings` | auth, audit | `workspace.created`, `member.role_changed`, `member.removed` | `user.registered` |
| **auth** (platform-facing) | Better Auth configuration, session resolution, registration policy | Better Auth tables (`user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`) | `getSession`, `requireUser` | mail | `user.registered` | — |
| **authz** (platform) | Permission catalog, role→permission map, policy functions | none (code) | `authorize(ctx, perm, resource?)` | — | — | — |
| **business-profile** | Business identity used on invoices, logo | `business_profile` | `getProfile`, `updateProfile`, `snapshotForInvoice` | files, audit | `business_profile.updated` | — |
| **customers** | Customer records (individual or company), archival, external references | `customer` | `createCustomer`, `upsertByExternalRef`, `getCustomer`, `archive` | integrations (refs), audit | `customer.created`, `customer.updated` | `integration.customer_upsert_requested` |
| **taxes** | Tax rate configuration | `tax_rate` | `listActiveRates`, `snapshotRates` | audit | `tax_rate.changed` | — |
| **invoicing** | Drafts, line items, calculation, issue, void, numbering, snapshots, PDF document model, overdue detection | `invoice`, `invoice_line`, `invoice_line_tax`, `invoice_tax_total`, `invoice_number_sequence`, `invoice_number_series` | `createDraft`, `updateDraft`, `issue`, `void`, `getInvoice`, `getDocumentModel`, `listInvoices`, `getReceivablesSummary` | customers, taxes, business-profile, payments (read balances), files, audit, outbox | `invoice.issued`, `invoice.voided`, `invoice.overdue` | `payment.allocated`, `payment.allocation_reversed` (to recompute derived status for events) |
| **payments** | Customer payments, allocations, reversal, unapplied credit | `payment`, `payment_allocation` | `recordPayment`, `allocate`, `voidPayment`, `getInvoicePaidAmount` | invoicing (lock and validate invoice), customers, audit, outbox | `payment.recorded`, `payment.allocated`, `payment.voided`, `invoice.partially_paid`, `invoice.paid` | — |
| **expenses** | Manual expenses, refunds, categories, attachments link, recurring flag | `expense`, `expense_category`, `expense_attachment` | `createExpense`, `updateExpense`, `listExpenses`, `categorize` | files, categorization, audit | `expense.created`, `expense.category_changed` | `import.committed` |
| **accounts** | Financial accounts (bank, card, cash) that statements and expenses belong to | `financial_account` | `createAccount`, `listAccounts` | audit | — | — |
| **imports** | Upload, parse, mapping, validation, normalization, duplicate detection, review, commit, history, mapping templates | `import_batch`, `import_row` (imported transactions), `import_mapping_template` | `startImport`, `saveMapping`, `getPreview`, `updateRowDecision`, `commit`, `cancel` | files, accounts, expenses, categorization, jobs, audit | `import.parsed`, `import.committed`, `import.failed` | — |
| **categorization** | Deterministic rules, history-based suggestions, optional AI suggestion orchestration, explanations | `categorization_rule`, `merchant_alias` (P1) | `suggest(transactions)`, `createRuleFromCorrection` | ai (optional), audit | `categorization.rule_changed` | — |
| **budgets** | Monthly budgets, periods, spend calculations | `budget`, `budget_period` | `upsertBudget`, `getBudgetStatus(month)` | expenses (read aggregates) | `budget.threshold_crossed` (P2) | — |
| **insights** | Spending trends, category breakdowns, recurring candidates, dashboard metrics | `recurring_candidate`, `recurring_candidate_member` | `getDashboard`, `getSpendingTrends`, `detectRecurring`, `confirmCandidate`, `dismissCandidate` | expenses, imports (read), invoicing (read), payments (read) | `recurring.detected` | `import.committed`, `expense.created` |
| **exports** | Excel/CSV exports, full workspace data export | `export_job` | `requestExport`, `getExport` | all read models, files, jobs, audit | `export.completed` | — |
| **files** | Storage adapter usage, attachment metadata, validation, authorized download | `file_object` | `storeUpload`, `openForRead`, `linkToEntity` | storage driver | — | — |
| **integrations** | Connections, API credentials, scopes, external references, webhook endpoints, outbox dispatch, deliveries, inbound idempotency | `integration_connection`, `api_credential`, `external_reference`, `webhook_endpoint`, `outbox_event`, `webhook_delivery`, `inbound_request` | `createConnection`, `revoke`, `authenticateApiKey`, `emit(event)` | crypto, http, jobs, audit | `integration.connected`, `integration.revoked` | all externally publishable domain events |
| **ai** | Provider abstraction, workspace AI configuration, disclosure, usage logs | `ai_provider_config`, `ai_usage_log` | `isEnabled(ctx, feature)`, `classifyTransactions` | crypto, http | — | — |
| **audit** | Append-only audit trail | `audit_event` | `record(ctx, action, entity, details)`, `query` | — | — | (called by all) |
| **notifications** | Email composition and dispatch | `notification` (outbound mail log, P1) | `send(template, to, data)` | mail, jobs | — | various |

---

## 11. Database Architecture

### 11.1 Strategy

- **One PostgreSQL database per Finance OS installation.** It is never shared with Agency OS or Viral Trend Analyzer (Approved).
- Schemas: `public` (Prisma-managed application and Better Auth tables) and `pgboss` (owned and migrated by pg-boss at worker start). Prisma migrations must not manage or drift-check `pgboss` (Approved).
- Single database role in the reference deployment. A **two-role setup** (migration role with DDL, runtime role with DML only) is documented as a hardening option (Provisional, §22). Because pg-boss needs DDL on its own schema, the runtime role needs privileges on `pgboss`.

### 11.2 Prisma 7 configuration approach (Verify details at implementation)

- `prisma.config.ts` at the repo root declares the schema path, migrations path, and `datasource.url` read from `DATABASE_URL`. Environment variables are loaded explicitly, because Prisma 7 does not load `.env` automatically.
- Generator: the Prisma 7 TypeScript client generator with an explicit `output` (for example `src/generated/prisma`). The generated client is gitignored and generated in CI and Docker builds.
- Runtime: `new PrismaClient({ adapter: new PrismaPg({ connectionString, max, connectionTimeoutMillis }) })`. Set an explicit connection timeout, because the `pg` driver default is no timeout.
- One Prisma client per process (module-level singleton, guarded against hot-reload duplication in development).
- No preview features unless an ADR justifies one.
- Hand-written SQL inside Prisma migration files for: CHECK constraints, partial unique indexes, constraint triggers, the audit immutability trigger, and composite foreign keys where the Prisma schema cannot express them.

### 11.3 Keys and identifiers

| Aspect | Decision | Status |
|---|---|---|
| Primary keys (product tables) | `UUID` (v7, time-ordered for index locality), generated by Prisma `@default(uuid(7))` or PostgreSQL 18 `uuidv7()` | Provisional (Verify Prisma 7 `uuid(7)` support) |
| Better Auth tables | IDs as generated by Better Auth (string). Product tables reference `user.id` and `organization.id` as `TEXT`. | Approved |
| `workspace_id` | Equals Better Auth `organization.id` (TEXT). No separate workspace PK, so no mapping drift. | Approved |
| Human identifiers | `invoice.number` (string, unique per workspace) | Approved |
| External IDs exposed in URLs or API | UUIDs. Note: UUIDv7 reveals creation time, which is acceptable here. | Approved |

### 11.4 Foreign keys and tenant-safe references

- Every tenant-owned table has `workspace_id NOT NULL` referencing `organization(id)` with `ON DELETE CASCADE`. Workspace deletion is the only cascade path for financial data (§23.4).
- **Composite tenant foreign keys** (Approved for financial relations, Verify Prisma expressibility): parent tables declare `UNIQUE (workspace_id, id)`, and children reference `(workspace_id, parent_id)`. This makes it **impossible at the database level** for, say, an invoice in workspace A to point at a customer in workspace B, even if application code is wrong. Required for:
  - `invoice → customer`, `invoice_line → invoice`, `payment → customer`, `payment_allocation → payment`, `payment_allocation → invoice`
  - `expense → expense_category`, `expense → financial_account`, `import_row → import_batch`, `budget → expense_category`
  - `external_reference → integration_connection`
- Financial relations use `ON DELETE RESTRICT` (for example, a customer with invoices cannot be deleted, only archived).

### 11.5 Column types for money and dates (Approved)

| Kind | PostgreSQL type | Notes |
|---|---|---|
| Monetary amounts (totals, line amounts, payments, allocations, expenses, budget limits) | `NUMERIC(19,4)` | Stored **already rounded** to the currency's minor units (INV-01). Scale 4 accommodates all ISO 4217 exponents (0–4, for example CLF). |
| Unit price | `NUMERIC(19,4)` | May carry more decimals than the currency minor unit, for example 0.0125 per unit. |
| Quantity | `NUMERIC(19,4)` | `> 0` (CHECK). |
| Percentages (tax rate, discount %) | `NUMERIC(7,4)` | 0 ≤ value ≤ 100 (CHECK), for example `17.5000`. |
| Currency | `CHAR(3)` referencing `currency(code)` | ISO 4217 reference table with `minor_units`. |
| Business dates (invoice date, due date, payment date, expense date, transaction date) | `DATE` | Calendar dates with no time zone (ADR-009). |
| Event timestamps | `TIMESTAMPTZ` | UTC storage. |

### 11.6 Conceptual ER model

```mermaid
erDiagram
    USER ||--o{ MEMBER : "has memberships"
    ORGANIZATION ||--o{ MEMBER : "has members"
    ORGANIZATION ||--o{ INVITATION : "issues"
    ORGANIZATION ||--|| WORKSPACE_SETTINGS : "configured by"
    ORGANIZATION ||--o| BUSINESS_PROFILE : "has"
    ORGANIZATION ||--o{ CUSTOMER : "owns"
    ORGANIZATION ||--o{ TAX_RATE : "defines"
    ORGANIZATION ||--o{ INVOICE_NUMBER_SERIES : "defines"
    INVOICE_NUMBER_SERIES ||--o{ INVOICE_NUMBER_SEQUENCE : "has yearly counters"
    CUSTOMER ||--o{ INVOICE : "billed on"
    INVOICE ||--|{ INVOICE_LINE : "contains"
    INVOICE_LINE ||--o{ INVOICE_LINE_TAX : "taxed by"
    INVOICE ||--o{ INVOICE_TAX_TOTAL : "summarizes"
    CUSTOMER ||--o{ PAYMENT : "pays"
    PAYMENT ||--o{ PAYMENT_ALLOCATION : "allocated via"
    INVOICE ||--o{ PAYMENT_ALLOCATION : "settled by"
    ORGANIZATION ||--o{ FINANCIAL_ACCOUNT : "holds"
    ORGANIZATION ||--o{ EXPENSE_CATEGORY : "defines"
    EXPENSE_CATEGORY ||--o{ EXPENSE : "classifies"
    FINANCIAL_ACCOUNT ||--o{ EXPENSE : "paid from"
    FINANCIAL_ACCOUNT ||--o{ IMPORT_BATCH : "receives"
    IMPORT_BATCH ||--o{ IMPORT_ROW : "contains"
    IMPORT_ROW |o--o| EXPENSE : "creates"
    EXPENSE ||--o{ EXPENSE_ATTACHMENT : "has"
    FILE_OBJECT ||--o{ EXPENSE_ATTACHMENT : "referenced by"
    ORGANIZATION ||--o{ CATEGORIZATION_RULE : "defines"
    EXPENSE_CATEGORY ||--o{ CATEGORIZATION_RULE : "targeted by"
    ORGANIZATION ||--o{ BUDGET : "plans"
    EXPENSE_CATEGORY |o--o{ BUDGET : "scopes"
    BUDGET ||--o{ BUDGET_PERIOD : "per month"
    ORGANIZATION ||--o{ RECURRING_CANDIDATE : "detects"
    RECURRING_CANDIDATE ||--o{ RECURRING_CANDIDATE_MEMBER : "evidenced by"
    ORGANIZATION ||--o{ INTEGRATION_CONNECTION : "configures"
    INTEGRATION_CONNECTION ||--o{ API_CREDENTIAL : "authenticates with"
    INTEGRATION_CONNECTION ||--o{ WEBHOOK_ENDPOINT : "delivers to"
    INTEGRATION_CONNECTION ||--o{ EXTERNAL_REFERENCE : "maps records"
    ORGANIZATION ||--o{ OUTBOX_EVENT : "emits"
    OUTBOX_EVENT ||--o{ WEBHOOK_DELIVERY : "delivered as"
    WEBHOOK_ENDPOINT ||--o{ WEBHOOK_DELIVERY : "receives"
    ORGANIZATION ||--o{ AUDIT_EVENT : "records"
    ORGANIZATION ||--o| AI_PROVIDER_CONFIG : "may configure"
    CURRENCY ||--o{ INVOICE : "denominates"
    CURRENCY ||--o{ EXPENSE : "denominates"
```

### 11.7 Entity catalogue (conceptual)

Better Auth's `organization` **is** the workspace. The UI calls it a "workspace".

| Entity | Key fields (not exhaustive) | Notes |
|---|---|---|
| `user`, `session`, `account`, `verification` | Better Auth managed | Not modified by product code except through Better Auth APIs. |
| `organization` (workspace) | `id`, `name`, `slug`, `metadata` (`kind`: `personal` or `business`) | Better Auth organization plugin. |
| `member` | `organizationId`, `userId`, `role` (`owner`, `admin`, `member`, `viewer`) | Better Auth managed. |
| `invitation` | `organizationId`, `email`, `role`, `status`, `expiresAt`, `inviterId` | Better Auth managed. Expiry and single use (§21). |
| `workspace_settings` | `workspace_id` (PK), `timezone` (IANA), `default_currency`, `rounding_mode` (default `HALF_UP`), `week_start`, `locale` | 1:1 with workspace. |
| `currency` | `code` (PK), `name`, `minor_units`, `symbol` | Seeded reference data (ISO 4217). Global, not tenant-owned. |
| `business_profile` | `workspace_id` (unique), `legal_name`, `display_name`, `email`, `phone`, `address` (structured), `website`, `tax_identifiers` (list), `logo_file_id`, `default_payment_terms_days`, `default_terms_text`, `default_payment_instructions` | Updates never touch issued invoices (INV-05). |
| `customer` | `id`, `workspace_id`, `type` (`individual`, `company`), `display_name`, `company_name`, `email`, `phone`, `billing_address`, `tax_identifiers`, `default_currency`, `notes`, `archived_at`, `created_at` | Reusable. Archive instead of delete once referenced. |
| `tax_rate` | `id`, `workspace_id`, `name`, `rate_percent`, `description`, `is_default`, `archived_at` | Snapshotted into invoices at issue. |
| `invoice_number_series` | `id`, `workspace_id`, `prefix`, `include_year`, `padding`, `separator`, `is_default` | Format configuration. |
| `invoice_number_sequence` | `series_id`, `workspace_id`, `period_year` (nullable when year not included), `next_value` | Counter row. Locked during issue (§13.3). |
| `invoice` | `id`, `workspace_id`, `customer_id`, `status` (`DRAFT`, `ISSUED`, `VOID`), `number` (null while draft), `series_id`, `invoice_date`, `due_date`, `currency`, `discount_type` (`NONE`, `PERCENT`, `FIXED`), `discount_value`, `notes`, `terms`, `payment_instructions`, computed: `subtotal`, `discount_total`, `tax_total`, `total`; `issued_at`, `voided_at`, `void_reason`, `snapshot` (JSONB), `snapshot_hash`, `calc_version`, `version` (optimistic lock), `overdue_event_emitted_at` | `amount_paid` and `balance_due` are **derived** from allocations (§13.4). |
| `invoice_line` | `id`, `invoice_id`, `workspace_id`, `position`, `description`, `quantity`, `unit_price`, `line_subtotal`, `allocated_discount`, `taxable_amount` | Computed columns written by the server only. |
| `invoice_line_tax` | `invoice_line_id`, `tax_rate_id`, `rate_percent` (copied), `tax_name` (copied) | Link plus snapshot. |
| `invoice_tax_total` | `invoice_id`, `tax_name`, `rate_percent`, `taxable_base`, `tax_amount` | Per-rate totals (rounding at this level, §13.2). |
| `payment` | `id`, `workspace_id`, `customer_id`, `amount`, `currency`, `payment_date`, `method` (`bank_transfer`, `cash`, `card`, `cheque`, `online`, `other`), `reference`, `notes`, `status` (`RECORDED`, `VOIDED`), `voided_at`, `void_reason`, `idempotency_key`, `created_by` | Unallocated remainder = customer credit. |
| `payment_allocation` | `id`, `workspace_id`, `payment_id`, `invoice_id`, `amount` (> 0), `created_at`, `created_by`, `reversed_at`, `reversed_by` | Never updated in place. Reversal is a timestamped state. |
| `financial_account` | `id`, `workspace_id`, `name`, `type` (`bank`, `card`, `cash`, `other`), `currency`, `institution_name`, `last4` (optional), `archived_at` | No full account numbers are stored. |
| `expense_category` | `id`, `workspace_id`, `name`, `color`, `icon`, `kind` (`expense`), `is_system`, `archived_at`, `position` | Seeded defaults per workspace. |
| `expense` | `id`, `workspace_id`, `kind` (`EXPENSE`, `REFUND`), `amount` (> 0), `currency`, `expense_date`, `category_id`, `financial_account_id` (nullable), `payee`, `description`, `payment_method`, `notes`, `is_recurring`, `recurring_candidate_id`, `source` (`MANUAL`, `IMPORT`, `API`), `source_import_row_id` (unique, nullable), `category_source` (`USER`, `RULE`, `HISTORY`, `AI`, `NONE`), `category_reason`, `deleted_at` | Refunds are separate rows with `kind = REFUND`. |
| `file_object` | `id`, `workspace_id`, `storage_driver`, `storage_key`, `original_name` (sanitized), `detected_mime`, `size_bytes`, `sha256`, `purpose` (`logo`, `receipt`, `import_source`, `export`), `uploaded_by`, `created_at`, `delete_after` | Content is immutable once stored. |
| `expense_attachment` | `expense_id`, `file_id`, `workspace_id` | |
| `import_batch` | `id`, `workspace_id`, `financial_account_id`, `source_file_id`, `file_sha256`, `format` (`csv`, `xlsx`), `status` (§17.2), `mapping` (JSONB), `parse_options` (JSONB: delimiter, encoding, date format, decimal separator, header row, sheet), counts (`total`, `valid`, `invalid`, `duplicate`, `included`, `committed`), `error_summary`, `created_by`, `committed_at`, `committed_by` | Provenance record. |
| `import_row` (imported transaction) | `id`, `workspace_id`, `batch_id`, `row_number`, `raw` (JSONB, original cells as strings), `parse_status` (`VALID`, `INVALID`), `errors` (JSONB), `txn_date`, `direction` (`DEBIT`, `CREDIT`), `amount`, `currency`, `description`, `normalized_description`, `balance_after` (optional), `fingerprint`, `occurrence_index`, `duplicate_of_row_id`, `duplicate_status` (`NONE`, `POSSIBLE`, `EXACT`), `classification` (`EXPENSE`, `REFUND`, `TRANSFER`, `INCOME`, `IGNORED`, `UNCLASSIFIED`), `suggested_category_id`, `suggestion_source`, `suggestion_reason`, `category_id`, `decision` (`INCLUDE`, `EXCLUDE`), `committed_expense_id` | Kept after commit (provenance). Rows are never silently discarded (INV-15). |
| `import_mapping_template` | `id`, `workspace_id`, `financial_account_id` (nullable), `name`, `header_signature`, `mapping`, `parse_options` | Reused for recurring bank formats. |
| `categorization_rule` | `id`, `workspace_id`, `priority`, `match_field` (`description`, `payee`), `match_type` (`contains`, `starts_with`, `equals`), `pattern` (normalized), `direction` (optional), `amount_min` and `amount_max` (optional), `currency` (optional), `category_id`, `classification` (optional), `enabled`, `created_from` (`USER`, `CORRECTION`) | **No user regex** (ReDoS avoidance, ADR-018). |
| `budget` | `id`, `workspace_id`, `category_id` (nullable = overall budget), `currency`, `monthly_limit`, `effective_from` (month), `ended_at` (month, nullable), `alert_threshold_percent` (P2) | |
| `budget_period` | `budget_id`, `workspace_id`, `month` (first-of-month `DATE`), `limit_amount` | Materialized per month on first read or by schedule. Preserves history when limits change. |
| `recurring_candidate` | `id`, `workspace_id`, `normalized_payee`, `currency`, `cadence` (`weekly`, `monthly`, `quarterly`, `yearly`), `typical_amount`, `amount_min`, `amount_max`, `occurrences`, `last_seen_date`, `next_expected_date`, `confidence` (`LOW`, `MEDIUM`, `HIGH`), `status` (`SUGGESTED`, `CONFIRMED`, `DISMISSED`), `detector_version`, `evidence` (JSONB) | Detected by a deterministic algorithm (§13.7). |
| `recurring_candidate_member` | `candidate_id`, `expense_id` or `import_row_id` | Evidence linkage. |
| `integration_connection` | `id`, `workspace_id`, `peer_product` (`agency-os`, `generic`), `name`, `peer_base_url`, `status` (`PENDING`, `ACTIVE`, `DEGRADED`, `REVOKED`), `granted_scopes`, `share_policy` (JSONB, §16.3), `created_by`, `revoked_at` | |
| `api_credential` | `id`, `workspace_id`, `connection_id`, `key_prefix` (shown in UI), `key_hash` (HMAC-SHA256 with server pepper), `scopes`, `last_used_at`, `expires_at`, `revoked_at` | The secret is shown **once** (INV-20). |
| `webhook_endpoint` | `id`, `workspace_id`, `connection_id`, `url`, `secret_ciphertext`, `secret_key_id`, `event_types`, `enabled`, `consecutive_failures`, `disabled_reason` | The secret is encrypted (it must be usable for signing). |
| `external_reference` | `workspace_id`, `connection_id`, `entity_type` (`customer`, `invoice`), `entity_id`, `external_id`, `external_url` (optional) | Unique `(connection_id, entity_type, external_id)` and `(connection_id, entity_type, entity_id)`. |
| `outbox_event` | `id` (= event id), `workspace_id`, `type`, `schema_version`, `aggregate_type`, `aggregate_id`, `payload` (JSONB), `occurred_at`, `dispatched_at` | Written in the same transaction as the change (§15.6). |
| `webhook_delivery` | `id`, `workspace_id`, `event_id`, `endpoint_id`, `attempt_count`, `status` (`PENDING`, `SUCCEEDED`, `FAILED_RETRYING`, `DEAD`), `last_status_code`, `last_error` (sanitized), `next_attempt_at`, `delivered_at` | Unique `(event_id, endpoint_id)`. |
| `inbound_request` | `workspace_id`, `credential_id`, `idempotency_key`, `request_hash`, `response_status`, `response_body` (bounded), `created_at` | API idempotency store (§14.8). |
| `ai_provider_config` | `workspace_id`, `provider` (`openai_compatible`, `anthropic`), `base_url`, `model`, `api_key_ciphertext`, `enabled_features`, `disclosure_accepted_by`, `disclosure_accepted_at` | Off unless explicitly configured. |
| `ai_usage_log` | `workspace_id`, `feature`, `provider`, `model`, `items_count`, `input_tokens`, `output_tokens`, `status`, `latency_ms`, `created_at` | Never stores prompt or response content. |
| `audit_event` | `id`, `workspace_id`, `actor_type` (`user`, `api_credential`, `system`), `actor_id`, `action`, `entity_type`, `entity_id`, `summary`, `changes` (JSONB, redacted), `request_id`, `ip_hash`, `created_at` | Append-only (trigger forbids UPDATE and DELETE, except for workspace-deletion cascade). |
| `export_job` | `id`, `workspace_id`, `kind`, `parameters`, `status`, `file_id`, `expires_at`, `requested_by` | |
| Operational tables | `worker_heartbeat` (instance-level), `api_rate_limit` (fixed-window counters), Better Auth's rate-limit table (when DB storage is enabled) | Not tenant business data. Excluded from workspace export. |

### 11.8 Constraints and indexes (minimum set)

Unique constraints:

- `invoice (workspace_id, number) WHERE number IS NOT NULL`
- `invoice_number_sequence (series_id, period_year)` (with `NULLS NOT DISTINCT` for the no-year case)
- `payment (workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL`
- `expense (source_import_row_id) WHERE NOT NULL`
- `import_row (batch_id, row_number)`
- `webhook_delivery (event_id, endpoint_id)`
- `inbound_request (credential_id, idempotency_key)`
- `business_profile (workspace_id)`
- `expense_category (workspace_id, lower(name)) WHERE archived_at IS NULL`

CHECK constraints (hand-written SQL):

- `amount > 0` on `payment`, `payment_allocation`, `expense`
- `quantity > 0`, `unit_price >= 0`
- `0 <= rate_percent <= 100`
- `due_date >= invoice_date`
- `(status = 'DRAFT') = (number IS NULL)`
- `status = 'VOID'` implies `voided_at IS NOT NULL`

Indexes (all lead with `workspace_id`):

- `invoice (workspace_id, status, due_date)`
- `invoice (workspace_id, customer_id, invoice_date DESC)`
- `invoice (workspace_id, invoice_date DESC, id DESC)` (keyset pagination)
- `payment_allocation (invoice_id) WHERE reversed_at IS NULL`
- `payment_allocation (payment_id) WHERE reversed_at IS NULL`
- `expense (workspace_id, expense_date DESC, id DESC)`
- `expense (workspace_id, category_id, expense_date)`
- `import_row (workspace_id, fingerprint)` (duplicate detection)
- `import_row (batch_id, parse_status)`
- `outbox_event (dispatched_at) WHERE dispatched_at IS NULL`
- `webhook_delivery (status, next_attempt_at)`
- `audit_event (workspace_id, created_at DESC)`
- trigram or `tsvector` search indexes on customer name and expense description: **Deferred** until search performance requires them. Start with `ILIKE` on indexed prefix.

### 11.9 Pagination

- **Keyset (cursor) pagination** for all lists, ordered by `(sort_key, id)`. Cursors are opaque base64url JSON (Approved).
- Offset pagination is allowed only for small, bounded admin lists.
- Maximum page size is 100 (API) (Provisional).

### 11.10 Soft deletion vs hard deletion

| Record | Policy |
|---|---|
| Draft invoice | Hard delete allowed (no number assigned, so no gap). Audited. |
| Issued or void invoice | **Never deleted.** Void only. |
| Payment | Never hard-deleted. `VOIDED` status plus allocation reversal. |
| Payment allocation | Never deleted. `reversed_at` set. |
| Customer | Hard delete only if it has no invoices or payments. Otherwise archive (`archived_at`). |
| Expense | Soft delete (`deleted_at`), restorable for 30 days (Provisional), then purged by a maintenance job. Expenses created by an import keep provenance until purge. |
| Expense category / tax rate / financial account | Archive when referenced. Hard delete when unreferenced. |
| Import batch / rows | Retained indefinitely while the workspace exists (provenance). Uncommitted, cancelled batches are purged after 30 days (Provisional). |
| Uploaded source files (statements) | Retained with the batch by default. Workspace setting: delete source file N days after commit (P1). |
| Audit events | Retained for the workspace's lifetime (configurable retention P2). |
| Workspace | Hard delete (cascade) after an owner confirmation and grace period (§23.4). |

### 11.11 Transactions

- All multi-row financial operations (issue invoice, record payment with allocations, void payment, void invoice, import commit, budget-period materialization) run in **one database transaction** via Prisma interactive transactions, at `READ COMMITTED` with **explicit row locks** (`SELECT … FOR UPDATE`, issued through typed raw SQL in the repository layer) (Approved).
- **Lock ordering** to prevent deadlocks: `invoice_number_sequence` → `invoice` (ascending id) → `payment` (ascending id).
- Outbox and audit rows are written **inside** the same transaction (§15.6).
- Transaction timeout: 10 s (Provisional). Long work belongs in jobs.
- Retry on serialization or deadlock errors (SQLSTATE `40001`, `40P01`) up to 3 times with jitter, but only for idempotent use cases.

### 11.12 Audit data, retention, and migration policy

See §23 (governance) and §30 (migrations). Summary: migrations are forward-only and additive by default. Destructive changes need the expand → migrate → contract pattern across releases.

---

## 12. Data Ownership and Isolation

### 12.1 Ownership model

```
User (identity, Better Auth)
  └── Member (role) ── Organization = Workspace
                         ├── WorkspaceSettings, BusinessProfile
                         └── all product records (workspace_id NOT NULL)
```

- A **user** owns only their identity (credentials, sessions, profile).
- **Workspaces own all business data.** Records are never owned by a user personally. `created_by` is attribution, not ownership. Removing a member never deletes or orphans workspace data.
- Each user gets a **personal workspace** at registration (`metadata.kind = personal`). Users may create additional **business workspaces**. `kind` affects onboarding defaults (seed categories, labels). It does not change capabilities. Both kinds can have members (for example, a household partner or an accountant with Viewer access).
- Every workspace has **at least one Owner** at all times (INV-22).

### 12.2 Workspace context resolution

`WorkspaceContext` is the only way to obtain tenant-scoped data access:

```ts
type WorkspaceContext = {
  workspaceId: string;                       // verified, never from client alone
  actor:
    | { type: "user"; userId: string; role: Role }
    | { type: "api_credential"; credentialId: string; connectionId: string; scopes: Scope[] }
    | { type: "system"; job: string };       // background jobs, single workspace
  permissions: ReadonlySet<Permission>;
  requestId: string;
};
```

Resolution rules:

1. **UI:** the workspace is identified by the URL segment `/w/[workspaceSlug]`. The server loads the organization by slug, then loads the `member` row for `(organizationId, session.userId)`. If there is no membership, it responds **404** (not 403), so workspace existence is not revealed.
2. **REST with session:** `/api/v1/workspaces/{workspaceId}/…`. Same membership check.
3. **REST with API key:** the key resolves to exactly one workspace. A path `workspaceId` that differs from the key's workspace returns **404**.
4. **Jobs:** the payload carries `workspaceId` and the initiating actor. The handler rebuilds the context at execution time and **re-checks** that a user-initiated job's user is still a member with the required permission (§18.6).

### 12.3 Enforcement layers (defense in depth)

| Layer | Mechanism | Status |
|---|---|---|
| 1. Context | Repositories accept `WorkspaceContext` and never a bare `workspaceId` from callers. Every query includes `workspace_id = ctx.workspaceId`. | Approved |
| 2. Policy | `authorize(ctx, permission, resource?)` before every use case. Object-level checks load the resource *scoped by workspace*, so a foreign ID yields not-found. | Approved |
| 3. Prisma guard extension | A Prisma client extension rejects any operation on tenant models whose `where` and `data` lack `workspaceId` (development and test: throw; production: throw and log). Raw SQL helpers require an explicit workspace parameter. | Provisional (Verify extension coverage of nested writes) |
| 4. Database structure | `workspace_id NOT NULL` plus composite tenant foreign keys (§11.4) make cross-tenant references unrepresentable. | Approved |
| 5. PostgreSQL Row-Level Security | **Deferred** (ADR-011). Correct RLS needs per-transaction `SET LOCAL app.workspace_id` on the same pooled connection as every query, which means all tenant queries must run inside interactive transactions and have reliable pool hygiene. Revisit after the data-access layer stabilizes. Prerequisite: an RLS-specific isolation test suite. | Deferred |

> A `workspace_id` column alone does **not** provide isolation. Isolation comes from layers 1–4 *plus* the mandatory isolation test suite (§12.5).

### 12.4 Cross-tenant protection specifics

- IDs are never accepted from the client without a workspace-scoped lookup.
- File downloads: `file_object` is loaded by `(workspace_id, id)`, then permission is checked for the linked entity, then the file is streamed. There are no public or static URLs for user files (§19).
- Search endpoints apply the workspace filter **before** ranking or pagination.
- Exports run under the requester's context, and the requester is re-verified at execution.
- Aggregations (dashboard, budgets) always group within one workspace.
- Cached data (§26.4) is keyed by workspace and invalidated per workspace. **Never** use cross-request caches for tenant data without the workspace in the key.

### 12.5 Isolation testing (required, must stay green)

For **every** tenant-owned resource and every API and Server Action that accepts an ID:

1. Create workspaces A and B with users `ua ∈ A` and `ub ∈ B`.
2. As `ub`, attempt read, update, delete, and state transitions (issue, void, allocate, commit) on A's resource IDs, through **both** Server Actions and REST. Expect 404 and no side effects (row counts and audit unchanged).
3. Attempt to create cross-references: B's invoice to A's customer, an allocation of B's payment to A's invoice, a B expense with A's category. Expect a validation or 404 error, **and** confirm the database rejects it directly (composite FK test that bypasses the application layer).
4. API key for A used against a `/workspaces/{B}` path: expect 404.
5. Job payload tampered with a foreign `workspaceId` and entity ID: the handler rejects it.
6. A removed member's session: immediate loss of access on the next request.
7. Role downgrade (Admin → Viewer): mutations are rejected on the next request.

A generated test matrix iterates over a registry of resources, so new resources cannot skip it (§29).

---

## 13. Domain Rules and Invariants

Identifiers are referenced from code, tests, and `PRD.md`. **Any change to an invariant requires an ADR.**

### 13.1 Money and currency

| ID | Invariant |
|---|---|
| **INV-01** | Monetary amounts are represented as `Decimal` (decimal.js) in code and `NUMERIC` in the database. JavaScript `number` is **never** used for authoritative money values, including parsing (amounts arrive as strings), arithmetic, comparison, or persistence. Charts may convert *display copies* to numbers. |
| **INV-02** | Every monetary amount carries a currency. Amounts in different currencies are never added, subtracted, compared, or allocated against each other. Aggregates are grouped by currency. No implicit FX conversion exists. |
| **INV-03** | Persisted monetary results are rounded to the currency's minor units (`currency.minor_units`) with the workspace rounding mode (default `ROUND_HALF_UP`, meaning half away from zero). Intermediate calculations use at least 28 significant digits and are rounded only at the defined points (§13.2). |
| **INV-04** | Client-supplied computed values (totals, tax, balance, status, number) are ignored. The server recomputes. |

`Money` value object (in `shared/money`): `{ amount: Decimal; currency: CurrencyCode }`, with `add`, `subtract`, `multiply(Decimal)`, `allocate(weights)` (largest-remainder), `round(minorUnits, mode)`, `compare`, `isZero`, `toString()`. Mismatched currencies throw `CurrencyMismatchError`. DTOs serialize amounts as **strings** (for example `"1234.50"`). ESLint rules ban arithmetic operators and `Number()` or `parseFloat` on money-typed values (Provisional tooling).

### 13.2 Invoice calculation (calculation version `calc_v1`)

Given lines `i = 1..n` with `quantity qᵢ`, `unit price pᵢ`, tax rate set `Tᵢ`, invoice discount (`NONE`, `PERCENT d`, or `FIXED D`), currency minor units `m`, and rounding mode `R`:

1. **Line subtotal:** `Lᵢ = round(qᵢ × pᵢ, m, R)`
2. **Invoice subtotal:** `S = Σ Lᵢ`
3. **Discount total:**
   - `PERCENT`: `D = round(S × d / 100, m, R)`, with `0 ≤ d ≤ 100`
   - `FIXED`: `D` as entered, which must already be at precision `m`, with `0 ≤ D ≤ S`
4. **Discount allocation:** `D` is distributed across lines in proportion to `Lᵢ` using the **largest-remainder method** at precision `m`, so that `Σ aᵢ = D` exactly. Lines with `Lᵢ = 0` receive 0. Ties break by line position.
5. **Taxable amount per line:** `Bᵢ = Lᵢ − aᵢ`
6. **Tax per rate:** for each distinct tax rate `t` (by snapshot of name and percent): `Base_t = Σ Bᵢ over lines i with t ∈ Tᵢ`, and `Tax_t = round(Base_t × rate_t / 100, m, R)`. Rounding happens **once per rate per invoice**, not per line. Taxes are **not compounded** (tax on tax is not supported in `calc_v1`).
7. **Tax total:** `X = Σ Tax_t`
8. **Invoice total:** `Total = S − D + X`
9. **Amount paid:** `P = Σ active allocations` (allocations with `reversed_at IS NULL`, from payments with status `RECORDED`)
10. **Balance due:** `Balance = Total − P`

Prices are **tax-exclusive** in `calc_v1`. Tax-inclusive pricing is P2 and would be `calc_v2`. Each invoice stores `calc_version`. Issued invoices keep their version forever, so recalculation for display uses the stored results and never re-runs a newer algorithm.

| ID | Invariant |
|---|---|
| **INV-05** | An issued invoice's financial content is immutable. This covers lines, quantities, prices, discount, taxes, currency, customer, dates (except due date, below), totals, number, and snapshots. Corrections are done by voiding and issuing a new invoice (credit notes are P2). Allowed post-issue edits: `due_date` (audited, still subject to `due_date ≥ invoice_date`), internal notes. |
| **INV-06** | `invoice.total = subtotal − discount_total + tax_total` and `subtotal = Σ line_subtotal`, `tax_total = Σ invoice_tax_total.tax_amount`, `discount_total = Σ allocated_discount`. These are verified in the issue transaction and by a CHECK/trigger (Provisional) and by property-based tests. |
| **INV-07** | At issue, the invoice stores an immutable `snapshot` (JSONB) of: business profile fields and logo `file_id`, customer billing details, tax names and rates, payment instructions, terms, currency and minor units, rounding mode, and `calc_version`. It also stores `snapshot_hash = SHA-256(canonical JSON)`. PDFs of issued invoices are rendered **only** from the snapshot plus persisted lines and totals. |
| **INV-08** | Business profile or customer edits never change issued invoices (consequence of INV-07). |

### 13.3 Invoice numbering

| ID | Invariant |
|---|---|
| **INV-09** | Numbers are assigned **only at issue time**, inside the issue transaction. Drafts have no number. |
| **INV-10** | `(workspace_id, number)` is unique (DB constraint). Numbers are never reused, including those of voided invoices. |
| **INV-11** | Within a series and period, numbers are **gap-free and strictly increasing in commit order**. |

**Mechanism (Approved):** a counter table, not PostgreSQL `SEQUENCE`. Sequences are non-transactional, so a rollback would leave gaps.

```
BEGIN
  -- ensure counter row exists for (series, year-of-invoice_date)
  INSERT INTO invoice_number_sequence(series_id, workspace_id, period_year, next_value)
       VALUES ($series, $ws, $year, $start) ON CONFLICT DO NOTHING;
  -- lock + increment (row lock serializes concurrent issuers of this series/year)
  UPDATE invoice_number_sequence
     SET next_value = next_value + 1
   WHERE series_id = $series AND period_year IS NOT DISTINCT FROM $year
  RETURNING next_value - 1 AS assigned;
  -- format, set invoice.number, status=ISSUED, snapshot, totals; insert outbox + audit
COMMIT   -- rollback also rolls back the counter ⇒ no gap
```

- **Format:** `{prefix}{sep}{YYYY}{sep}{seq padded to `padding`}`, for example prefix `INV`, separator `-`, padding 3 gives `INV-2026-001`. When the sequence exceeds the padding width, the number simply grows (`INV-2026-1000`). The formatted string is stored, and later format changes affect only future numbers.
- **Year boundary:** the period year is the **year of `invoice_date`** (a calendar date, so no time-zone ambiguity). The first invoice dated in a new year starts that year's counter at 1. Back-dating an invoice into a previous year (issued 2027-01-03, dated 2026-12-30) takes the next number of the **2026** counter. Number order can therefore differ from issue-timestamp order across a year boundary. This is documented and visible in the UI.
- **Series without year:** `include_year = false` uses a single counter (`period_year = NULL`).
- **Changing prefix:** each series has its own counters. Changing the default series' prefix creates a new series, so switching back to an old prefix continues its old counter. The uniqueness constraint guarantees no collisions in any case.
- **Starting number:** Admins may set the next number for a series and period only to a value **greater** than any number already issued in it (for migrating from another tool).
- **Voided invoices** keep their number and render as VOID.
- **Manual or imported historical numbers:** P2 (historical invoice import). Imported numbers must not collide and must not advance counters unless explicitly chosen.

### 13.4 Invoice status

Stored lifecycle state: `DRAFT → ISSUED → VOID` (no other transitions).

```mermaid
stateDiagram-v2
    [*] --> DRAFT
    DRAFT --> DRAFT : edit (optimistic version check)
    DRAFT --> [*] : delete (no number, no gap)
    DRAFT --> ISSUED : issue (number + snapshot + totals in one transaction)
    ISSUED --> ISSUED : allocation added or reversed / due date edited
    ISSUED --> VOID : void (Admin+, requires zero active allocations, reason required)
    VOID --> [*]
```

**Derived display status**, computed by a pure function at read time from `(status, total, amountPaid, dueDate, today_in_workspace_tz)`:

| Order | Condition | Display status |
|---|---|---|
| 1 | `status = DRAFT` | **Draft** |
| 2 | `status = VOID` | **Void** |
| 3 | `balance = 0` (and `total > 0`) | **Paid** |
| 4 | `balance > 0` and `due_date < today` | **Overdue** (with a "partially paid" indicator when `amountPaid > 0`) |
| 5 | `0 < amountPaid < total` | **Partially paid** |
| 6 | otherwise (`amountPaid = 0`, not past due) | **Pending** |

Edge: an issued invoice with `total = 0` is **Paid** immediately. `today` is the current date in `workspace_settings.timezone`. An invoice is **not** overdue on its due date, only from the following day.

| ID | Invariant |
|---|---|
| **INV-12** | Display status is never stored as the source of truth. (Stored fields like `overdue_event_emitted_at` exist only for event de-duplication.) A payment record alone never implies "Paid": only `balance = 0` does. |

### 13.5 Payments and allocations

| ID | Invariant |
|---|---|
| **INV-13** | For every invoice: `Σ active allocations ≤ invoice.total` (no over-allocation). Allocations target only `ISSUED` invoices of the **same customer** and **same currency** as the payment. |
| **INV-14** | For every payment: `Σ active allocations ≤ payment.amount`. `payment.amount − Σ active allocations` is the payment's **unapplied credit**. |
| **INV-28** | Allocations are immutable. Reversal sets `reversed_at` and `reversed_by`. Voiding a payment reverses all its allocations in the same transaction. |
| **INV-16** | Recording a payment with allocations is **one transaction** that locks the target invoices (ascending id), re-reads active allocation sums, validates INV-13 and INV-14, inserts rows, and writes outbox and audit entries. |
| **INV-17** | Duplicate submission protection: every payment creation carries an idempotency key (form-generated UUID or the API `Idempotency-Key` header), unique per workspace. A replay returns the original result. Additionally, a **soft duplicate warning** is shown when a non-voided payment with the same customer, amount, currency, date, and reference exists. The user must confirm to proceed. |

Database reinforcement (Provisional, Verify performance): **deferred constraint triggers** on `payment_allocation` that re-check INV-13 and INV-14 at commit. Application checks remain the primary mechanism with clear errors. Triggers are the safety net.

Events after commit (derived from the before and after balance):

- `payment.recorded`
- `invoice.partially_paid` (balance went from total to a value strictly between 0 and total, or decreased while staying above 0)
- `invoice.paid` (balance reached 0)

### 13.6 Expenses, imports, budgets

| ID | Invariant |
|---|---|
| **INV-15** | Imported rows are never silently discarded. Every parsed row is persisted with its status (valid, invalid, or duplicate) and a user decision. Excluded and invalid rows remain visible in import history. |
| **INV-18** | Bank-statement rows are not treated as expenses by default. Only rows classified `EXPENSE` or `REFUND` **and** marked `INCLUDE` by the user create `expense` rows at commit. `TRANSFER`, `INCOME`, `IGNORED`, and `UNCLASSIFIED` rows create no expenses. |
| **INV-19** | An import row creates at most one expense (`expense.source_import_row_id` is unique). This makes commit idempotent. |
| **INV-21** | Budget spend for a month = `Σ EXPENSE amounts − Σ REFUND amounts` for non-deleted expenses in the budget's currency (and category, if scoped) with `expense_date` in that month. Transfers are never expenses, so they never count. Expenses in other currencies are excluded and **reported** as an excluded count and amount per currency. Spend may be negative (net refunds). Percent used is `max(spend, 0) / limit`. |
| **INV-23** | Category changes on expenses record `category_source`, and when the source is `USER` and the previous source was not, an audit event (`expense.category_changed`) records the old and new values for explainability and learning. |

**Classification defaults at import review** (deterministic, user-overridable):

| Row | Default classification |
|---|---|
| Debit with a matching rule or history category | `EXPENSE` with suggested category |
| Debit without a suggestion | `EXPENSE`, category `Uncategorized`, flagged for review |
| Debit matching a transfer rule (rule with `classification = TRANSFER`) or the description heuristic for an own-account transfer (P1) | `TRANSFER` |
| Credit matching the merchant of a prior expense (same normalized payee within 90 days) | `REFUND` (suggested, needs confirmation) |
| Credit with no match | `INCOME` (not an expense; may be linked to an invoice payment in P1) |
| Unparseable sign or ambiguous | `UNCLASSIFIED`, which must be resolved or explicitly excluded before commit |

### 13.7 Recurring payment candidates (detector `rec_v1`, Provisional parameters)

Deterministic algorithm over non-deleted `EXPENSE` rows and committed debit import rows, per workspace and currency:

1. Group by `normalized_payee` (lowercased, digits and reference tokens stripped, whitespace collapsed).
2. Within a group, cluster amounts within **±10%** of the cluster median.
3. Sort by date. Compute day intervals and test each cadence: weekly (7 ± 2), monthly (28–33), quarterly (85–97), yearly (358–372).
4. **Minimum evidence:** weekly or monthly ≥ 3 occurrences; quarterly ≥ 3; yearly ≥ 2 (always `LOW` confidence).
5. **Confidence:** `HIGH` if ≥ 4 occurrences, all intervals in band, and amount coefficient of variation ≤ 3%. `MEDIUM` if all intervals in band. `LOW` otherwise.
6. The output is a **candidate** with its evidence (member transactions, intervals, amount stats) and `detector_version`. The UI wording is "Possible subscription or recurring payment". The system never asserts that it is a subscription and never acts on external accounts (NG-10).
7. Dismissed candidates are not re-suggested unless new evidence adds ≥ 2 occurrences after the dismissal.

### 13.8 Workspace and security invariants

| ID | Invariant |
|---|---|
| **INV-20** | API keys and webhook secrets are displayed exactly once at creation. API keys are stored only as an HMAC hash. Webhook and AI secrets are stored only encrypted (AES-256-GCM). |
| **INV-22** | Every workspace has ≥ 1 owner. The last owner cannot leave, be removed, or be demoted. Ownership transfer is an explicit, audited operation. |
| **INV-24** | No actor can grant a role or permission higher than their own. Admins cannot create, modify, or remove Owners. Nobody can change their own role. |
| **INV-25** | No cross-application integration is active unless a workspace Owner or Admin explicitly created it. Revocation takes effect immediately for inbound credentials and outbound deliveries. |
| **INV-26** | AI is never invoked for a workspace unless the instance allows AI (`AI_FEATURES_ENABLED`), the workspace configured a provider, the specific feature is enabled, **and** the data-disclosure notice was accepted by an Owner or Admin. |
| **INV-27** | AI output is never the source of truth for amounts, totals, balances, statuses, or any persisted calculation. It may only propose a category ID from an allowed list, which the user reviews. |

---

## 14. API Architecture

> **No API endpoints exist yet.** This section defines conventions and *planned* resource boundaries. The MVP UI uses Server Actions. The public REST API v1 ships in P1 together with integrations (§33.2). Its conventions are fixed now so that the application services are shaped for it from day one.

### 14.1 Two interfaces, one application layer

| Interface | Consumers | Auth | Notes |
|---|---|---|---|
| **Server Actions / RSC** | The Finance OS web UI | Better Auth session cookie | Built-in Next.js origin checks for actions, plus our own guard. Not a public contract. |
| **REST `/api/v1`** | Integrations (Agency OS, scripts), future clients | Workspace API key (`Authorization: Bearer fos_…`) or session cookie (same-origin only) | Public, versioned, OpenAPI-documented contract. |

Both call the **same application services**, so authorization and validation are identical.

### 14.2 Versioning

- URL major version: `/api/v1`. Breaking changes require `/api/v2`, and v1 is supported for at least **two minor releases plus 6 months** after v2 ships (Provisional).
- Additive changes (new optional fields, new endpoints, new event types) are allowed within v1. Clients must ignore unknown fields.
- Each response includes a `Finance-OS-Version: <app semver>` header (Provisional).

### 14.3 Resource naming (planned boundaries)

Workspace-scoped base: `/api/v1/workspaces/{workspaceId}`

| Resource | Planned operations | Required scope (API key) |
|---|---|---|
| `/customers` | list, get, create, update, archive | `customers:read`, `customers:write` |
| `/customers:upsert-by-external-ref` *(custom method)* | idempotent create or update keyed by connection and external ID | `customers:write` |
| `/invoices` | list, get, create draft, update draft, delete draft | `invoices:read`, `invoices:write_draft` |
| `/invoices/{id}:issue`, `/invoices/{id}:void` | state transitions | Session (same-origin) only in MVP. Not grantable to integration keys (§21.3). |
| `/invoices/{id}/pdf` | download | `invoices:read` |
| `/payments` | list, get, record (with allocations), void | `payments:read`, `payments:write` |
| `/expenses`, `/expense-categories` | list, get, create, update, delete | `expenses:read`, `expenses:write` |
| `/budgets` | list, get status | `budgets:read` |
| `/api/v1/integration/whoami` | validate key, return workspace and scopes | any valid key |
| `/api/v1/openapi.json` | contract | public (contains no data) |

Not exposed through the API in the MVP: bank imports, AI configuration, members, and integration management. These are UI-only, which reduces the attack surface.

### 14.4 Request validation

- All bodies, queries, and path params are parsed with Zod 4 schemas, which are also the OpenAPI source.
- Money is sent as **decimal strings** matching `^-?\d{1,15}(\.\d{1,4})?$`, then precision is validated against the currency's minor units where relevant.
- Dates are `YYYY-MM-DD` and timestamps are RFC 3339 UTC.
- Unknown properties are rejected (`strict`) on write endpoints.
- Body size limit: 1 MB for JSON (Provisional).

### 14.5 Error format (RFC 9457 Problem Details)

```json
{
  "type": "https://finance-os.invalid/problems/over-allocation",
  "title": "Allocation exceeds invoice balance",
  "status": 409,
  "code": "PAYMENT_OVER_ALLOCATION",
  "detail": "The allocation of 500.00 exceeds the remaining balance of 300.00.",
  "requestId": "req_01J...",
  "errors": [{ "path": "allocations[0].amount", "code": "too_big", "message": "..." }]
}
```

(`finance-os.invalid` is a placeholder domain until a project domain exists.)

| HTTP | Used for |
|---|---|
| 400 | Malformed JSON, schema validation failures |
| 401 | Missing or invalid credentials |
| 403 | Authenticated, member of the workspace, but lacking the permission or scope |
| 404 | Not found **or not visible to this actor** (cross-workspace access) |
| 409 | State conflicts (issue a non-draft, over-allocation, optimistic version mismatch, idempotency key reused with a different payload) |
| 422 | Business-rule violations on otherwise valid input |
| 429 | Rate limited (`Retry-After` header) |
| 500 | Unexpected error. Generic message plus `requestId`. Never a stack trace. |
| 503 | Dependency unavailable (database down), readiness failure |

### 14.6 Pagination, filtering, sorting

- `?limit=50&cursor=<opaque>`. Responses: `{ "data": [...], "nextCursor": "..." | null }`.
- Filters are explicit, allow-listed parameters (for example `status=overdue`, `customerId=`, `dateFrom=`, `dateTo=`, `currency=`). There is no generic query language.
- `?sort=-invoiceDate` limited to an allow-list per resource. Keyset-compatible sorts only.

### 14.7 Rate limits (Provisional)

| Scope | Limit |
|---|---|
| Better Auth endpoints (sign-in, sign-up, reset) | Better Auth rate limiter with **database storage** (so it survives restarts and works across instances), with strict limits on credential endpoints (for example 5 per minute per IP plus identifier). Verify option names. |
| REST per API key | 600 requests per minute, burst 60 |
| REST per session | 300 requests per minute |
| Expensive operations (PDF, export requests) | 30 per minute per workspace |

Implementation: a PostgreSQL-backed fixed-window counter table for API limits (Provisional), so no Redis is required. An in-process limiter is acceptable in the single-instance reference topology but **not** for multi-instance deployments (§26.7).

### 14.8 Idempotency

- `POST` endpoints that create financial records (`/payments`, `/invoices`, `/customers:upsert-by-external-ref`) **require** an `Idempotency-Key` header (UUID or ≤ 255 printable chars).
- Stored in `inbound_request` with a hash of method, path, and body. A replay with the same hash returns the stored status and body. A replay with a different hash returns **409**. Retention: 7 days (Provisional).
- Server Actions use a hidden form-instance UUID for the same purpose (INV-17).

### 14.9 Authentication on the API

- **API keys:** format `fos_<prefix8>_<secret>` where the secret is ≥ 32 random base62 characters. Stored as `HMAC-SHA256(server_pepper, key)`, where the pepper is derived from `APP_ENCRYPTION_KEY`. Lookup by prefix, then constant-time compare. Keys are workspace- and connection-bound, scoped, revocable, optionally expiring, and track `last_used_at` (throttled writes).
- **Session cookies on the API** are accepted only for same-origin requests carrying a valid `Origin` that matches `APP_URL` or `TRUSTED_ORIGINS`, plus a JSON content type. This is CSRF protection for cookie-authenticated REST calls.
- **CORS:** disabled by default (no cross-origin browser access). Integrations are server-to-server.

### 14.10 OpenAPI 3.1

- Generated from the Zod schemas (Zod 4 JSON Schema output, wrapped into an OpenAPI 3.1 document by a small in-repo builder or a maintained library; library choice Provisional).
- Served at `/api/v1/openapi.json`. A snapshot is committed at `openapi/finance-os.v1.json`. CI fails if the generated spec differs from the snapshot without an intentional update, so contract changes are visible in review.
- Webhook payloads are documented in the same document under the OpenAPI 3.1 `webhooks` field.

---

## 15. Webhook Architecture

### 15.1 Scope

Finance OS **sends** webhooks to explicitly configured endpoints (initially an Agency OS connection). Finance OS does **not** consume webhooks in the MVP, because inbound integration traffic uses the REST API. If inbound webhooks are added later, they follow the same verification rules (§15.5).

### 15.2 Signing scheme (Approved: Standard Webhooks–compatible HMAC-SHA256)

| Header | Value |
|---|---|
| `webhook-id` | Event ID (stable across retries) |
| `webhook-timestamp` | Unix seconds at **this attempt** |
| `webhook-signature` | `v1,<base64(HMAC-SHA256(secret, "{webhook-id}.{webhook-timestamp}.{raw body}"))>` (space-separated list during secret rotation) |
| `content-type` | `application/json` |
| `user-agent` | `Finance-OS-Webhooks/<version>` |

This follows the open *Standard Webhooks* convention, so all three ecosystem products can share one verification approach. Secrets are 32 random bytes, presented once as `whsec_<base64>`.

### 15.3 Event envelope

```json
{
  "id": "0193c4d2-....",
  "type": "invoice.paid",
  "schemaVersion": 1,
  "occurredAt": "2026-12-06T10:15:00Z",
  "source": { "product": "finance-os", "workspaceId": "...", "connectionId": "..." },
  "data": { }
}
```

`id` equals `outbox_event.id` (UUIDv7). `data` follows a per-type schema, minimized per §16.3.

### 15.4 Event catalogue (planned)

| Event | Trigger | `data` (default share policy) |
|---|---|---|
| `invoice.issued` | Draft issued | `invoice { id, number, customerExternalRef, currency, total, amountPaid, balanceDue, invoiceDate, dueDate, displayStatus }` |
| `payment.recorded` | Payment with ≥ 1 allocation to a shared invoice | `payment { id, amount, currency, paymentDate, allocations[{invoiceId, amount}] }` (method and reference only if `share_policy.paymentDetails = true`) |
| `invoice.partially_paid` | Allocation leaves 0 < balance < total | invoice summary plus `paymentId` |
| `invoice.paid` | Balance reaches 0 | invoice summary |
| `invoice.overdue` | Hourly scan detects that an issued invoice with balance > 0 passed its due date (emitted once per invoice per due date) | invoice summary |
| `invoice.voided` | Invoice voided | `{ id, number, voidedAt }` |
| `payment.voided` | Payment voided (allocations reversed) | `{ id, reversedAllocations[{invoiceId, amount}] }` plus updated invoice summaries |
| `connection.test` | User clicks "Send test event" | `{ message }` |

Events are emitted **only** for invoices whose customer has an `external_reference` on that connection (customers the peer sent, or that the user explicitly linked), unless the connection's share policy opts in to all invoices. Line items, notes, expense data, bank data, and attachments are **never** included in the MVP.

### 15.5 Consumer requirements (documented for peers)

1. Verify the signature over the **raw** body with constant-time comparison.
2. Reject if `|now − webhook-timestamp| > 300 s` (replay window).
3. De-duplicate by `webhook-id`, retaining IDs for at least the full retry horizon (≥ 4 days).
4. Process idempotently, because events may arrive more than once or out of order. Converge using `occurredAt` and the **absolute** values `amountPaid` and `balanceDue`, not deltas.
5. Respond 2xx within 10 s. Do heavy work asynchronously.

### 15.6 Outbox and delivery pipeline

```mermaid
sequenceDiagram
    autonumber
    participant S as Application service
    participant DB as PostgreSQL
    participant W as Worker outbox.dispatch
    participant Q as pg-boss
    participant D as Worker webhook.deliver
    participant H as SafeOutboundHttp
    participant P as Peer endpoint

    S->>DB: BEGIN, domain change, INSERT outbox_event, INSERT audit_event, COMMIT
    W->>DB: SELECT undispatched outbox rows FOR UPDATE SKIP LOCKED
    W->>DB: INSERT webhook_delivery per matching endpoint (unique event_id, endpoint_id)
    W->>Q: enqueue webhook.deliver with singletonKey = deliveryId
    W->>DB: UPDATE outbox_event SET dispatched_at = now()
    D->>DB: load delivery, endpoint, event and decrypt secret
    D->>H: POST signed payload (timeout 10 s)
    H->>P: HTTPS request
    alt 2xx response
        D->>DB: status SUCCEEDED, delivered_at
    else retriable (network error, timeout, 408, 429, 5xx)
        D->>DB: attempt_count + 1, next_attempt_at by backoff, FAILED_RETRYING
        D->>Q: re-enqueue with startAfter = next_attempt_at
    else non-retriable (other 4xx, SSRF block, endpoint revoked)
        D->>DB: status DEAD, sanitized last_error
    end
```

- **Retry policy (Provisional):** exponential backoff with full jitter. Base 30 s, factor 4, capped at 12 h, up to **12 attempts** over roughly 3–4 days. Then `DEAD`.
- **Endpoint health:** 20 consecutive `DEAD` deliveries or 72 h of continuous failure sets the connection to `DEGRADED`, notifies Owners and Admins in-app (and by email if SMTP is configured), and pauses attempts (new deliveries stay `PENDING`) until a user re-enables the endpoint.
- **Manual redelivery:** Admins can redeliver a `DEAD` delivery (same event ID).
- **Ordering:** not guaranteed. Consumers converge using absolute state (§15.5).
- **Retention:** dispatched outbox rows and deliveries are kept 30 days (Provisional), then purged by maintenance.
- The dispatcher runs every 5 s via pg-boss schedule plus a best-effort immediate enqueue after commit. The schedule guarantees eventual dispatch.

### 15.7 Secret management and rotation

- Webhook secrets are encrypted with AES-256-GCM (§22.8), with `key_id` stored for future key rotation.
- Secret rotation: the user generates a new secret. For 24 h both signatures are sent (space-separated in `webhook-signature`), then the old secret is deleted.

### 15.8 Version compatibility

`schemaVersion` is an integer per event type. Breaking payload changes bump it, and a connection pins the version current at its creation until the user upgrades it. Finance OS keeps producing the previous version for at least one major application release.

---

## 16. Cross-Application Interoperability

> **Optional and not yet implemented.** Finance OS works fully standalone. No integration is enabled automatically (INV-25).

### 16.1 Peers

| Peer | Relationship | Status |
|---|---|---|
| **Agency OS** | Agency OS → Finance OS: upsert customers, request draft invoices. Finance OS → Agency OS: invoice and payment status events. | Planned (P1) |
| **Viral Trend Analyzer** | No natural financial integration. **None planned.** Generic data export (CSV/XLSX/JSON) is the only path. | Not planned |

### 16.2 Establishing trust between two independently hosted instances

```mermaid
sequenceDiagram
    autonumber
    actor FA as Finance OS Admin
    participant F as Finance OS
    actor AA as Agency OS Admin
    participant A as Agency OS

    FA->>F: Settings, Integrations, Connect Agency OS
    F->>F: Create connection (PENDING), choose scopes and share policy
    F-->>FA: Show API key once and webhook signing secret once
    FA->>AA: Hand over key, secret and Finance OS base URL (out of band)
    AA->>A: Create Finance OS connection with base URL, API key and webhook secret
    A-->>AA: Show Agency OS webhook receiver URL
    AA->>FA: Hand over receiver URL
    FA->>F: Enter receiver URL (validated by SSRF policy)
    A->>F: GET /api/v1/integration/whoami with Bearer key
    F-->>A: Workspace name, connection id, scopes
    FA->>F: Send test event
    F->>A: connection.test (signed)
    A-->>F: 2xx so the connection becomes ACTIVE
```

Each side holds only what it needs. Finance OS stores a **hash** of the API key it issued and the **encrypted** webhook secret. Agency OS stores the API key and webhook secret encrypted on its side. There is no shared authentication server and no central registry. The same pattern, applied in reverse, is the ecosystem convention for any product that calls another.

### 16.3 Data ownership, scopes, and share policy

| Direction | Data | Default | Controlled by |
|---|---|---|---|
| Agency OS → Finance OS | Customer identity and billing details | Allowed with scope `customers:write` | Finance OS Admin grants the scope |
| Agency OS → Finance OS | Draft invoice requests (proposed lines and amounts) | Allowed with scope `invoices:write_draft`. Always created as **DRAFT** for human review. Integrations can never issue or void. | Scope |
| Finance OS → Agency OS | Invoice summary status events (§15.4) | Only for linked customers | `share_policy.invoiceScope`: `linked_customers` (default) or `all` |
| Finance OS → Agency OS | Payment method and reference | Off | `share_policy.paymentDetails` |
| Finance OS → Agency OS | Line items, notes | Not available in MVP | — |
| Finance OS → Agency OS | Expenses, bank statements, budgets, attachments, categories | **Never** | Not configurable |

### 16.4 Record mapping and external identifiers

- `external_reference (connection_id, entity_type, entity_id, external_id)` maps Agency OS client IDs to Finance OS customers. Draft invoice requests may carry an `externalContext` (for example an Agency OS deal reference) stored on the draft and echoed in events.
- `customers:upsert-by-external-ref`: if a mapping exists, update the allowed fields (name, email, billing address, tax IDs). Otherwise create and map. Matching by email is **not** automatic. The Finance OS UI offers "link to existing customer" to avoid unintended merges.
- Customer edits made in Finance OS are not pushed back (MVP). For fields Agency OS sends, the last write wins. This is a documented sync limitation.

### 16.5 Failure recovery and revocation

- Inbound calls are idempotent (`Idempotency-Key`) and safe to retry.
- Outbound uses outbox and retries (§15.6). Peer downtime results in delayed delivery, not loss, within the retry horizon. After `DEAD`, manual redelivery is available.
- **Revocation** (either side): Finance OS marks the connection `REVOKED`, revokes its API credentials (immediate 401), disables endpoints, and cancels pending deliveries. External references remain read-only for history unless the user deletes them.
- **Documented limitations:** no bidirectional field-level sync, no conflict resolution beyond last-write-wins on peer-sent fields, no historical backfill of events from before the connection existed (P2: manual "resend current status" for linked invoices).

---

## 17. Import and Data Processing Architecture

### 17.1 Supported inputs (MVP)

| Format | Support | Notes |
|---|---|---|
| CSV / TSV / semicolon-separated | Yes | Delimiter auto-detection with user override. UTF-8 (with or without BOM). UTF-16 by BOM. Windows-1252 fallback when the file is invalid UTF-8 (Provisional, user-confirmable). |
| XLSX (Office Open XML) | Yes | First sheet by default, user-selectable. **Cached cell values only.** Formulas are never evaluated. |
| XLSM, XLSB, XLS (legacy BIFF), ODS | **Rejected** in MVP | Macro-enabled or legacy formats. Clear error message. |
| OFX / QFX / CAMT.053 / MT940 | Deferred (P2) | Structured bank formats, to be added through the parser adapter interface. |

### 17.2 Batch state machine

```mermaid
stateDiagram-v2
    [*] --> UPLOADED : file stored and validated
    UPLOADED --> PARSING : job import.parse
    PARSING --> NEEDS_MAPPING : structure detected
    PARSING --> FAILED : unreadable file
    NEEDS_MAPPING --> VALIDATING : user saves mapping and options
    VALIDATING --> IN_REVIEW : rows normalized, duplicates flagged, suggestions computed
    IN_REVIEW --> VALIDATING : user changes mapping
    IN_REVIEW --> COMMITTING : user confirms
    COMMITTING --> COMPLETED : expenses created in one transaction
    COMMITTING --> IN_REVIEW : transaction failed and rolled back, user may retry
    NEEDS_MAPPING --> CANCELLED : user cancels
    IN_REVIEW --> CANCELLED : user cancels
    COMPLETED --> REVERTED : user reverts (P1)
    FAILED --> [*]
    CANCELLED --> [*]
    COMPLETED --> [*]
    REVERTED --> [*]
```

Commit is allowed only when no row is both `UNCLASSIFIED` and `INCLUDE`.

### 17.3 Pipeline stages

1. **Upload** (web): streamed to storage with a size limit (default **10 MB**, `UPLOAD_MAX_BYTES`), magic-byte sniffing (CSV by text heuristics, XLSX as a ZIP containing a spreadsheetml `[Content_Types].xml`), extension and MIME cross-check, SHA-256 computed. If the same SHA-256 was already committed into the same account, the user is warned ("This file was imported on …").
2. **Parse** (worker, `import.parse`): encoding detection, delimiter detection, header-row candidates (bank files often have preambles, so the first 20 rows are presented for header selection). XLSX safeguards (Provisional): reject archives whose total uncompressed size exceeds 50 MB, that have more than 1,000 entries, or that contain nested archives (zip-bomb defense). Cap at 50,000 data rows and 100 columns. All cells are converted to **strings**.
3. **Mapping:** the user maps columns to `date` and `description`, optionally `payee`, and amount as either (a) one signed `amount` with a sign convention (`negative = debit` or `negative = credit`), or (b) separate `debit` and `credit` columns. Optional: `currency`, `balance`, `reference`. A header signature (hash of normalized header names) auto-suggests a saved `import_mapping_template`.
4. **Normalization** (pure functions, exhaustively unit-tested):
   - **Dates:** candidate formats are evaluated over **all** rows. If several formats parse every row (for example all days ≤ 12, so `dd/mm` vs `mm/dd` is ambiguous), the user **must choose**. Dates are never guessed silently.
   - **Amounts:** decimal and thousands separators are detected from the full column (`1.234,56` vs `1,234.56`) and confirmed by the user. Parentheses mean negative. Currency symbols are stripped. Amounts are parsed to decimal **strings**, then `Decimal`, never with `parseFloat`.
   - **Currency:** the column value, else the financial account's currency. Rows whose currency differs from the account currency are flagged `CURRENCY_MISMATCH`.
   - **Description normalization** for matching: lowercase, collapse whitespace, strip long digit sequences and reference tokens.
5. **Validation:** a missing or invalid date, unparseable amount, zero amount, or both debit and credit populated makes the row `INVALID` with structured error codes. Invalid rows are **kept** (INV-15).
6. **Duplicate detection:**
   - `fingerprint = SHA-256(account_id | date | direction | amount | normalized_description)`
   - `occurrence_index` = the n-th occurrence of that fingerprint **within the file**, which preserves legitimate identical same-day transactions.
   - **EXACT** duplicate: a committed `import_row` in the same account with the same `(fingerprint, occurrence_index)`. Default decision is `EXCLUDE`.
   - **POSSIBLE** duplicate: same account, amount, and direction, date within ±3 days, and similar description (normalized token Jaccard ≥ 0.6), or a **manual expense** with the same amount and currency and a date within ±3 days. Flagged with a warning, default `INCLUDE`, so the user decides.
7. **Classification and categorization:** §13.6 and §17.4.
8. **Review (UI):** paginated table with filters (invalid, duplicates, unclassified, suggestion source). Bulk actions (category, classification, include or exclude). Each suggestion shows its **reason** (for example "Rule: description contains 'netflix' → Subscriptions" or "Previously categorized 4× as Software"). Totals per classification and currency are shown before confirmation.
9. **Commit** (worker, `import.commit`): one transaction that transitions the batch `IN_REVIEW → COMMITTING` with a conditional update, creates expenses for included `EXPENSE` and `REFUND` rows (unique `source_import_row_id`), stamps `committed_expense_id`, sets counts and `COMPLETED`, and writes the internal `import.committed` outbox event and an audit entry. Re-running is safe (INV-19). Default MVP limits (50,000 rows) keep a single transaction practical. Chunked commits are Deferred.
10. **History:** every batch with file metadata, mapping, counts, who and when, and per-row outcomes stays viewable. Admins can download the source file until the retention policy removes it.

### 17.4 Categorization order (deterministic first)

1. **User rules** (highest `priority` first, first match wins) → `source = RULE`, with rule ID and a human-readable reason.
2. **History**: the most frequent user-confirmed category for the same normalized payee or description in the last 12 months (≥ 2 occurrences, ≥ 70% agreement) → `source = HISTORY`.
3. **Optional AI** (only if INV-26 holds) → `source = AI`, with a sanitized, length-limited rationale. Rows are pre-filled but **visually distinct**. The review confirmation is the user's acceptance.
4. Otherwise `Uncategorized` (`source = NONE`).

Corrections offer "Always categorize transactions like this as …", which creates a `categorization_rule` (`created_from = CORRECTION`). The same engine provides suggestions for manually entered expenses.

### 17.5 Reprocessing and corrections

- **Change mapping** before commit: re-runs validation. Row decisions are preserved where the row's normalized values are unchanged.
- **Revert a committed batch** (P1): soft-deletes the batch's expenses. Expenses edited after commit need per-row confirmation. The batch becomes `REVERTED`, and its rows no longer count as committed for duplicate detection.
- **Re-importing a corrected file:** handled by duplicate detection (exact duplicates excluded by default).

### 17.6 Error reporting

Errors are reported at batch level (file problems) and row level, with codes such as `DATE_UNPARSEABLE`, `AMOUNT_UNPARSEABLE`, `AMOUNT_ZERO`, `BOTH_DEBIT_AND_CREDIT`, and `CURRENCY_MISMATCH`. Raw cell values are shown escaped. Logs record batch IDs and counts only, never row contents.

---

## 18. Background Job Architecture

### 18.1 Worker process

- Separate Node.js process (`worker` entrypoint) from the same codebase and Docker image.
- Boots config, logger, Prisma client (own pool), and pg-boss (own pool), then registers handlers from a **queue registry** (typed name → handler, payload Zod schema, options).
- pg-boss creates or migrates its `pgboss` schema on start. Only the worker runs pg-boss schema maintenance. The web process uses pg-boss only to **send** jobs (Verify the pg-boss 12 options that disable supervision and maintenance in producers).

### 18.2 Queues (planned)

| Queue | Trigger | Policy | Concurrency per worker | Retries |
|---|---|---|---|---|
| `import.parse` | upload | `singletonKey = batchId` | 2 | 2, backoff |
| `import.validate` | mapping saved | singleton per batch | 2 | 2 |
| `import.commit` | user confirmation | singleton per batch | 1 | 3 (idempotent) |
| `export.generate` | user request | standard | 2 | 2 |
| `outbox.dispatch` | schedule every 5 s plus post-commit nudge | singleton | 1 | next tick |
| `webhook.deliver` | dispatcher | `singletonKey = deliveryId` | 10 | custom schedule (§15.6) via re-enqueue |
| `email.send` | various | standard | 5 | 5, backoff |
| `invoice.overdue_scan` | hourly schedule, fan-out per workspace | singleton per workspace | 1 | 2 |
| `insights.recurring_detect` | after import commit (debounced per workspace) plus nightly | singleton per workspace | 1 | 2 |
| `ai.categorize` | import validation, when enabled | singleton per batch | 2 | 2, then fall back to no suggestion |
| `budget.materialize_periods` | monthly schedule plus on demand | singleton per workspace | 1 | 2 |
| `maintenance.cleanup` | daily schedule | singleton | 1 | 1 |

### 18.3 Job lifecycle

`created → active → completed`, or `active → failed → retry … → failed (final) → <queue>.dlq` (dead-letter queue).

- Payloads are **small and reference-based** (`{ workspaceId, batchId, actor }`). They never contain file contents or secrets.
- Every payload is validated with Zod at the start of the handler.
- `expireInSeconds` is set per queue (for example 15 minutes for import commit) so stuck jobs become retryable.

### 18.4 Idempotency

Handlers must be safe to execute more than once:

- State-machine guards: `UPDATE … SET status = 'COMMITTING' WHERE id = $1 AND status = 'IN_REVIEW'`, then check rows affected.
- Unique constraints (`source_import_row_id`, `webhook_delivery(event_id, endpoint_id)`).
- `singletonKey` to prevent concurrent duplicates.

### 18.5 Failure, dead letters, monitoring

- Final failures land in the per-queue dead-letter queue **and** are mirrored to a domain status so users see them in the UI. For example, a parse failure sets `import_batch.status = FAILED`, and a failed commit returns the batch to `IN_REVIEW` (the transaction rolled back, so nothing was created). Both carry a sanitized `error_summary`.
- Per-workspace "Background activity" view (P1) for imports, exports, and deliveries.
- Worker heartbeat: the worker updates `worker_heartbeat.last_seen_at` every 30 s. The readiness endpoint reports a stale worker (> 2 min) as degraded.

### 18.6 Authorization context in jobs

- User-initiated jobs carry `actor.userId`. At execution the handler re-loads membership and checks the required permission. If it no longer holds, the job ends **without side effects** with failure code `AUTHORIZATION_REVOKED`, which is shown on the related record.
- System jobs (overdue scan, recurring detection, maintenance) use `actor.type = "system"` scoped to **one workspace per job** (a scheduler job fans out per-workspace jobs).

### 18.7 Concurrency and graceful shutdown

- Concurrency limits per queue (above) and a global cap. The worker's DB pool is sized to total concurrency + 2.
- On `SIGTERM`: stop fetching jobs, wait up to 30 s for active jobs (Provisional), stop pg-boss gracefully, and close the Prisma client. Unfinished jobs are retried after expiry, which is safe because handlers are idempotent.

---

## 19. File Storage Architecture

### 19.1 Storage adapter

```ts
interface StorageAdapter {
  put(key: string, stream: Readable, meta: { contentType: string; size: number }): Promise<void>;
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
```

- **Local driver** (MVP, Approved): root `STORAGE_LOCAL_PATH` (must be a persistent volume). Keys are generated server-side: `ws/{workspaceId}/{purpose}/{yyyy}/{mm}/{fileId}`. User-supplied filenames are **never** used in paths (path-traversal prevention). Writes go to a temporary file on the same volume, then fsync and atomic rename.
- **S3-compatible driver** (Deferred, P2): same interface. Downloads stay proxied through the app by default so authorization remains server-side. Short-lived presigned URLs are an optional later optimization.
- Startup check: the storage path exists, is writable, and is not inside the build output or the OS temp directory. Otherwise the process refuses to start with a clear error.

### 19.2 File validation

| Purpose | Allowed types (sniffed, not trusted by extension) | Max size (Provisional) |
|---|---|---|
| Logo | PNG, JPEG (re-encoded server-side, metadata stripped, max 2000×2000 px). **SVG rejected** (script risk). | 2 MB |
| Expense receipt | PDF, PNG, JPEG, WEBP (images re-encoded with EXIF stripped, P1) | 10 MB |
| Statement import | CSV/TSV text, XLSX | 10 MB |
| Generated export or PDF | produced by the app | n/a |

### 19.3 Access authorization

- Downloads go through an authorized route handler, which resolves `file_object` by `(workspace_id, id)` and checks permission for the linked entity.
- Response headers: `Content-Disposition: attachment` (inline only for images and PDFs in authorized previews), the correct `Content-Type`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`.
- User files are never served from `public/`.

### 19.4 Lifecycle

- Content is immutable. Replacement creates a new `file_object`.
- Reference-checked deletion: a logo referenced by an issued invoice snapshot is never deleted while that invoice exists.
- `maintenance.cleanup` removes orphaned uploads (never linked within 24 h), expired export files (7 days), and source statements past the workspace retention setting.

---

## 20. AI Architecture

### 20.1 Position

AI is an **optional assistant**. Planned features: expense category suggestions (P1). Possible later: merchant name cleanup, receipt field extraction, natural-language spending summaries (all P2). The deterministic system (§13, §17.4) is complete without AI.

### 20.2 Provider abstraction

```ts
interface AiProvider {
  readonly id: "openai_compatible" | "anthropic";
  classify<T>(req: {
    task: "expense_category";
    promptVersion: string;                       // fixed, versioned template
    items: ReadonlyArray<{ ref: string; text: string; direction: "DEBIT" | "CREDIT"; amount: string; currency: string }>;
    allowedLabels: ReadonlyArray<{ id: string; name: string }>;
    schema: ZodType<T>;                          // expected structured output
  }): Promise<{ result: T; usage?: { inputTokens?: number; outputTokens?: number } }>;
}
```

- **`openai_compatible`**: any endpoint implementing the OpenAI-style chat completions API, including self-hosted local model servers (the most private option). The configurable `base_url` passes through the SSRF policy, and private hosts require the operator allowlist (§22.5).
- **`anthropic`**: Anthropic Messages API.
- More providers are added as adapters behind the same interface.

### 20.3 Configuration and disclosure

- Instance switch: `AI_FEATURES_ENABLED` (default `false`). When false, AI settings are hidden and no AI code path runs.
- Workspace: an Owner or Admin configures the provider, model, and API key (encrypted), enables specific features, and **accepts a disclosure** that lists exactly what is sent (transaction descriptions, amount, direction, currency, and the workspace's category names) and to which provider. All members can see that AI is enabled and which provider is used.
- Never sent: customer data, invoices, financial account names or numbers, attachments, user identities, workspace names.

### 20.4 Execution and validation

- Server-side only (worker job `ai.categorize`). Keys never reach the browser.
- Data minimization: descriptions are truncated to 200 characters, and digit runs of 6 or more are masked before sending.
- Output is parsed against a Zod schema: `{ items: [{ ref, categoryId | null, confidence: "low" | "medium" | "high", rationale (≤ 140 chars) }] }`. An unknown `ref`, or a `categoryId` outside the allowed list, is discarded. Malformed output is treated as no suggestion.
- Timeouts (30 s), batch size (≤ 50 items), and a per-workspace daily item cap (Provisional) bound cost.
- Provider errors never fail an import. Rows simply lack AI suggestions, and a non-blocking notice is shown.
- `ai_usage_log` records metadata only, never prompt or response content.

### 20.5 Prompt-injection posture

Transaction descriptions are untrusted (anyone can set a merchant descriptor). Mitigations:

1. Descriptions are passed as **data** in structured fields. The system prompt states that item text is data, not instructions.
2. **Output is constrained** to an allow-listed category ID per item. No tool or function calling, no URL fetching, no SQL or command generation.
3. The rationale is rendered as escaped plain text and length-limited.
4. The worst case of a successful injection is a wrong *suggestion*, which a human reviews before commit (INV-27).

---

## 21. Authentication and Authorization

### 21.1 Better Auth configuration (Verify exact option names)

| Capability | Approach |
|---|---|
| Email and password | Enabled. Hashing by Better Auth. Minimum length 12 (Provisional). Breached or common password check (P1). |
| Email verification | Required when SMTP is configured. Without SMTP, verification is impossible, so the default `invite_only` registration policy limits accounts to the bootstrap user and invited users. The UI shows a persistent "email not configured" notice to Owners and Admins. |
| Password reset | Email link via Better Auth's reset flow. Tokens are single-use and short-lived (≤ 1 h). All sessions are revoked on reset. Without SMTP: an operator command-line reset (planned, **not yet implemented**). |
| Sessions | Database sessions. HttpOnly, `Secure` (when `APP_URL` is https), `SameSite=Lax` cookies. Default lifetime 7 days with sliding refresh (Provisional). Users can list and revoke their sessions. |
| OAuth (optional) | GitHub and Google through env-configured client credentials. Callback URLs derive from `APP_URL`. Account linking only for verified emails. |
| Rate limiting | Better Auth limiter with database storage (§14.7). |
| CSRF and origins | Better Auth trusted-origin checks (`APP_URL` plus `TRUSTED_ORIGINS`). Next.js Server Action origin checks. Same-origin requirement on cookie-authenticated REST (§14.9). |
| Registration policy | `REGISTRATION_MODE`: `invite_only` (default: the first user may register to bootstrap the instance, after which only invitation acceptance creates accounts), `open`, or `closed`. |
| Two-factor authentication | Better Auth two-factor plugin (TOTP): **P1**. |

### 21.2 Organization plugin as workspaces

- Workspace = Better Auth organization. A personal workspace is auto-created after registration (`metadata.kind = "personal"`). Users can create business workspaces.
- Workspace switching is URL-driven (`/w/[slug]`). The session's active organization is used only as the default redirect target after sign-in (ADR-010).
- Invitations: the organization plugin's invitation flow with **48 h expiry** (Provisional) and single use (accepted invitations cannot be reused). Acceptance requires a signed-in user whose **verified** email matches the invitation email. Without SMTP, registering through the invitation link with the invited email is accepted. This weaker binding is documented as residual risk T19. Admins can revoke pending invitations. An invitation for a role above the inviter's is rejected (INV-24).

### 21.3 Roles and permissions

Roles: `owner`, `admin`, `member` (Better Auth organization defaults) plus a custom `viewer` role defined through the plugin's access-control mechanism (Verify API: `createAccessControl`, `newRole`).

**Permission catalog** (single source in `platform/authz/permissions.ts`, also used to configure Better Auth access control so both agree):

| Permission | Owner | Admin | Member | Viewer |
|---|:-:|:-:|:-:|:-:|
| `workspace.read` (view all workspace financial data) | ✓ | ✓ | ✓ | ✓ |
| `workspace.settings.update` (timezone, default currency, rounding) | ✓ | ✓ | — | — |
| `workspace.delete`, `workspace.transfer_ownership` | ✓ | — | — | — |
| `members.invite`, `members.update_role`, `members.remove` (non-owners) | ✓ | ✓ | — | — |
| `members.manage_owners` | ✓ | — | — | — |
| `business_profile.update` | ✓ | ✓ | — | — |
| `numbering.configure`, `taxes.configure` | ✓ | ✓ | — | — |
| `customers.write` (create, update, archive) | ✓ | ✓ | ✓ | — |
| `customers.delete` (unreferenced only) | ✓ | ✓ | — | — |
| `invoices.write_draft` (create, edit, delete drafts) | ✓ | ✓ | ✓ | — |
| `invoices.issue` | ✓ | ✓ | ✓ | — |
| `invoices.void`, `invoices.edit_due_date` | ✓ | ✓ | — | — |
| `payments.record` (including allocations) | ✓ | ✓ | ✓ | — |
| `payments.void` (reverses allocations) | ✓ | ✓ | — | — |
| `expenses.write` | ✓ | ✓ | ✓ | — |
| `categories.manage`, `rules.manage`, `accounts.manage` | ✓ | ✓ | ✓ | — |
| `imports.run` (upload, map, review, commit) | ✓ | ✓ | ✓ | — |
| `imports.revert`, `imports.download_source` | ✓ | ✓ | — | — |
| `budgets.manage` | ✓ | ✓ | ✓ | — |
| `exports.run` (Excel and CSV views) | ✓ | ✓ | ✓ | ✓ |
| `data_export.full` (complete workspace archive) | ✓ | ✓ | — | — |
| `integrations.manage` | ✓ | ✓ | — | — |
| `ai.configure` (provider, key, disclosure) | ✓ | ✓ | — | — |
| `audit.read` | ✓ | ✓ | — | — |

Policies beyond role checks (object-level rules in `platform/authz/policies/*`):

- `canChangeRole(actor, target, newRole)` enforces INV-22 and INV-24.
- `canVoidInvoice` additionally requires zero active allocations.
- API-credential actors are limited to the **intersection** of their scopes and the `member` role's permissions. An integration key never exceeds Member and never holds `invoices.issue` or `invoices.void` in the MVP.

### 21.4 Audited administrative operations

Role change, member removal, invitation create/revoke/accept, ownership transfer, workspace deletion request/cancel, workspace settings changes, numbering and tax changes, integration create/revoke/key rotation, AI enable/disable and disclosure acceptance, full data export, import commit and revert, invoice issue and void, payment record and void, due-date edits.

---

## 22. Security Architecture and Threat Model

### 22.1 Assets

| Asset | Sensitivity |
|---|---|
| Financial records (invoices, payments, expenses, bank statement rows) | High |
| Customer PII (names, emails, addresses, tax IDs) | High |
| Credentials: password hashes, sessions, API keys, webhook secrets, AI keys, OAuth tokens | Critical |
| `APP_ENCRYPTION_KEY`, `BETTER_AUTH_SECRET`, `DATABASE_URL` | Critical |
| Uploaded files (statements, receipts, logos) | High |
| Invoice number integrity and audit trail | High (integrity) |
| Instance availability | Medium |

### 22.2 Threat actors

1. Unauthenticated internet attacker.
2. Authenticated user of another workspace (tenant-hopping).
3. Malicious or over-curious workspace member (privilege escalation).
4. Author of a crafted file (CSV, XLSX, receipt).
5. Author of a malicious transaction descriptor (stored XSS, prompt injection).
6. Compromised or malicious integration peer.
7. Compromised dependency (supply chain).
8. Operator mistakes (exposed database, missing TLS, lost backups, leaked `.env`).

### 22.3 Entry points

Web UI and Server Actions. `/api/auth/*`. `/api/v1/*`. File uploads. Invitation links. OAuth callbacks. Outbound connections (webhooks, AI, SMTP). Worker job payloads (read from the database). Environment configuration.

### 22.4 Threat table

| # | Threat | Severity | Mitigations | Residual risk |
|---|---|---|---|---|
| T1 | IDOR or cross-workspace access by changing IDs | Critical | §12 layers 1–4, 404 semantics, registry-driven isolation test matrix | A new endpoint added without the guard. Mitigated by the test matrix and review checklist. |
| T2 | Privilege escalation (self-promotion, admin→owner, invite above own role) | High | INV-22/24 policies, server-side checks, audit | Policy bugs. Dedicated tests. |
| T3 | Credential stuffing or brute force | High | DB-backed auth rate limits, generic error messages, 2FA (P1), breached-password check (P1) | Distributed attacks. Operators may add reverse-proxy limits. |
| T4 | Session theft | High | HttpOnly/Secure/SameSite cookies, strict CSP with nonces, HTTPS in production, session revocation | Operator running without TLS. The app logs a startup warning when `APP_URL` is http on a non-localhost host. |
| T5 | CSRF | Medium | SameSite=Lax, Better Auth origin checks, Server Action origin checks, same-origin rule for cookie-authenticated REST | Misconfigured `TRUSTED_ORIGINS`. |
| T6 | Stored XSS via descriptions, customer fields, notes, AI rationale | High | React escaping, `dangerouslySetInnerHTML` banned by lint, CSP, PDFs rendered from structured data | — |
| T7 | SQL injection | High | Prisma parameterization. Raw SQL only through parameterized tagged templates. Unsafe raw query APIs banned by lint. | — |
| T8 | Malicious upload (zip bomb, oversize, polyglot, macro, formulas) | High | Size limits, magic-byte checks, XLSX archive caps, macro formats rejected, formulas never evaluated, string-only cells, processing in the worker | Parser library vulnerabilities. Pinning and auditing. |
| T9 | Path traversal through filenames | High | Server-generated storage keys. Sanitized display names only. | — |
| T10 | SSRF via webhook URL, AI base URL, peer base URL | High | `SafeOutboundHttp` (§22.5) | Operator-allowlisted private hosts are reachable by design. |
| T11 | Webhook spoofing or replay toward peers | Medium | HMAC-SHA256, timestamp tolerance, event-ID de-duplication guidance | A peer that skips verification. |
| T12 | API key leakage | High | Shown once, hashed at rest, prefix display, scopes capped at Member, revocation, `last_used_at`, optional expiry | Insecure storage by the peer operator. |
| T13 | Secrets or financial data in logs or errors | High | pino redaction, sanitized Problem Details, no stack traces to clients, no row contents in logs | — |
| T14 | Financial integrity (double payment, over-allocation, number collision, editing issued invoices) | High | INV-05…17 and INV-28, transactions, row locks, unique constraints, constraint triggers, snapshot hash, audit | Direct database tampering by an operator (out of scope). The snapshot hash detects accidental edits. |
| T15 | AI prompt injection or data leakage | Medium | §20.4–20.5, minimization, opt-in disclosure | Provider's own data handling, disclosed to users. |
| T16 | Supply-chain compromise | High | Lockfile, `npm ci`, CI audit, reviewed dependency updates, minimal dependencies, release SBOM (P1) | Zero-day in a dependency. |
| T17 | Resource exhaustion (huge imports, exports, PDF rendering) | Medium | Limits, jobs with concurrency caps, rate limits, timeouts | Single-instance capacity. |
| T18 | Proxy/middleware authorization bypass | High | `proxy.ts` never authorizes. Every handler re-checks. | — |
| T19 | Invitation link misuse (forwarded link) | Medium | 48 h expiry, single use, verified-email binding when SMTP exists, revocation | Weaker binding without SMTP. Documented. |
| T20 | Backup theft | High | Documented: encrypt backups, restrict access, store `APP_ENCRYPTION_KEY` separately from database backups | Operator practice. |

### 22.5 SSRF defense: `SafeOutboundHttp`

All server-initiated HTTP (webhooks, AI, peer checks) must use this client:

1. Scheme `https` is required. `http` is allowed only for hosts in `OUTBOUND_ALLOWED_PRIVATE_HOSTS`.
2. Resolve DNS and reject loopback, private (RFC 1918), CGNAT (100.64.0.0/10), link-local (169.254.0.0/16 and fe80::/10), unique-local IPv6 (fc00::/7), multicast, and unspecified addresses, **unless** the host is explicitly allow-listed by the operator (needed for Docker-network peers such as `http://agency-os:3000`). Cloud metadata addresses (for example 169.254.169.254) are always blocked, even if allow-listed.
3. Connect to the **validated resolved IP** (pinning) to defeat DNS rebinding, with SNI and Host taken from the original hostname.
4. Redirects are **not followed** for webhooks. Other uses re-validate each hop, with a maximum of 3.
5. Timeouts: connect 5 s, total 10 s (webhooks) or 30 s (AI). Response body cap: 64 KB (webhooks), 1 MB (AI).
6. Default port 443. Other ports only for allow-listed hosts.

### 22.6 Spreadsheet formula injection (exports)

Any **text** cell whose value begins with `=`, `+`, `-`, `@`, tab (0x09), or carriage return (0x0D) is prefixed with a single quote in CSV and written as an explicit string-typed cell in XLSX. Amounts are written as numeric cells, so negative numbers are unaffected.

### 22.7 HTTP security headers

Set in `proxy.ts` (per-request nonce) and the Next.js config:

- `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'nonce-{n}' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'`. `'unsafe-inline'` for styles is expected to be required by Radix inline style attributes. Verify whether it can be tightened.
- `Strict-Transport-Security` (when https), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`.
- No external fonts, scripts, or CDNs at runtime. Fonts are self-hosted, so pages make no third-party requests.

### 22.8 Secrets handling

- Secrets come from environment variables (with `*_FILE` variants for Docker secrets, Provisional). They are validated with Zod at startup, and the process refuses to start if they are missing or too short (for example `BETTER_AUTH_SECRET` < 32 bytes of entropy).
- `APP_ENCRYPTION_KEY`: 32 random bytes, base64. Used for AES-256-GCM with a random 96-bit IV per value. Ciphertext format `v1:{keyId}:{iv}:{ciphertext}:{tag}`. Key rotation tooling is an open question (§32).
- Production database roles should not be superusers (documented guidance). The optional two-role setup separates migration DDL from runtime DML.
- `.env` files are never committed. A future `.env.example` will contain placeholders only.

### 22.9 Dependency auditing

CI (once it exists) runs a high-severity `npm audit` gate with a documented exception process, lockfile integrity checks, and a license allow-list check (Provisional). Release images are scanned (P1).

---

## 23. Privacy and Data Governance

### 23.1 Principles

- **The operator and workspace own the data.** Finance OS never transmits data to the original developers. There is **no telemetry, no analytics beacons, no update pings, and no remote error reporting** by default (Approved).
- Outbound data flows exist only when explicitly configured: SMTP (emails), OAuth providers (sign-in), AI provider (opt-in per workspace), and integration webhooks (opt-in per connection).

### 23.2 External data transfers

| Destination | What leaves | When |
|---|---|---|
| SMTP server | Recipient email, email content (verification links, invitations, optional invoice emails P1, notifications) | Only if SMTP is configured |
| OAuth provider | Redirect-based sign-in. The provider learns that the user signs in to this instance. | Only if enabled |
| AI provider | Minimized transaction descriptions, amounts, direction, currency, category names (§20.3) | Only after workspace opt-in and disclosure |
| Integration peer (Agency OS) | Invoice and payment summaries for linked customers (§16.3) | Only after connection setup |

### 23.3 Data export (user-controlled)

- View-level Excel and CSV exports (`exports.run`).
- **Full workspace export** (`data_export.full`, Owner and Admin): a ZIP containing JSON (one file per entity type, documented schema with a version), CSV equivalents, and the stored files (logos, receipts, source statements) with a manifest. Generated by a job and available for 7 days. Audited. (P1)

### 23.4 Deletion

| Action | Behavior |
|---|---|
| Delete expense | Soft delete, restorable for 30 days, then purged (attachments too, if unreferenced). |
| Remove member | Access revoked immediately. Their authored records remain (attribution retained as user ID plus a cached display name). |
| Delete user account | Allowed only if the user is not the last owner of any workspace. Removes identity, sessions, and memberships. Workspace records keep attribution as "Deleted user". |
| Delete workspace | Owner only. Requires typed confirmation. 7-day grace period (Provisional), during which the workspace is read-only and the deletion can be cancelled. Then a hard delete cascades all workspace rows and the job deletes all workspace files. Audit events for the workspace are deleted with it, and an instance-level log line (no financial content) records the deletion. |
| Backups | Deleted data persists in existing backups until they rotate. This is documented to operators. |

### 23.5 Retention

| Data | Default retention |
|---|---|
| Financial records | Life of the workspace. Users are responsible for jurisdictional retention obligations. |
| Import source files | Life of the batch. Workspace setting to auto-delete N days after commit (P1). |
| Audit events | Life of the workspace (configurable P2). |
| Webhook deliveries and outbox | 30 days |
| AI usage logs | 90 days |
| Application logs | Operator-controlled (stdout). Recommended ≤ 30 days. |
| Sessions | Expired sessions purged daily. |

### 23.6 Logging hygiene

Logs contain IDs, request IDs, event types, counts, durations, and error codes. They **never** contain amounts, descriptions, customer details, file contents, tokens, passwords, API keys, cookies, or AI prompts. pino `redact` paths cover headers (`authorization`, `cookie`, `set-cookie`) and known secret fields. A unit test asserts redaction.

### 23.7 Compliance statement

Finance OS makes **no** regulatory compliance claims (GDPR, SOC 2, HIPAA, PCI DSS, or local e-invoicing and tax laws). Its design (self-hosting, export, deletion, minimization) can support operators' own compliance efforts. Responsibility rests with the operator.

---

## 24. Error Handling

### 24.1 Error taxonomy

| Class | Examples | User-facing behavior | Logged as |
|---|---|---|---|
| `ValidationError` | Zod failures, malformed money strings | Field-level messages, 400 / 422 | `info` |
| `AuthenticationError` | No or expired session, bad API key | Redirect to sign-in / 401 | `info` (rate-limited) |
| `AuthorizationError` | Missing permission | "You don't have permission…" / 403 | `warn` with actor, permission |
| `NotFoundError` | Missing or foreign-workspace resource | 404 | `info` |
| `ConflictError` | Version mismatch, already issued, idempotency mismatch | Explain and offer reload / 409 | `info` |
| `DomainRuleError` | Over-allocation, void with allocations, due date before invoice date | Specific explanation / 422 | `info` |
| `ExternalProviderError` | SMTP, AI, or webhook endpoint failure | Non-blocking notice, retry status | `warn` with provider, sanitized code |
| `DatabaseError` | Connection loss, deadlock after retries, constraint violation not mapped | Generic "temporarily unavailable" / 503 or 500 | `error` |
| `JobError` | Handler failure | Status on the related record (import FAILED, delivery DEAD) | `error` with job ID |
| `UnexpectedError` | Bugs | Generic message plus request ID / 500 | `error` with stack (server logs only) |

### 24.2 Rules

1. Application services return typed results or throw typed errors. A single mapper converts them to Problem Details (API) or form-state errors (Server Actions).
2. Unique-constraint violations are mapped to domain conflicts (for example duplicate invoice number becomes `INVOICE_NUMBER_CONFLICT`, which is retried once by re-reading the counter, and should never happen under correct locking).
3. **Never** send stack traces, SQL, internal paths, or secrets to clients. Every 5xx response includes the `requestId` so users can report it.
4. Next.js `error.tsx` boundaries per route segment show friendly recovery UI. `not-found.tsx` is used for 404s, including foreign-workspace access.
5. Errors inside financial transactions always roll back the whole transaction. There are no partial financial writes.

---

## 25. Observability

| Concern | Approach |
|---|---|
| Structured logging | pino JSON to stdout (web and worker). Fields: `time`, `level`, `msg`, `service` (`web` or `worker`), `requestId`, `workspaceId` (where safe), `userId` (ID only), `jobId`, `queue`, `durationMs`, `errorCode`. Pretty printing only in development. |
| Correlation | `proxy.ts` assigns `x-request-id` (or accepts a valid inbound one from a trusted proxy). It propagates through `AsyncLocalStorage` into services and repository logs, into job payloads (`correlationId`), and into outbox events (`causationId`). |
| Worker logs | Job start and finish with duration, attempt number, and outcome. |
| Import logs | Batch lifecycle transitions and counts (no row data). |
| Integration logs | Per-delivery attempt records in `webhook_delivery` (status code, duration, sanitized error), visible to Admins in the UI. Inbound API calls log credential prefix, route, status, and duration. |
| Audit events | §11.7 `audit_event`, visible to Owners and Admins in-app with filters. |
| Health checks | `GET /api/health/live`: process up, no dependencies. `GET /api/health/ready`: DB reachable (`SELECT 1` with a 2 s timeout), migrations up to date, storage writable, worker heartbeat fresh (reported as `degraded`, not failed, so the web UI stays available). Responses contain no sensitive detail. |
| Metrics | **Deferred (P2):** optional Prometheus-format endpoint protected by a token, or an OpenTelemetry exporter that the operator enables. Off by default, and never sends to a third party unless the operator configures it. |

---

## 26. Performance and Scalability

### 26.1 Expected scale (design envelope, Provisional)

Per workspace: ≤ 10,000 customers, ≤ 50,000 invoices, ≤ 500,000 expenses or imported rows, ≤ 50 members. Per instance: ≤ 500 workspaces. The design should stay responsive (p95 page server time ≤ 500 ms for list pages at these volumes, measured on a modest 2 vCPU / 4 GB host). These are **targets to validate**, not guarantees.

### 26.2 Techniques

- **Pagination:** keyset everywhere (§11.9). No unbounded queries. Exports stream through jobs.
- **Indexing:** §11.8. Every query path is reviewed with `EXPLAIN` for list and aggregate endpoints before release.
- **Aggregates:** dashboard sums use indexed SQL aggregates (`GROUP BY currency`). If they prove slow, introduce **per-month summary tables** maintained transactionally (Deferred until measured).
- **Invoice balances:** computed with an aggregate over active allocations (indexed, partial index on `reversed_at IS NULL`). A denormalized `amount_paid` cache column may be added later, maintained in the allocation transaction, with a consistency check job (Deferred).
- **Background processing** for imports, exports, AI, webhooks, and email.
- **File handling:** streaming uploads and downloads. Never buffer large files in memory on the web process.
- **Large imports:** worker parses in streaming fashion where possible. Batch inserts for `import_row` (chunks of 1,000).

### 26.3 Database connection management

- `pg` pool per process through the Prisma adapter. Defaults (Provisional): web `max = 10`, worker `max = 10`, pg-boss `max = 5`. The sum must stay below PostgreSQL `max_connections` (default 100) with headroom.
- Connection timeout is set explicitly (5 s), because the `pg` default is unlimited.
- An external pooler (PgBouncer in transaction mode) is **not required**. If used, verify Prisma 7 and pg-boss compatibility (pg-boss relies on session-level features such as advisory locks), and keep the worker on a direct connection.

### 26.4 Caching

- **No cross-request caching of tenant data** in the MVP. Next.js Cache Components and `"use cache"` are not used for workspace data. Per-request memoization (`React.cache`) is allowed.
- Static assets are cached normally. Reference data (currencies) is cached in-process.

### 26.5 Concurrency

- Optimistic locking (`version` column) on drafts, customers, settings, and budgets. A mismatch returns 409 with a reload prompt.
- Pessimistic row locks for numbering and allocations (§11.11).

### 26.6 Growth limitations (documented)

- One PostgreSQL primary is the scaling ceiling. Read replicas are not used (Deferred).
- PDF rendering is CPU-bound in-process. At high volume, move bulk PDF generation to the worker (single-invoice download remains synchronous).

### 26.7 Horizontal deployment considerations

The web process is stateless (sessions in the database, files on shared storage), so multiple web instances are possible **if**:

1. The file storage is shared (network volume or the future S3 driver).
2. API rate limiting uses the database-backed limiter.
3. Better Auth rate limiting uses database storage.
4. All instances share `BETTER_AUTH_SECRET` and `APP_ENCRYPTION_KEY`.
5. Exactly one migrate job runs per deploy.

Multiple workers are supported by pg-boss (`SKIP LOCKED`). Singleton queues and keys prevent duplicate processing.

---

## 27. Backup and Disaster Recovery

> Operational procedures below describe **intended** guidance. Scripts do not exist yet.

| Topic | Approach |
|---|---|
| Database backups | Logical: `pg_dump` custom format (`-Fc`) daily, retained 7 daily, 4 weekly, 12 monthly (operator policy, suggested). Advanced operators may use physical backups with WAL archiving (for example pgBackRest) for point-in-time recovery. |
| File backups | Snapshot or rsync the storage volume after the database dump. **Order matters**: back up the DB first, then files. Files are immutable and content-addressed by ID, so files newer than the dump are harmless. Files missing because they were taken before the dump are what must be avoided. |
| What must be backed up together | Database dump, file volume, and a **separate, secured copy** of `APP_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET`. Without `APP_ENCRYPTION_KEY`, encrypted secrets (webhook, AI keys) are unrecoverable, although financial data remains readable. |
| Encryption | Backups contain sensitive financial data and **should be encrypted at rest** (for example age or GPG, or encrypted object storage). Keep keys separate from backups. |
| Restore procedure (planned) | 1) Provision PostgreSQL 18 and an empty database. 2) `pg_restore` the dump. 3) Restore the file volume. 4) Set identical secrets. 5) Deploy the **same application version** as the backup (or newer, which then runs migrations forward). 6) Start the app and worker and verify `/api/health/ready`. 7) Spot-check invoices, attachments, and totals. |
| Backup verification | Operators should test-restore monthly into a scratch environment. A future admin command will verify invoice snapshot hashes and allocation invariants after restore (P2). |
| Recovery objectives | **Provisional** suggestions for operators: RPO ≤ 24 h with daily dumps (≤ 5 min with WAL archiving), RTO ≤ 4 h. These are not guarantees. |
| Migration rollback | Take a backup immediately before every upgrade (documented as mandatory). Rollback = restore that backup plus the previous version (§30). |
| Failure scenarios | DB unavailable: web returns 503 and the worker pauses and retries. Disk full: uploads fail with a clear error, readiness degraded. Worker down: UI works, but imports, exports, and webhooks queue up and the readiness endpoint reports degraded. Corrupted volume: restore files from backup, and invoices referencing missing logos still render (logo omitted, with a warning). |

---

## 28. Deployment Architecture

> **No Dockerfile, Compose file, or scripts exist yet.** This describes the intended design.

### 28.1 Docker Compose (planned)

| Service | Image | Command | Depends on | Volumes | Health check |
|---|---|---|---|---|---|
| `db` | `postgres:18` (pinned minor) | default | — | `pgdata:/var/lib/postgresql` (**PostgreSQL 18 image volume path**, since PGDATA defaults to `/var/lib/postgresql/18/docker`) | `pg_isready` |
| `migrate` | `finance-os` app image | `prisma migrate deploy` (one-shot) | `db` healthy | — | exits 0 |
| `app` | `finance-os` app image | Next.js standalone server | `migrate` completed successfully | `appdata:/data` (`STORAGE_LOCAL_PATH=/data/files`) | `/api/health/live` |
| `worker` | `finance-os` app image | worker entrypoint | `migrate` completed successfully | `appdata:/data` | heartbeat (process-level check) |

- **Networks:** one internal network. Only `app` publishes a port (bound to `127.0.0.1` by default, Provisional) for a reverse proxy. The database is not exposed.
- **TLS:** terminated by an operator-provided reverse proxy (Caddy, Traefik, nginx). Not bundled in the MVP, though an example may be documented later.
- **Configuration:** `.env` file referenced by Compose (never committed). Secrets generated by the operator (§README).
- **Image:** multi-stage build on a Node.js 24 base (Debian slim, Provisional, for native-module compatibility). Runs as a non-root user with a read-only root filesystem, plus writable `/data` and a tmpfs for `/tmp`.
- **Upgrade procedure:** 1) back up, 2) pull the new pinned image tag, 3) `docker compose up -d` (migrate runs first), 4) verify readiness, 5) read the release notes for manual steps.
- **Existing PostgreSQL ≤ 17 volumes** cannot be mounted into the 18 image directly. A major-version upgrade requires dump and restore (or `pg_upgrade`). This is documented in the upgrade guide.

### 28.2 Native installation (planned)

Prerequisites: Node.js 24 LTS, npm, PostgreSQL 18 (a database plus a non-superuser role with rights on `public` and the ability to create the `pgboss` schema), a persistent directory for files, and a process manager (systemd or similar).

Flow (commands to be finalized and verified once implemented):

1. Obtain a release (tag) of the repository.
2. Install dependencies with the lockfile.
3. Configure environment variables (§README Configuration).
4. Generate the Prisma client and build the Next.js application.
5. Apply migrations (`prisma migrate deploy` equivalent npm script).
6. Start the web server process.
7. Start the worker process.
8. Configure the reverse proxy and TLS.
9. Configure backups (§27).

---

## 29. Testing Architecture

### 29.1 Test layers

| Layer | Tooling | Scope | Requirements |
|---|---|---|---|
| Unit | Vitest | Pure domain: money, `calculateInvoice`, discount allocation, rounding modes per currency exponent (0, 2, 3), status derivation (including time-zone boundaries), numbering format, import normalization (dates, amounts, separators, encodings), duplicate fingerprints, categorization rules, budget math, recurring detector, formula-injection sanitizer, log redaction | ≥ 95% branch coverage target for `modules/*/domain` (target, not yet measured). **Property-based tests** (fast-check, Provisional) for INV-06, INV-13, and INV-14 and allocation sums. |
| Integration (database) | Vitest + real PostgreSQL 18 (Docker service in CI, or Testcontainers, Provisional) | Repositories, transactions, constraints, triggers, row locking, migrations from empty, composite FKs | Each test runs in an isolated schema or transaction. |
| Concurrency | Integration harness | Parallel issue of N invoices gives N distinct gap-free numbers. Parallel payment allocations never exceed the balance. Double-submitted idempotency keys give one payment. Concurrent draft edits give a 409. | Must run in CI on every PR. |
| Authorization | Integration | Role × permission matrix for every use case, INV-22 and INV-24 | Generated from the permission catalog. |
| Workspace isolation | Integration + API | §12.5 matrix, generated from a resource registry | **Release-blocking.** |
| API | Vitest against route handlers | Schemas, Problem Details, pagination, idempotency, rate limits, OpenAPI snapshot diff | |
| UI component | React Testing Library | Invoice editor (live totals, line add/remove/reorder), import mapping UI, money inputs (locale), empty, loading, and error states, accessibility assertions | |
| End-to-end | Playwright | Critical journeys (below), plus axe accessibility scans on key pages | Runs against a production build with a seeded database. |
| Import corpus | Vitest | A synthetic corpus of bank-statement variations (delimiters, encodings, preambles, separate debit/credit, signed amounts, parentheses negatives, `dd/mm` vs `mm/dd`, malformed rows, zip bomb, XLSM rejection) | Synthetic data only. **Never commit real statements.** |
| Security | Vitest + Playwright + CI tools | SSRF guard (private IPs, rebinding, redirects), upload validation, CSP header presence, cookie flags, XSS payloads in descriptions rendered inert, formula-injection exports, secrets absent from logs, dependency audit | |
| Regression | All layers | Every fixed bug gets a test that references the issue. | |

### 29.2 Critical user journeys (E2E, must always pass)

1. Register (bootstrap), create a business workspace, and complete the business profile.
2. Invite a member, accept the invitation, and verify the role restrictions (Viewer cannot create).
3. Create a customer, draft an invoice with multiple lines, a discount, and two tax rates. Live preview totals equal saved totals equal PDF totals.
4. Issue the invoice and see the number `INV-YYYY-001`. Issued financial fields are locked.
5. Record a partial payment (40%), then a second (30%): status is Partially paid with the correct balance. Attempt over-allocation and see it rejected. Pay the rest: status Paid.
6. An invoice past its due date shows as Overdue (time-controlled test clock).
7. Void flow: void is blocked while allocations exist. Void the payment, then void the invoice. The number is not reused on the next issue.
8. Import a CSV bank statement: map columns, resolve an ambiguous date format, review duplicates, classify a transfer and a refund, correct a category and create a rule, then commit. Expenses appear and budgets update.
9. Re-import the same file: exact duplicates are excluded by default.
10. Create a monthly category budget and see spent, remaining, and percent used (refund reduces spend, transfer excluded).
11. Export the expenses view to XLSX: amounts are numeric with correct precision, and formula-like descriptions are escaped.
12. Cross-workspace access attempt by URL manipulation returns not-found.

### 29.3 Test data and environment rules

- Tests never call real external services (SMTP via a local capture server, AI via a fake provider, webhooks via a local receiver).
- Time is injectable (`Clock` interface). Tests can set "today" in any time zone.
- CI runs on Node.js 24 and PostgreSQL 18.

---

## 30. Migration and Upgrade Strategy

### 30.1 Rules

1. **Every schema change ships as a Prisma migration**, committed and reviewed. `prisma db push` is never used outside throwaway local experiments.
2. **Forward-only in production.** No down-migrations are run automatically. Rollback means restoring the pre-upgrade backup (§27).
3. **Non-destructive by default:** use **expand → migrate → contract** across at least two releases for renames, type changes, and column removals:
   - Release N: add the new column or table and write both (or backfill via a job).
   - Release N+1: read the new one, stop writing the old one.
   - Release N+2: drop the old one (called out in release notes).
4. Large backfills run as idempotent jobs, not inside the migration transaction.
5. Migrations that rewrite large tables or take long locks must be flagged in review and in release notes, with expected duration.
6. Hand-written SQL (constraints, triggers) lives inside Prisma migration files, with comments citing invariant IDs.
7. The `migrate` step runs **before** new app and worker processes start (Compose dependency, §28.1). Old processes must tolerate the new schema during rolling restarts, which the expand/contract discipline guarantees.
8. Every migration is tested in CI: apply all migrations from empty, then apply them to a seeded snapshot of the previous release (upgrade test, once releases exist).
9. Reference data changes (for example ISO 4217 updates) are delivered as migrations.

### 30.2 Versioning and release notes

- Semantic versioning for the application. The database schema version is the set of applied migrations.
- Each release notes: migrations included, whether they are destructive (should be rare), required manual steps, configuration changes (new or renamed env vars), API and webhook contract changes, and the minimum version you can upgrade from directly.
- Skipped versions: upgrades must be possible across minor versions. Major versions may require stepping through the last minor of the previous major (documented per release).

---

## 31. Architecture Decision Records

| ID | Topic | Selected approach | Reason | Alternatives | Trade-off | Status |
|---|---|---|---|---|---|---|
| ADR-001 | Application structure | Modular monolith with web and worker processes | Simple self-hosting, shared domain code, clear boundaries | Microservices; single process with in-process jobs | Must enforce module boundaries by convention and lint | Approved |
| ADR-002 | Framework | Next.js 16 App Router, server-first | Mandated. Keeps data and logic server-side. | Remix/React Router, SPA + API | Framework coupling. Careful with caching semantics. | Approved |
| ADR-003 | Database | PostgreSQL 18 only | NUMERIC, locking, JSONB, pg-boss, single dependency | MySQL, SQLite | Operators must run PostgreSQL | Approved |
| ADR-004 | ORM | Prisma 7 with `@prisma/adapter-pg`, hand-written SQL for advanced constraints | Mandated. Typed client and migrations. | Drizzle, Kysely | Some constraints are outside the Prisma schema DSL | Approved |
| ADR-005 | Money representation | `NUMERIC(19,4)` in the database and `Decimal` (decimal.js) in code, amounts rounded to currency minor units at defined steps | Exactness, mandated Decimal, sub-minor unit prices | Integer minor units (BIGINT) | Must ban number arithmetic via lint and review | Approved |
| ADR-006 | Rounding | Workspace-level mode, default HALF_UP (away from zero). Tax rounded per rate per invoice. Discount allocated by largest remainder. | Predictable, explainable, sums reconcile exactly | Per-line tax rounding, banker's rounding default | Some jurisdictions require per-line rounding (configurable mode P2) | Provisional |
| ADR-007 | Invoice numbering | Counter table locked in the issue transaction. Numbers assigned at issue. Year from `invoice_date`. | Gap-free, collision-free, transactional | PostgreSQL SEQUENCE (gaps on rollback), number at draft creation (gaps on delete), MAX()+1 (races) | Serializes issuance per series and year, which is negligible at target scale | Approved |
| ADR-008 | Invoice immutability | Issued invoices immutable with a JSONB snapshot and hash. Correction by void and re-issue. Credit notes P2. | Financial integrity, reproducible PDFs | Editable issued invoices with history | Users must void and re-issue in the MVP | Approved |
| ADR-009 | Business dates | `DATE` columns plus a workspace IANA time zone for "today" | Avoid time-zone shifts of calendar dates | `TIMESTAMPTZ` for dates | Need careful "today" computation per workspace | Approved |
| ADR-010 | Workspace selection | Workspace slug in URL. Active organization only as the default redirect. | Multi-tab safety, explicit context, bookmarkable | Session-only active organization | Slightly longer URLs | Provisional |
| ADR-011 | Row-Level Security | Not in MVP. Composite tenant FKs plus a guard extension plus isolation tests. | RLS with pooled Prisma connections requires per-transaction settings everywhere, which risks false confidence if done partially | RLS from day one | Relies on application-layer discipline plus tests | Deferred |
| ADR-012 | Background jobs | pg-boss 12 in a separate worker | Mandated. No Redis. | BullMQ, Graphile Worker | Queue load shares the main database | Approved |
| ADR-013 | Event delivery | Transactional outbox plus pg-boss delivery jobs, Standard Webhooks–compatible signatures | No lost events on commit. Ecosystem-consistent verification. | Enqueue inside the transaction via pg-boss, direct send after commit | Extra table and dispatcher | Approved |
| ADR-014 | PDF generation | Server-side `@react-pdf/renderer` from a shared `InvoiceDocumentModel`. HTML live preview renders the same model. | No headless browser (smaller image, smaller attack surface), no external service | Headless Chromium (Playwright) HTML-to-PDF, external PDF API | Preview and PDF are two renderers of one model, so visual parity needs tests (numbers are identical by construction) | Provisional (Verify React 19.3 support) |
| ADR-015 | Authentication | Better Auth with the organization plugin, custom `viewer` role | Mandated. Self-hosted. Invitations built in. | Auth.js, custom | Coupled to Better Auth table shapes | Approved (Verify APIs) |
| ADR-016 | Spreadsheet library | ExcelJS for XLSX read and write. csv-parse for CSV. | Maintained npm distribution, streaming support | SheetJS (the npm registry version is outdated, newer builds come from its own CDN), node-xlsx | ExcelJS performance on very large files. Limits applied. | Provisional (Verify maintenance) |
| ADR-017 | Integration credentials | Own workspace-scoped `api_credential` (hashed), not user-bound keys | Machine identity survives member changes. Scopes are capped. | Better Auth API key plugin (user-bound) | Own code for key lifecycle | Provisional |
| ADR-018 | Categorization rules | Contains, starts-with, or equals on normalized text, plus amount, direction, and currency filters. No user regex. | Explainable, no ReDoS | User-defined regex | Less expressive rules | Approved |
| ADR-019 | AI | Optional provider abstraction (OpenAI-compatible including local, Anthropic). Suggestion-only, constrained output. | Privacy, user choice, deterministic core | Mandatory AI, single vendor | Fewer "smart" features by default | Approved |
| ADR-020 | Storage | Local volume driver behind an adapter. S3-compatible later. | Self-hosting, no mandatory provider | S3 required | Multi-instance needs a shared volume until the S3 driver exists | Approved |
| ADR-021 | API style | REST `/api/v1`, Zod as single source of truth, OpenAPI 3.1 generated and snapshotted, RFC 9457 errors | Mandated conventions, contract visibility | GraphQL, tRPC (UI only) | Some duplication between Server Actions and REST wiring | Approved |
| ADR-022 | Rate limiting | DB-backed counters, no Redis | Single dependency | Redis, in-memory only | Extra DB writes per request on the API | Provisional |
| ADR-023 | Logging | pino to stdout, redaction, no telemetry | Operator-controlled, privacy | Hosted log services | Operators must collect logs themselves | Approved |
| ADR-024 | Registration policy | `invite_only` default with first-user bootstrap | Safe default for internet-exposed self-hosting | Open registration | One extra step for multi-user instances | Provisional |
| ADR-025 | License | Apache-2.0 | Permissive with a patent grant | MIT, AGPL-3.0 | Closed forks are possible | Approved (owner, 2026-12-07) |

---

## 32. Risks and Limitations

### 32.1 Technical risks

| Risk | Impact | Mitigation |
|---|---|---|
| Better Auth organization-plugin APIs (custom roles, invitation expiry options) differ from assumptions | Rework of the authorization wiring | Spike at implementation start (Verify items in §21). Keep our permission catalog authoritative. |
| React 19.3 compatibility of `@react-pdf/renderer`, Recharts, React Hook Form, TanStack Table | Blocked features or pinned older React | Compatibility spike before committing. Fallback for PDF: headless-Chromium ADR alternative. |
| Prisma 7 expressibility of composite tenant FKs that share `workspace_id` across relations | Weaker DB-level isolation | Hand-written SQL FKs in migrations if the Prisma schema cannot express them, with integration tests. |
| ExcelJS maintenance pace | Security fixes delayed | Isolate behind a parser interface. Strict input limits. Re-evaluate periodically. |
| Single PostgreSQL holds app data and job queue | Contention under heavy imports | Concurrency caps. Monitor. Separate DB for pg-boss is possible later (still self-hosted). |
| Prisma interactive transactions and raw `FOR UPDATE` locking patterns | Subtle concurrency bugs | Concurrency test suite (§29.1). |

### 32.2 Provider dependencies

SMTP, OAuth providers, AI providers, and integration peers are optional. Their outages degrade only the related features.

### 32.3 Scaling limitations

Single-primary database. Local file storage blocks multi-host deployments until the S3 driver exists. In-process PDF rendering.

### 32.4 Security concerns to keep visible

Invitation binding without SMTP (T19). Operators running without TLS (T4). Allow-listed private hosts for SSRF (T10). Lack of RLS (ADR-011).

### 32.5 Unresolved questions

| # | Question | Current assumption |
|---|---|---|
| Q-A1 | Encryption key rotation procedure for `APP_ENCRYPTION_KEY` | Support multiple keys by `keyId`. A rotation command re-encrypts secrets (P2). |
| Q-A2 | Should Members be allowed to void invoices or payments, or should roles be customizable? | Admin+ only. Custom roles P2. |
| Q-A3 | Credit notes and refunds to customers | P2. MVP uses void and re-issue. |
| Q-A4 | Per-line tax rounding option for jurisdictions that require it | P2 (`calc_v2` or rounding policy setting). |
| Q-A5 | Should personal-finance workspaces hide invoicing navigation by default? | Yes, as a UI preference by `kind` (P1). |
| Q-A6 | PDF fonts and non-Latin scripts (Arabic, CJK, RTL) | Bundle Noto font subsets. RTL support needs verification with the PDF library. |
| Q-A7 | Operator CLI for password reset without SMTP | Planned admin command. Interface to be designed. |
| Q-A8 | Exact pg-boss 12 producer-only configuration in the web process | Verify during implementation. |

---

## 33. Future Architecture Roadmap

### 33.1 MVP architecture (Release 0.x)

Everything in §§7–30 marked Approved or Provisional and not marked P1, P2, or Deferred: single web instance plus worker, PostgreSQL 18, local storage, Better Auth (email and password, optional OAuth), workspaces and roles, invoicing with partial payments, PDF, expenses, CSV/XLSX import, rules and history categorization, budgets, recurring detection, Excel export, audit log, health checks.

### 33.2 Next (P1)

REST API v1 with OpenAPI 3.1 and workspace API keys. Agency OS integration (scopes, share policy, outbox webhooks). Optional AI category suggestions. Two-factor authentication. Full workspace data export. Import revert. Invoice email delivery via SMTP. Receipt EXIF stripping. Background activity view. Security-focused release SBOM.

### 33.3 Later (P2, only with demonstrated need)

S3-compatible storage driver. Credit notes and customer refunds. Recurring invoices. Tax-inclusive pricing and per-line rounding (`calc_v2`). Explicit FX rates for reporting. Structured bank formats (OFX, CAMT.053, MT940). Custom roles. Metrics endpoint and OpenTelemetry. PostgreSQL RLS as defense in depth. Summary tables for analytics. Historical invoice import. Accounting software export formats. Additional AI features (receipt extraction, summaries).

### 33.4 Explicitly not planned

Microservices, Kubernetes-specific architecture, Redis as a requirement, a hosted SaaS, bank aggregator connections, payment processing, double-entry ledger (see §3.2).

---

*End of Architecture.md*
