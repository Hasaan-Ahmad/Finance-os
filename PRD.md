# Finance OS — Product Requirements Document

> **Status: In development (pre-alpha).** Requirements marked as implemented in the [README](./README.md#core-features) exist in code; everything else is not built yet.
> This PRD defines *what* Finance OS must do and how correct behavior is verified.
> [`Architecture.md`](./Architecture.md) defines *how* it is built. Invariant IDs (`INV-xx`) and ADR IDs (`ADR-xxx`) refer to that document.

| Field | Value |
|---|---|
| Product | Finance OS |
| Repository | `finance-os` |
| PRD version | 0.1.0 |
| Status | Draft for owner review |
| Last updated | 2026-12-06 |
| Product owner | Repository owner (placeholder: `<PRODUCT_OWNER>`) |

**Priority legend:** **P0** essential for the first functional release (MVP). **P1** important, the next release after MVP. **P2** future enhancement.

---

## 1. Product Overview

| Item | Definition |
|---|---|
| **Product name** | Finance OS |
| **Purpose** | A self-hostable, open-source application for invoicing customers, tracking payments, and managing expenses and budgets, for individuals and small businesses who want to own their financial data. |
| **Problem statement** | Freelancers and small businesses juggle spreadsheets, word-processor invoices, and bank-statement downloads. Commercial tools solve this but require subscriptions, store sensitive financial data on third-party servers, and lock data in. Spreadsheets are error-prone: invoice numbers collide, partial payments are lost, totals are miscalculated, and bank exports are hard to categorize consistently. |
| **Target audience** | Freelancers, consultants, independent professionals, small agencies, small businesses (roughly 1–50 people), and individuals managing personal or household expenses. Also the technical person (the "operator") who installs and maintains the instance. |
| **Value proposition** | Correct invoices and receivables with real partial-payment tracking, reviewable bank-statement imports with explainable categorization, and budgets, all running on infrastructure the user controls, with no subscription, no telemetry, and full data export. |
| **Product boundaries** | Finance OS is **not** a double-entry accounting system, ERP, tax-filing tool, payment processor, payroll system, or CRM. It does not connect directly to banks. It does not claim compliance with any tax or regulatory regime. |

### 1.1 Glossary (precise business terms)

| Term | Definition |
|---|---|
| **Workspace** | An isolated container of financial data with its own members, settings, and records. Implemented as a Better Auth *organization*. Every user has one *personal* workspace and may create or join *business* workspaces. |
| **Member / Role** | A user's membership in a workspace with one role: Owner, Admin, Member, or Viewer (§9). |
| **Operator** | The person who installs and runs the Finance OS instance (server, database, backups). Not a role inside the app. |
| **Customer** | A person or company the workspace invoices. Reusable across invoices. |
| **Invoice (draft)** | An editable invoice without a number. It has no financial effect. |
| **Invoice (issued)** | An invoice that has been assigned a number and frozen. Its financial content is immutable (INV-05). |
| **Void** | The terminal state of an issued invoice that should no longer be collected. The number is kept and never reused. |
| **Total** | Subtotal − discount + tax for an invoice (Architecture §13.2). |
| **Payment** | Money received from a customer on a date by a method. A payment may be split across several invoices. |
| **Allocation** | The portion of a payment applied to a specific invoice. |
| **Amount paid** | The sum of active allocations to an invoice. |
| **Balance due** | Total − amount paid. |
| **Unapplied credit** | The part of a payment not allocated to any invoice. |
| **Display status** | Draft, Pending, Partially paid, Overdue, Paid, or Void, derived as defined in §12.2. |
| **Receivables (outstanding)** | Sum of balances due on issued, non-void invoices. |
| **Expense** | A recorded outgoing spend (`EXPENSE`) or a refund of a previous spend (`REFUND`). |
| **Financial account** | A bank account, card, cash wallet, or other source that statements and expenses belong to. |
| **Imported transaction** | One row of an uploaded bank statement, kept with its raw values, classification, and outcome. |
| **Classification** | What an imported transaction represents: Expense, Refund, Transfer, Income, Ignored, or Unclassified. |
| **Transfer** | Movement of money between the user's own accounts. Never an expense or income. |
| **Budget** | A monthly spending limit, overall or per category, in one currency. |
| **Recurring candidate** | A group of transactions that *appears* to repeat on a regular cadence. A suggestion, not a fact. |
| **Integration / Connection** | An explicitly configured, revocable link to another system (for example Agency OS) using API keys and signed webhooks. |

---

## 2. Vision and Product Philosophy

**Vision:** Every freelancer and small business should be able to run their invoicing and expense tracking on software they own, with the correctness people expect from commercial financial tools.

Philosophy:

1. **Ownership and privacy first.** Users self-host. The project never receives their data. There is no telemetry. Data can always be exported.
2. **Correctness before features.** Money is never rounded carelessly, payments are never lost in a status field, numbers never collide, and issued invoices never change silently.
3. **Humans decide, software suggests.** Imports, categorization, recurring detection, and AI produce suggestions with explanations. The user confirms.
4. **Honest numbers.** Invoiced is not collected. Collected minus expenses is not audited profit. Different currencies are never summed.
5. **Practical everyday tool.** Fast, responsive, accessible, works on a phone, and is quiet and professional rather than flashy.
6. **Independent but connectable.** Finance OS works alone. Connecting to Agency OS is optional and explicit.

---

## 3. Target Users and Personas

### P-1 Solo freelancer ("the independent")

- **Background:** Designer, developer, writer, or consultant billing 3–30 invoices a month, sometimes in two currencies. Currently uses a spreadsheet or document template.
- **Goals:** Send professional invoices quickly, know who owes what, and track business expenses for tax time.
- **Problems:** Duplicate or skipped invoice numbers, losing track of partial payments, hours spent categorizing bank exports.
- **Expected workflow:** Weekly: create and issue invoices, download the PDF, send it themselves. Record payments as they arrive. Monthly: import the bank statement, review categories, check budgets.
- **Important requirements:** Fast invoice creation, reliable numbering, partial payments, simple imports, Excel export for an accountant.

### P-2 Small agency or business owner ("the owner")

- **Background:** Runs a 3–20 person agency. Invoices several clients monthly and has a part-time bookkeeper.
- **Goals:** Receivables visibility (overdue balances), team members who can draft invoices without being able to void them, client records synchronized with Agency OS (optional).
- **Problems:** Uncontrolled access to financial data, no audit trail, manual re-entry of client details.
- **Expected workflow:** Reviews the dashboard weekly. Admins issue and void. Members draft. The bookkeeper (Viewer) exports.
- **Important requirements:** Roles and permissions, audit log, invitation management, optional integration.

### P-3 Bookkeeper or accountant ("the reviewer")

- **Background:** External or part-time. Needs read access and exports, never edits.
- **Goals:** Accurate exports with precise amounts, currency, dates, and categories.
- **Important requirements:** Viewer role, Excel exports that preserve precision and are safe to open (no formula injection), clear status definitions.

### P-4 Individual or household ("the personal user")

- **Background:** Tracks personal spending and subscriptions, possibly shared with a partner.
- **Goals:** Understand where money goes, keep to budgets, spot forgotten subscriptions.
- **Problems:** Bank apps categorize poorly, privacy concerns with aggregator apps.
- **Expected workflow:** Monthly statement import, budget review, recurring-payment review.
- **Important requirements:** A personal workspace without invoicing clutter, budgets, recurring detection, transfers excluded from spending.

### P-5 Self-hosting operator ("the operator")

- **Background:** Technical user (possibly the same person as P-1 or P-2) running Docker Compose on a VPS or home server.
- **Goals:** Simple installation, safe upgrades, reliable backups, no surprise outbound connections.
- **Important requirements:** Clear documentation, health checks, migration safety, configuration validation, optional SMTP.

### P-6 Team member ("the contributor")

- **Background:** Agency employee who prepares invoices and records expenses.
- **Goals:** Do their part without access to administration.
- **Important requirements:** Clear permission boundaries, helpful error messages when an action is not allowed.

---

## 4. Jobs to Be Done

| # | When… | I want to… | So that… |
|---|---|---|---|
| J1 | I finish work for a client | create and issue a correctly numbered, branded invoice in minutes | I get paid professionally and on time |
| J2 | a client pays part of an invoice | record exactly what was paid and see the remaining balance | I never lose track of what is owed |
| J3 | I review my business | see outstanding and overdue receivables per currency | I can chase late payers |
| J4 | my bank statement arrives | import it, have most transactions categorized for me, and correct the rest | my expense records are complete with little effort |
| J5 | I plan my month | set budgets per category and see progress | I control spending |
| J6 | I suspect forgotten subscriptions | see recurring payments with evidence | I can decide what to cancel myself |
| J7 | my accountant needs data | export precise spreadsheets | they can do their work without re-typing |
| J8 | I work with a team | grant the right level of access to each person | data stays safe and mistakes are limited |
| J9 | I use Agency OS for clients | push clients and invoice requests to Finance OS and see payment status there | I don't re-enter data, and my CRM reflects payments |
| J10 | I run the server | install, back up, and upgrade safely | my financial records are never at risk |

---

## 5. Goals and Non-Goals

### 5.1 Goals

| ID | Goal | Measured by (see §20) |
|---|---|---|
| PG-1 | Accurate invoicing with partial payments | Zero open calculation or allocation defects. Invariant test suite green. |
| PG-2 | Fast routine work | Issuing an invoice for an existing customer takes ≤ 2 minutes in usability tests |
| PG-3 | Low-effort expense capture | ≥ 70% of rows in a typical re-imported monthly statement are pre-categorized by rules or history after the first month (target) |
| PG-4 | Trustworthy multi-user operation | Isolation and permission suites green. Audit coverage of all administrative actions. |
| PG-5 | Easy self-hosting | A new operator reaches a working instance by following the README alone (validated with test users) |
| PG-6 | Data ownership | Full export available. No outbound traffic without configuration. |

### 5.2 Non-Goals (out of scope)

- Double-entry bookkeeping, chart of accounts, balance sheet, profit and loss statements presented as accounting reports.
- Tax filing, jurisdiction-specific tax engines, mandated e-invoicing formats.
- Online payment collection (card or bank payment links), payment gateways.
- Direct bank connections or aggregators.
- Automatic currency conversion or live exchange rates.
- Payroll, inventory, purchase orders, quotes/estimates (P2 candidate), time tracking, CRM pipelines (Agency OS covers CRM).
- Hosted SaaS by the project. Mobile native apps (the web app is responsive).
- Automatically cancelling subscriptions or acting on any external account.
- Any regulatory compliance certification claims.

---

## 6. Product Modules

| Module | Purpose | MVP |
|---|---|---|
| **Accounts & Security** | Registration, sign-in, sessions, verification, reset, optional OAuth and 2FA | P0 (OAuth and 2FA P1) |
| **Workspaces & Members** | Personal and business workspaces, invitations, roles, settings | P0 |
| **Business Profile** | Business identity and branding used on invoices | P0 |
| **Customers** | Reusable customer directory with balances | P0 |
| **Taxes & Numbering** | Tax rates and invoice numbering series | P0 |
| **Invoices** | Drafts, live preview, issue, PDF, status, void | P0 |
| **Payments** | Payments, allocations, partial payments, credit, void | P0 |
| **Financial Accounts** | Bank, card, and cash accounts for statements and expenses | P0 |
| **Expenses** | Manual expenses, refunds, attachments | P0 |
| **Categorization** | Categories, rules, history suggestions, corrections | P0 (AI suggestions P1) |
| **Statement Import** | CSV/XLSX upload, mapping, validation, duplicates, classification, review, commit, history | P0 (templates and revert P1) |
| **Budgets** | Monthly overall and category budgets | P0 |
| **Insights** | Dashboard, trends, category breakdown, budget performance, recurring candidates | P0 |
| **Exports** | Excel export of views (P0), CSV (P1), full workspace export (P1) | P0/P1 |
| **Integrations & API** | REST API v1, API keys, Agency OS connection, webhooks | P1 |
| **AI Assistance** | Optional category suggestions | P1 |
| **Audit & Administration** | Audit log, health checks, configuration validation | P0 |

---

## 7. Functional Requirements

Requirement format: **ID · Title**, then priority, permissions, dependencies, user story, preconditions, expected behavior, acceptance criteria (testable), and error scenarios. Permissions refer to the catalog in Architecture §21.3.

### 7.1 Accounts and Security (AUTH)

#### AUTH-001 · Instance bootstrap and registration policy
- **Priority:** P0 · **Permissions:** public · **Dependencies:** OPS-002
- **User story:** As an operator, I want the first person to register to become the instance's first user, and further registrations to follow a policy I control, so that a public instance is not open to strangers.
- **Preconditions:** Instance running. `REGISTRATION_MODE` configured (default `invite_only`).
- **Expected behavior:** With zero users, the sign-up page is available regardless of mode. After the first user exists: `invite_only` allows sign-up only through a valid invitation link. `open` allows anyone. `closed` allows nobody (existing users only).
- **Acceptance criteria:**
  1. With an empty database, sign-up succeeds and creates the user and their personal workspace with the user as Owner.
  2. In `invite_only` mode with ≥ 1 user, visiting sign-up without an invitation shows "Registration is by invitation only" and the API rejects direct sign-up calls.
  3. In `closed` mode, invitation links for new emails cannot create accounts (existing users can still accept invitations).
  4. Changing the mode requires a restart and is logged at startup.
- **Error scenarios:** Two simultaneous "first" sign-ups: exactly one becomes the bootstrap user. The other follows the policy. Invalid mode value: the app refuses to start (OPS-002).

#### AUTH-002 · Sign in, sign out, and session management
- **Priority:** P0 · **Permissions:** authenticated user · **Dependencies:** AUTH-001
- **User story:** As a user, I want to sign in securely and see and revoke my active sessions.
- **Expected behavior:** Email and password sign-in. Session cookie (HttpOnly, Secure over HTTPS, SameSite=Lax). Sessions list (device or user agent, created, last active). Revoke one or all other sessions. Sign out ends the current session.
- **Acceptance criteria:**
  1. Wrong credentials show a generic "Invalid email or password" message, identical for unknown emails.
  2. A revoked session's next request is treated as unauthenticated.
  3. The session expires after the configured lifetime of inactivity (default 7 days, Provisional).
  4. The cookie has the `HttpOnly` and `SameSite=Lax` flags, and `Secure` when `APP_URL` is https.
- **Error scenarios:** Database unavailable: friendly error with a retry option. No partial sign-in.

#### AUTH-003 · Email verification
- **Priority:** P0 (when SMTP configured) · **Dependencies:** SMTP configured
- **User story:** As an operator, I want users to prove they own their email so invitations and resets are bound to real addresses.
- **Expected behavior:** With SMTP configured, new accounts receive a verification link and cannot access workspaces until verified. Users can resend the link (rate-limited). Without SMTP, verification is disabled, and Owners and Admins see a persistent notice explaining the reduced guarantees.
- **Acceptance criteria:**
  1. An unverified user who signs in is redirected to the "verify your email" page.
  2. The verification link is single-use and expires (≤ 24 h, Provisional).
  3. Resend is limited (for example 3 per hour).
- **Error scenarios:** Expired link shows a "send a new link" option. SMTP failure shows an "email could not be sent, try later" message, and the failure is logged without the email content.

#### AUTH-004 · Password reset
- **Priority:** P0 · **Dependencies:** SMTP (email path)
- **User story:** As a user who forgot my password, I want to reset it securely.
- **Expected behavior:** Request reset by email. The response is identical whether or not the account exists. The link is single-use and expires within 1 h. Successful reset revokes all sessions. Without SMTP, the UI explains that the operator must reset the password (an operator procedure is planned. See Open Question OQ-07).
- **Acceptance criteria:** 1. Same response for existing and non-existing emails. 2. Reusing a link fails. 3. All prior sessions are invalid after reset. 4. The new password must meet the minimum policy (≥ 12 characters, Provisional).
- **Error scenarios:** Expired link, rate-limited requests (generic message).

#### AUTH-005 · Optional OAuth sign-in
- **Priority:** P1 · **Dependencies:** provider credentials in env
- **User story:** As a user, I want to sign in with GitHub or Google when the operator enables it.
- **Acceptance criteria:** 1. Buttons appear only for configured providers. 2. An OAuth account links to an existing account only when the provider email is verified and matches. 3. The registration policy still applies to new accounts.
- **Error scenarios:** Provider error or denial returns to sign-in with a generic message. State mismatch is rejected.

#### AUTH-006 · Two-factor authentication (TOTP)
- **Priority:** P1
- **Acceptance criteria:** Enrollment with QR code and verification code. Single-use backup codes. 2FA required at sign-in when enabled. Owners can see which members have 2FA (not enforce it in P1).

#### AUTH-007 · Brute-force protection
- **Priority:** P0
- **Expected behavior:** Rate limits on sign-in, sign-up, reset, and verification endpoints, stored in the database.
- **Acceptance criteria:** 1. The 6th failed sign-in within 1 minute for the same IP and identifier returns HTTP 429 with `Retry-After` (thresholds Provisional). 2. Limits persist across an application restart.

### 7.2 Workspaces and Members (WORKSPACE)

#### WORKSPACE-001 · Personal workspace on registration
- **Priority:** P0 · **Dependencies:** AUTH-001
- **User story:** As a new user, I want a workspace ready immediately.
- **Expected behavior:** Registration creates a personal workspace (`kind = personal`) named "<First name>'s workspace" (editable), with the user as Owner, default categories seeded, and settings defaulted (time zone from the browser if available, else UTC. Default currency chosen during onboarding).
- **Acceptance criteria:** 1. Exactly one personal workspace per user is created at registration. 2. The user is Owner. 3. Default expense categories exist (for example Software, Travel, Meals, Office, Utilities, Rent, Subscriptions, Professional services, Bank fees, Taxes, Other, Uncategorized). 4. Personal workspaces hide invoicing navigation by default, with a toggle in settings (P1, see Q-A5).
- **Error scenarios:** Failure while seeding rolls back the entire registration.

#### WORKSPACE-002 · Create business workspace
- **Priority:** P0 · **Permissions:** any authenticated, verified user
- **Acceptance criteria:** 1. Name (1–100 chars) and a unique URL slug (auto-generated, editable, `[a-z0-9-]`, 3–48 chars). 2. Creator becomes Owner. 3. Onboarding prompts for default currency, time zone, and business profile. 4. A reserved or duplicate slug gives a validation error.

#### WORKSPACE-003 · Switch workspaces
- **Priority:** P0
- **Expected behavior:** A workspace switcher lists the user's memberships. URLs carry the workspace slug (`/w/{slug}/…`). After sign-in, the user lands in the last used workspace.
- **Acceptance criteria:** 1. Opening two workspaces in two browser tabs works independently. 2. Visiting a slug the user is not a member of shows "Not found" (no indication that the workspace exists).

#### WORKSPACE-004 · Invite members
- **Priority:** P0 · **Permissions:** `members.invite` · **Dependencies:** AUTH-003 (email delivery optional)
- **User story:** As an Owner or Admin, I want to invite people by email with a specific role.
- **Expected behavior:** Enter email and role (Admin, Member, or Viewer. Owner-level invites are Owner-only). With SMTP, an email is sent. Without SMTP, the inviter sees a copyable link with a warning to share it privately. Invitations expire after 48 h (Provisional), are single-use, and can be revoked or resent.
- **Acceptance criteria:**
  1. An Admin cannot invite with role Owner (rejected server-side even if the request is forged).
  2. An invitation accepted once cannot be accepted again.
  3. An expired invitation shows "This invitation has expired. Ask for a new one."
  4. When SMTP is configured, acceptance requires a signed-in user with a verified email equal to the invited email.
  5. Pending invitations are listed with status, role, expiry, and inviter.
  6. Invitation create, revoke, and accept are audited.
- **Error scenarios:** Inviting an existing member gives "Already a member". Invalid email gives a validation error. Email send failure leaves the invitation created, marks it "email not delivered", and offers the copyable link.

#### WORKSPACE-005 · Manage member roles and removal
- **Priority:** P0 · **Permissions:** `members.update_role`, `members.remove`, `members.manage_owners`
- **Acceptance criteria:**
  1. Admins can change roles among Admin, Member, and Viewer for non-owners, and remove non-owners.
  2. Only Owners can promote to or demote from Owner.
  3. Nobody can change their own role (INV-24).
  4. The last Owner cannot be removed, demoted, or leave (INV-22). The UI explains why.
  5. A removed member loses access on their next request.
  6. Members can leave a workspace themselves (unless they are the last Owner).
  7. All changes are audited with before and after role.

#### WORKSPACE-006 · Transfer ownership
- **Priority:** P1 · **Permissions:** `workspace.transfer_ownership`
- **Acceptance criteria:** The Owner selects an existing member, confirms by typing the workspace name, the target becomes Owner, and the previous Owner becomes Admin (or keeps Owner if they choose "add co-owner"). Audited.

#### WORKSPACE-007 · Workspace settings
- **Priority:** P0 · **Permissions:** `workspace.settings.update`
- **Expected behavior:** Name, slug, time zone (IANA list), default currency (ISO 4217), rounding mode (Half up by default. Half even as an alternative), date display format, number display locale, week start.
- **Acceptance criteria:** 1. Changing the time zone changes overdue determination and "current month" from the next request. 2. Changing the default currency does not alter existing records. 3. Changing the rounding mode applies only to drafts and future invoices. Issued invoices are unchanged (INV-05). 4. Slug change: old URLs return "Not found" (no redirect, Provisional).

#### WORKSPACE-008 · Delete workspace
- **Priority:** P1 · **Permissions:** `workspace.delete`
- **Acceptance criteria:** 1. Requires typing the workspace name. 2. The UI recommends a full export first (EXPORT-003). 3. The workspace becomes read-only for 7 days with a "Cancel deletion" option. 4. After the grace period, all data and files are deleted (Architecture §23.4). 5. A personal workspace can be deleted only if the user has another workspace or is deleting their account.

### 7.3 Business Profile (PROFILE)

#### PROFILE-001 · Business profile
- **Priority:** P0 · **Permissions:** `business_profile.update` (edit), `workspace.read` (view)
- **User story:** As a business owner, I want to save my business details once so every invoice uses them.
- **Expected behavior:** Fields: legal name (required to issue invoices), display name, email, phone, structured address (lines, city, region, postal code, country), website, tax identifiers (zero or more label and value pairs, for example "VAT", "NTN", "GSTIN"), default payment terms (days), default terms text, default payment instructions, default invoice notes.
- **Acceptance criteria:**
  1. Updating the profile changes the preview of **drafts** immediately.
  2. Previously **issued** invoices and their PDFs are unchanged (INV-07/08). A test changes the address after issue and verifies the PDF still shows the old address.
  3. Email and URL formats are validated. The country is from the ISO 3166 list.
- **Error scenarios:** Attempting to issue an invoice without a legal name gives "Complete your business profile" with a link.

#### PROFILE-002 · Logo
- **Priority:** P0
- **Acceptance criteria:** 1. PNG or JPEG ≤ 2 MB, max 2000×2000 px. 2. SVG and other types are rejected with a clear message. 3. The image is re-encoded server-side and metadata stripped. 4. Replacing the logo does not change issued invoices (each keeps its original logo reference).

### 7.4 Customers (CUSTOMER)

#### CUSTOMER-001 · Create and edit customers
- **Priority:** P0 · **Permissions:** `customers.write`
- **User story:** As a user, I want to save customer details once and reuse them on many invoices.
- **Expected behavior:** Type (Individual or Company). Display name (required). Company name (optional for individuals). Email(s). Phone. Billing address. Tax identifiers. Default currency (optional). Notes (internal). Created date shown.
- **Acceptance criteria:**
  1. A customer can be selected on any number of invoices. Customer data is not copied into a new customer record per invoice.
  2. Editing a customer updates drafts' previews but not issued invoices (snapshot).
  3. Possible duplicate warning when creating a customer whose name or email matches an existing one (case-insensitive). The user may proceed.
  4. Optimistic concurrency: if two users edit the same customer, the second save gets "This customer was changed by someone else. Reload to continue".
- **Error scenarios:** Invalid email format. Display name over 200 characters.

#### CUSTOMER-002 · Customer list and search
- **Priority:** P0 · **Permissions:** `workspace.read`
- **Acceptance criteria:** 1. Server-side paginated list (default 25 per page) with search by name, company, or email. 2. Columns: name, company, email, outstanding balance per currency, overdue indicator. 3. Filter: active or archived. 4. Search results never include other workspaces' customers.

#### CUSTOMER-003 · Archive and delete customers
- **Priority:** P0 · **Permissions:** `customers.write` (archive), `customers.delete` (delete)
- **Acceptance criteria:** 1. A customer with any invoice or payment cannot be deleted, only archived. The UI explains why. 2. Archived customers are hidden from the selector for new invoices but remain on existing ones. 3. Unarchive is possible. 4. An unreferenced customer can be hard-deleted by an Admin or Owner.

#### CUSTOMER-004 · Customer detail
- **Priority:** P0
- **Acceptance criteria:** Shows the customer's invoices (with display status), payments, total invoiced, total paid, and outstanding balance (each per currency), plus unapplied credit per currency, with an action to apply the credit (PAYMENT-005).

### 7.5 Taxes and Numbering (TAX, NUMBER)

#### TAX-001 · Tax rate configuration
- **Priority:** P0 · **Permissions:** `taxes.configure`
- **User story:** As an Admin, I want to define the tax rates I charge so invoices calculate them consistently.
- **Expected behavior:** Create tax rates (name, percentage 0–100 with up to 4 decimals, optional description, default flag). Archive unused or outdated rates. Multiple rates can apply to one line (non-compound).
- **Acceptance criteria:** 1. A rate change affects drafts only. Issued invoices keep their snapshot rate and name. 2. Archived rates cannot be added to new lines but remain on existing drafts until removed (with a warning). 3. The UI shows: "Finance OS does not verify tax rules for your jurisdiction."
- **Error scenarios:** Percentage outside 0–100 or with more than 4 decimals.

#### NUMBER-001 · Invoice numbering configuration
- **Priority:** P0 · **Permissions:** `numbering.configure`
- **User story:** As an Admin, I want invoice numbers like `INV-2026-001` that follow my preferred pattern.
- **Expected behavior:** Configure the default series: prefix (1–10 chars, `[A-Za-z0-9]`), include year (yes/no), separator (`-`, `/`, or none), padding (1–8 digits, default 3). Live example. Optionally set the next number for the current period, only higher than the last issued.
- **Acceptance criteria:**
  1. The example updates live. With defaults, the first issued invoice dated in 2026 is `INV-2026-001`.
  2. Configuration changes affect only future numbers. Existing numbers never change.
  3. Setting "next number" lower than or equal to the last issued number in that period is rejected.
  4. Changing the prefix starts a new series (its own counters). Returning to a previous prefix continues that prefix's counter.
  5. All changes are audited.

#### NUMBER-002 · Transactional number assignment
- **Priority:** P0 · **Dependencies:** INVOICE-005
- **Expected behavior:** Numbers are assigned only when issuing (Architecture §13.3).
- **Acceptance criteria:**
  1. Issuing 50 invoices concurrently in one workspace produces 50 distinct, consecutive numbers with no gaps (automated concurrency test).
  2. A failed issue (for example validation error inside the transaction) consumes no number.
  3. Numbers are unique per workspace (database constraint). Two workspaces may both have `INV-2026-001`.
  4. Voided invoices keep their numbers, and the next issued invoice receives the next number (no reuse).
  5. Year: the number's year and counter come from the **invoice date's** year. The first invoice dated in a new year gets `…-001`. An invoice issued in January but dated in December takes the next number of the previous year's counter, and the UI shows a notice when that happens.

### 7.6 Invoices (INVOICE)

#### INVOICE-001 · Create draft invoice
- **Priority:** P0 · **Permissions:** `invoices.write_draft` · **Dependencies:** CUSTOMER-001, PROFILE-001
- **User story:** As a user, I want to start an invoice for a customer and save it as a draft.
- **Preconditions:** At least one customer exists, or one is created inline from the editor.
- **Expected behavior:** Fields: customer (required, also for drafts — see note), invoice date (default today in workspace time zone), due date (default invoice date + profile payment terms), currency (default customer currency, else workspace default), line items, discount, notes (printed), terms, payment instructions (prefilled from profile), internal note (not printed). The draft shows "Number assigned when issued".
- **Acceptance criteria:**
  1. A draft requires a customer and at least one line (implementation decision: the customer reference is a workspace-scoped composite foreign key, which the database requires to be non-null). Other completeness checks (business profile legal name) are enforced at issue (INVOICE-005).
  2. Drafts carry no number and have no effect on receivables or dashboard totals.
  3. Concurrent edits: saving with a stale version returns a conflict prompt. The other user's changes are not overwritten silently.
  4. Duplicate submissions (double-click save) create one draft (form idempotency key).
- **Error scenarios:** Due date before invoice date gives a field error. Currency not in ISO list gives a field error.

#### INVOICE-002 · Line items
- **Priority:** P0
- **Expected behavior:** Add, edit, remove, and reorder (drag-and-drop and keyboard) lines. Each has a description (required, ≤ 2,000 chars), quantity (> 0, up to 4 decimals), unit price (≥ 0, up to 4 decimals), applicable tax rates (zero or more), and a computed line total.
- **Acceptance criteria:** 1. 1–200 lines per invoice (Provisional cap). 2. Reordering is persisted, printed in order, and accessible by keyboard. 3. Line totals are shown rounded to the currency's minor units. 4. Amount inputs accept locale-formatted input and are stored exactly (no floating-point drift, for example `0.1 + 0.2` gives `0.30`).

#### INVOICE-003 · Invoice calculation
- **Priority:** P0 · **Dependencies:** TAX-001
- **Expected behavior:** Calculation order exactly as Architecture §13.2 (`calc_v1`): line subtotals, invoice subtotal, discount (percentage or fixed, invoice-level), proportional discount allocation across lines, taxable amount per line, tax per rate (rounded once per rate), total, amount paid, balance due. Prices are tax-exclusive.
- **Acceptance criteria (worked examples must pass as automated tests):**
  1. USD (2 decimals): line A 3 × 33.333 = 100.00 (99.999 rounded half-up), line B 1 × 50.00. Subtotal 150.00. 10% discount = 15.00 allocated A 10.00, B 5.00. Tax 17% on A only: base 90.00, tax 15.30. Total = 150.00 − 15.00 + 15.30 = 150.30.
  2. JPY (0 decimals): 3 × 333.5 = 1000.5 rounds to 1001 (half up).
  3. KWD (3 decimals): amounts are shown and stored to 3 decimals.
  4. A fixed discount greater than the subtotal is rejected.
  5. `Σ allocated discount = discount total` and `total = subtotal − discount + tax` hold for randomized inputs (property-based test).
  6. Two tax rates on the same line each produce their own tax total line on the invoice.
- **Error scenarios:** Zero lines (cannot issue). Discount percentage > 100.

#### INVOICE-004 · Live invoice preview
- **Priority:** P0
- **Expected behavior:** Side-by-side (desktop) or toggled (mobile) preview that updates as the user types, showing the document layout with business profile, customer, lines, totals, and terms.
- **Acceptance criteria:** 1. Preview totals equal the totals the server saves for the same input (shared calculation function. Test with randomized inputs). 2. Preview updates within 150 ms of input on a mid-range laptop (target). 3. Preview layout and PDF layout match in content and order (visual parity checklist). Numbers are identical by construction.

#### INVOICE-005 · Issue invoice
- **Priority:** P0 · **Permissions:** `invoices.issue` · **Dependencies:** NUMBER-002
- **User story:** As a user, I want to finalize a draft so it gets a number and can be sent.
- **Preconditions:** Draft with customer, ≥ 1 line, valid dates, currency, business profile legal name.
- **Expected behavior:** In one transaction: recompute totals server-side, assign a number, store a snapshot of profile, customer, taxes, terms, and instructions, set status Issued, record an audit event, and emit an `invoice.issued` event to the outbox (delivered only if an integration exists).
- **Acceptance criteria:**
  1. After issue, the invoice shows its number and display status Pending (or Paid if the total is 0).
  2. Financial fields are read-only in the UI and rejected by the server if submitted (INVOICE-006).
  3. The issue confirmation dialog shows the number format preview and total.
  4. If any step fails, the invoice remains a Draft and no number is consumed.
- **Error scenarios:** Incomplete draft gives a list of missing items. Someone else issued it concurrently gives "Already issued" (409). Customer archived since drafting gives a warning, and the user may proceed.

#### INVOICE-006 · Issued invoice immutability
- **Priority:** P0 · **Permissions:** `invoices.edit_due_date` for the due date
- **Acceptance criteria:**
  1. Lines, prices, quantities, taxes, discount, currency, customer, invoice date, and totals of an issued invoice cannot be changed by any role or API.
  2. Due date may be changed by Admin or Owner (must stay ≥ invoice date). Audited with old and new value. Overdue status recalculates.
  3. The internal note remains editable (not printed).
  4. The UI offers "Void and create corrected copy" (void + duplicate as draft) as the correction path.

#### INVOICE-007 · PDF download
- **Priority:** P0 · **Permissions:** `workspace.read`
- **Expected behavior:** Server-generated branded PDF with logo, business details, customer details, invoice number, dates, lines, subtotal, discount, each tax, total, amount paid, balance due, payment terms, payment instructions, and notes. Draft PDFs are watermarked "DRAFT". Void invoices are watermarked "VOID".
- **Acceptance criteria:**
  1. No external service is used to render the PDF (no outbound request during generation).
  2. Issued invoice PDFs are rendered from the snapshot, so changing the business profile later does not change the PDF (except paid and balance amounts, which reflect current allocations, with an "as of <date>" label).
  3. Amounts in the PDF match the stored totals exactly.
  4. Filename: `<number>.pdf` (or `draft-<short id>.pdf`).
  5. Non-Latin customer names render correctly for Latin, Cyrillic, and Greek in the MVP. Other scripts are tracked as Q-A6.
- **Error scenarios:** Missing logo file (storage issue): the PDF renders without a logo and a warning is logged.

#### INVOICE-008 · Invoice list and status filtering
- **Priority:** P0
- **Acceptance criteria:** 1. Paginated list with number, customer, invoice date, due date, total, balance, and display status. 2. Filters: display status (Draft, Pending, Partially paid, Overdue, Paid, Void), customer, date range, currency. Search by number or customer name. 3. Overdue invoices that are partially paid show both cues. 4. Status filter results match the derivation rules in §12.2 exactly (test fixtures cover each status and the due-date boundary in the workspace time zone).

#### INVOICE-009 · Receivables summary
- **Priority:** P0
- **Expected behavior:** Per currency: **Total invoiced** (Σ totals of issued, non-void invoices with invoice date in the selected period), **Total collected** (Σ amounts of non-voided payments with payment date in the period), **Outstanding receivables** (Σ balance due of issued, non-void invoices as of today, unaffected by the period filter), **Overdue balance** (Σ balance due of overdue invoices as of today).
- **Acceptance criteria:** 1. Values are never summed across currencies. Each currency has its own row or card. 2. Labels and tooltips state each definition. 3. "Total invoiced" is never labeled as cash received. 4. Unapplied credit is shown separately and not subtracted from receivables automatically.

#### INVOICE-010 · Void invoice
- **Priority:** P0 · **Permissions:** `invoices.void`
- **Acceptance criteria:** 1. Only issued invoices with **zero active allocations** can be voided. Otherwise the UI lists the allocations to reverse first. 2. A reason is required (≤ 500 chars). 3. The number is retained. A voided invoice is excluded from invoiced and receivables totals. 4. Audited. Outbox event `invoice.voided`. 5. Void cannot be undone.

#### INVOICE-011 · Delete draft
- **Priority:** P0 · **Permissions:** `invoices.write_draft`
- **Acceptance criteria:** Hard delete with confirmation. Audited. No number gap results because drafts have no number.

#### INVOICE-012 · Duplicate invoice as new draft
- **Priority:** P1
- **Acceptance criteria:** Copies customer, currency, lines, taxes (current active rates. A warning appears if an original rate is archived), notes, and terms into a new draft with today's date. Never copies number, payments, or status.

#### INVOICE-013 · Email invoice to customer
- **Priority:** P1 · **Dependencies:** SMTP
- **Acceptance criteria:** Send the PDF to customer email(s) with an editable message. Records `sent_at` and recipient. Sending never changes financial state. Disabled with an explanation when SMTP is not configured.

#### INVOICE-014 · Overdue reminders
- **Priority:** P2
- **Acceptance criteria:** Optional scheduled reminder emails to customers, with templates and opt-out per customer.

### 7.7 Payments (PAYMENT)

#### PAYMENT-001 · Record a payment with allocations
- **Priority:** P0 · **Permissions:** `payments.record`
- **User story:** As a user, I want to record money received from a customer and apply it to one or more invoices.
- **Expected behavior:** Fields: customer, amount (> 0), currency, payment date (not in the future by default, with a warning-confirm for future dates), method (bank transfer, cash, card, cheque, online, other), reference, notes. Allocation table pre-lists the customer's open invoices in the same currency, oldest due first, with a "distribute automatically" option (oldest first) and manual amounts.
- **Acceptance criteria:**
  1. The payment and all allocations are saved atomically. Any validation failure saves nothing.
  2. Allocations are possible only to issued, non-void invoices of the same customer and currency.
  3. Σ allocations ≤ payment amount. The remainder is shown as unapplied credit.
  4. Each allocation ≤ invoice balance at save time, re-checked inside the transaction (INV-13).
  5. Invoice display statuses update immediately (Partially paid or Paid).
  6. Audit event and outbox events (`payment.recorded`, `invoice.partially_paid` or `invoice.paid`).
- **Error scenarios:** Currency mismatch gives "Invoice is in EUR. Payment is in USD." Invoice voided concurrently gives a 409 with reload. Allocation exceeds balance gives a field error showing the current balance.

#### PAYMENT-002 · Partial payments and balance tracking
- **Priority:** P0
- **Acceptance criteria (canonical example as an automated test):** Invoice total 100,000.00. Payment 1 = 40,000.00 gives balance 60,000.00, status Partially paid. Payment 2 = 30,000.00 gives balance 30,000.00, still Partially paid. Payment history on the invoice lists both payments with dates, methods, and amounts. Payment 3 = 30,000.00 gives balance 0.00, status Paid.

#### PAYMENT-003 · Over-allocation prevention
- **Priority:** P0
- **Acceptance criteria:** 1. Two users concurrently allocating 60,000 each to an invoice with balance 100,000: exactly one succeeds and the other receives a conflict (concurrency test). 2. An API or form submission that bypasses client checks is still rejected. 3. A database-level check (constraint trigger) rejects over-allocation even if application code is bypassed (integration test).

#### PAYMENT-004 · Duplicate payment protection
- **Priority:** P0
- **Acceptance criteria:** 1. Double-submitting the payment form creates one payment (idempotency key). 2. Creating a payment with the same customer, amount, currency, date, and reference as an existing non-voided payment shows "This looks like a duplicate of payment … recorded on …" and requires explicit confirmation. 3. API requests without `Idempotency-Key` on payment creation are rejected (400) (P1, with the API).

#### PAYMENT-005 · Unapplied credit and later allocation
- **Priority:** P0
- **Acceptance criteria:** 1. A payment with unallocated remainder shows "Unapplied credit: X" on the payment and on the customer. 2. The user can later allocate the remainder to an issued invoice of the same customer and currency, subject to PAYMENT-003 rules. 3. Credit is never applied automatically. 4. Refunding credit to the customer is P2.

#### PAYMENT-006 · Void a payment
- **Priority:** P0 · **Permissions:** `payments.void`
- **Acceptance criteria:** 1. Requires a reason. 2. All the payment's active allocations are reversed in the same transaction, and invoice balances and statuses update. 3. The payment remains visible as Voided in history (never deleted). 4. Audited. Outbox `payment.voided` (P1 webhook catalogue). 5. Reversing a single allocation without voiding the payment is allowed (Admin+), which creates unapplied credit.

#### PAYMENT-007 · Payment list and history
- **Priority:** P0
- **Acceptance criteria:** Paginated payments list (date, customer, amount, currency, method, allocated, unapplied, status), filters by date, customer, method, and status. The invoice detail shows a chronological payment history with allocation amounts and reversals.

### 7.8 Financial Accounts (ACCOUNT)

#### ACCOUNT-001 · Manage financial accounts
- **Priority:** P0 · **Permissions:** `accounts.manage`
- **Acceptance criteria:** 1. Create an account with name, type (bank, card, cash, other), currency, optional institution name, and optional last 4 digits. Full account numbers are never requested or stored. 2. Archive when referenced. Delete when unreferenced. 3. Statement imports require selecting an account. Manual expenses may optionally reference one.

### 7.9 Expenses (EXPENSE)

#### EXPENSE-001 · Add an expense manually
- **Priority:** P0 · **Permissions:** `expenses.write`
- **Expected behavior:** Fields: amount (> 0), currency (default workspace), date, category (suggested by rules or history from payee and description), payee or merchant, description, payment method, financial account (optional), notes, attachments, recurring flag.
- **Acceptance criteria:** 1. Amount is stored exactly with currency precision validation (for example JPY accepts no decimals). 2. The category suggestion shows its reason and can be changed. 3. Appears immediately in lists, budgets, and analytics. 4. Form double-submit creates one expense.
- **Error scenarios:** Amount with too many decimals for the currency gives a field error. Future date gives a warning (allowed).

#### EXPENSE-002 · Record a refund
- **Priority:** P0
- **Acceptance criteria:** A refund is an expense entry of kind Refund with a positive amount and a category. It reduces category spending in budgets and analytics for its month. It may optionally link to the original expense (P1).

#### EXPENSE-003 · Attachments (receipts)
- **Priority:** P0
- **Acceptance criteria:** 1. PDF, PNG, JPEG, or WEBP up to 10 MB each, up to 10 per expense (Provisional). 2. Type is verified by file content, not extension. Disallowed types are rejected with a message. 3. Downloads require workspace membership and are served as attachments. 4. Deleting an expense (after the restore window) deletes its unreferenced attachments.

#### EXPENSE-004 · Expense list, search, and filter
- **Priority:** P0
- **Acceptance criteria:** Server-paginated list. Filters: date range, category, account, currency, kind, source (manual or import), recurring, uncategorized. Search across payee and description. Totals for the filtered set shown per currency.

#### EXPENSE-005 · Edit, delete, restore
- **Priority:** P0 · **Permissions:** `expenses.write`
- **Acceptance criteria:** 1. Edits are audited for amount, date, and category changes. 2. Delete is a soft delete, restorable for 30 days from a "Recently deleted" view, then purged. 3. Category changes record the source and audit (INV-23).

#### EXPENSE-006 · Recurring flag
- **Priority:** P0
- **Acceptance criteria:** The user can mark an expense recurring and optionally link it to a confirmed recurring candidate. Automatic creation of future recurring expenses is P2.

### 7.10 Categorization (CATEGORY)

#### CATEGORY-001 · Manage categories
- **Priority:** P0 · **Permissions:** `categories.manage`
- **Acceptance criteria:** Create, rename, recolor, reorder, and archive. Names are unique per workspace (case-insensitive) among active categories. "Uncategorized" is a system category that cannot be archived. Archiving a category with budgets shows a warning.

#### CATEGORY-002 · Categorization rules
- **Priority:** P0 · **Permissions:** `rules.manage`
- **Expected behavior:** Rule: field (description or payee), match type (contains, starts with, equals) on normalized text, optional direction, amount range, and currency, target category or classification (for example Transfer), priority, enabled.
- **Acceptance criteria:** 1. Rules apply to imports and manual entry suggestions in priority order. First match wins. 2. A "test rule" panel shows how many recent transactions would match. 3. Regular expressions are not accepted. 4. Rule changes never retroactively alter committed expenses (an optional "apply to uncategorized existing expenses" action is P1, previewed first).

#### CATEGORY-003 · Explainable suggestions
- **Priority:** P0
- **Acceptance criteria:** Every suggested category displays its source (Rule, History, AI, or None) and a human-readable reason. History suggestions require ≥ 2 prior user-confirmed occurrences with ≥ 70% agreement for the same normalized payee or description.

#### CATEGORY-004 · Learn from corrections
- **Priority:** P0
- **Acceptance criteria:** When a user changes a suggested category, the UI offers "Always categorize transactions like this as …". Accepting creates a prefilled rule the user can edit before saving. The correction is recorded (INV-23).

### 7.11 Bank Statement Import (IMPORT)

#### IMPORT-001 · Upload statement
- **Priority:** P0 · **Permissions:** `imports.run` · **Dependencies:** ACCOUNT-001
- **Acceptance criteria:** 1. Accepts CSV, TSV, semicolon-separated text, and XLSX up to 10 MB (configurable). 2. Rejects XLS, XLSM, XLSB, ODS, and other types with a specific message. 3. Shows a warning if the identical file was already imported into the same account. 4. Upload progress and cancel. 5. Processing happens in the background. The user can leave and return.
- **Error scenarios:** Oversized file, empty file, password-protected XLSX, zip-bomb-like XLSX give a specific rejection, with nothing partially imported.

#### IMPORT-002 · Structure detection and column mapping
- **Priority:** P0
- **Acceptance criteria:** 1. Detected delimiter, encoding, and header row are shown and overridable. The first 20 raw rows are visible to pick the header row. 2. The user maps Date, Description, optional Payee, and either a signed Amount (with sign convention) or Debit and Credit columns, plus optional Currency, Balance, and Reference. 3. Mapping cannot proceed without a date and an amount source. 4. Preview of the first 20 normalized rows updates as the mapping changes.

#### IMPORT-003 · Normalization of dates and amounts
- **Priority:** P0
- **Acceptance criteria:** 1. If more than one date format fits all rows, the user must choose (no silent guess). Test: a file where all days ≤ 12. 2. Decimal and thousands separators are detected and shown for confirmation (`1.234,56` and `1,234.56` both parse to 1234.56). 3. Parentheses and trailing minus mean negative. 4. Amounts are exact (no floating-point conversion). 5. Missing currency uses the account currency. Other currencies are flagged.

#### IMPORT-004 · Validation and invalid rows
- **Priority:** P0
- **Acceptance criteria:** 1. Rows with unparseable dates or amounts, zero amounts, or both debit and credit are marked Invalid with a reason code and message. 2. Invalid rows are retained and visible, never silently dropped (INV-15). 3. The batch can be committed with invalid rows excluded. The counts of invalid rows remain in history.

#### IMPORT-005 · Duplicate detection
- **Priority:** P0
- **Acceptance criteria:** 1. Rows identical to already-committed rows in the same account (same date, direction, amount, normalized description, and same occurrence index in file) are marked Exact duplicate and excluded by default. 2. Near matches (±3 days, similar description, or matching a manual expense) are marked Possible duplicate with a link to the matching record, included by default, and highlighted. 3. Two identical transactions on the same day in the same file are both kept (occurrence index). 4. The user can override any duplicate decision.

#### IMPORT-006 · Classification of debits, credits, refunds, transfers
- **Priority:** P0
- **Acceptance criteria:** 1. Debits default to Expense. Credits default to Income (not an expense). A credit matching a recent expense payee is suggested as Refund. Rules can classify Transfers. 2. Only Expense and Refund rows marked Include create expense records (INV-18). 3. Transfers never count as spending or income. 4. Unclassified rows must be classified or excluded before commit. 5. The review shows totals by classification per currency.

#### IMPORT-007 · Review and bulk editing
- **Priority:** P0
- **Acceptance criteria:** Paginated review with filters (Invalid, Duplicates, Unclassified, Uncategorized, suggestion source). Multi-select bulk actions: set category, set classification, include or exclude. Each suggestion shows its reason. Corrections can create rules (CATEGORY-004). Review state is saved, so leaving and returning resumes.

#### IMPORT-008 · Confirm and commit
- **Priority:** P0
- **Acceptance criteria:** 1. The confirmation dialog summarizes the rows to be created as expenses and refunds (count and totals per currency) and the excluded, invalid, and duplicate counts. 2. Commit creates all expenses in one transaction. Either all or none are created. 3. Retrying a commit after a crash never creates duplicate expenses (INV-19). 4. Budgets and analytics reflect the new expenses after completion. 5. Audited.

#### IMPORT-009 · Import history
- **Priority:** P0
- **Acceptance criteria:** List of batches with account, file name, uploaded by, dates, status, and counts (total, valid, invalid, duplicates, included, committed). Batch detail shows every row with its final decision and resulting expense link. Admins can download the original file while retained.

#### IMPORT-010 · Saved mapping templates
- **Priority:** P1
- **Acceptance criteria:** After a successful import, offer "Save this mapping for <account>". Future uploads with the same header signature preselect it.

#### IMPORT-011 · Revert committed import
- **Priority:** P1 · **Permissions:** `imports.revert`
- **Acceptance criteria:** Soft-deletes expenses created by the batch. Expenses modified after commit require per-row confirmation. The batch is marked Reverted. Audited. Re-importing the file afterwards is not blocked by duplicate detection.

### 7.12 Budgets (BUDGET)

#### BUDGET-001 · Define monthly budgets
- **Priority:** P0 · **Permissions:** `budgets.manage`
- **Acceptance criteria:** 1. Create an overall monthly budget or a per-category monthly budget with currency and limit (> 0). 2. One active budget per (category or overall, currency). 3. Effective from a chosen month. 4. Limit changes apply from the chosen month forward. Past months keep their limits (budget periods).

#### BUDGET-002 · Budget status
- **Priority:** P0
- **Expected behavior:** For the selected month: limit, spent (expenses − refunds, INV-21), remaining (limit − spent, may be negative), percent used, and over-budget indicator.
- **Acceptance criteria:** 1. Transfers never count. 2. Refunds reduce spent. 3. Expenses in other currencies are excluded and reported ("2 expenses in EUR not included"). 4. The month boundary uses the workspace time zone for "current month", while expense dates are calendar dates. 5. Over-budget is shown when spent > limit. Warning at ≥ 80% (Provisional). 6. Indicators are not conveyed by color alone (icon and text).

#### BUDGET-003 · Budget history
- **Priority:** P1
- **Acceptance criteria:** A per-budget monthly history chart and table of limit vs spent for the last 12 months.

### 7.13 Insights (INSIGHT)

#### INSIGHT-001 · Dashboard
- **Priority:** P0
- **Expected behavior:** Per currency cards for the selected period: Total invoiced, Total collected, Outstanding receivables (as of today), Overdue balance (as of today), Expenses recorded (net of refunds). Lists: overdue invoices, recent payments, budgets near or over limit, new recurring candidates.
- **Acceptance criteria:** 1. Each card has a tooltip with its definition. 2. Any "collected minus expenses" figure is labeled "Cash collected minus recorded expenses — not accounting profit". 3. No cross-currency totals. 4. Period presets: this month, last month, last 3 months, year to date, last 12 months, custom range. 5. Empty states guide first actions (create invoice, import statement).

#### INSIGHT-002 · Monthly spending trends
- **Priority:** P0
- **Acceptance criteria:** Bar or line chart of net expenses per month (12 months), per currency, optional category filter. Values match the expense list totals for the same filters exactly.

#### INSIGHT-003 · Category breakdown
- **Priority:** P0
- **Acceptance criteria:** Breakdown (donut or bar with table) of net spending by category for the period and currency. Percentages sum to 100% (rounding residue assigned to the largest category). Table alternative for accessibility.

#### INSIGHT-004 · Budget performance
- **Priority:** P0
- **Acceptance criteria:** For the selected month, all budgets with limit, spent, remaining, and percent. Sortable by percent used.

#### INSIGHT-005 · Recurring payments and subscription candidates
- **Priority:** P0
- **Expected behavior:** List of recurring candidates detected by the deterministic detector (Architecture §13.7) with payee, cadence, typical amount and range, occurrences, last seen, next expected date, confidence, and evidence (linked transactions).
- **Acceptance criteria:** 1. Wording is "Possible recurring payment". The product never states that a candidate *is* a subscription. 2. The user can Confirm (mark as recurring) or Dismiss. 3. A dismissed candidate does not reappear unless ≥ 2 new occurrences appear. 4. Detection needs ≥ 3 occurrences (≥ 2 for yearly, low confidence). 5. No action is ever taken on external accounts.

### 7.14 Exports (EXPORT)

#### EXPORT-001 · Excel export of views
- **Priority:** P0 · **Permissions:** `exports.run`
- **Acceptance criteria:** 1. Export the invoice list, payments list, expense list (with current filters), budget status, and category breakdown to XLSX. 2. Columns include currency code, dates as Excel dates (ISO format display), amounts as numeric cells formatted to currency precision, category, descriptions, source (manual, import batch ID and row), and status. 3. Text cells beginning with `=`, `+`, `-`, `@`, tab, or carriage return are neutralized (formula-injection test). 4. Large exports (> 5,000 rows) run in the background with a download link valid for 7 days. 5. Audited.

#### EXPORT-002 · CSV export
- **Priority:** P1
- **Acceptance criteria:** Same data as EXPORT-001 in UTF-8 CSV with BOM option, with the same formula-injection neutralization.

#### EXPORT-003 · Full workspace data export
- **Priority:** P1 · **Permissions:** `data_export.full`
- **Acceptance criteria:** A ZIP with a JSON file per entity type (versioned, documented schema), CSV equivalents, all stored files, and a manifest with checksums. Generated in the background. Download expires after 7 days. Audited.

### 7.15 Integrations and API (INTEGRATION, API)

> All P1. **No integration is active by default.** Finance OS is fully usable without them.

#### API-001 · REST API v1 with OpenAPI documentation
- **Priority:** P1
- **Acceptance criteria:** 1. Endpoints under `/api/v1` as planned in Architecture §14.3. 2. OpenAPI 3.1 document at `/api/v1/openapi.json`, matching the committed snapshot. 3. Errors in RFC 9457 format with a request ID. 4. Keyset pagination. 5. Cross-workspace IDs return 404. 6. Rate limits return 429 with `Retry-After`.

#### INTEGRATION-001 · Create and manage connections
- **Priority:** P1 · **Permissions:** `integrations.manage`
- **Acceptance criteria:** 1. Create a connection (type Agency OS or Generic) with name, scopes (checkboxes: `customers:read`, `customers:write`, `invoices:read`, `invoices:write_draft`, `payments:read`, `expenses:read`), and share policy (invoice events for linked customers only or all, include payment method and reference yes/no). 2. Status shown: Pending, Active, Degraded, Revoked. 3. Audited.

#### INTEGRATION-002 · API keys
- **Priority:** P1
- **Acceptance criteria:** 1. The key is shown exactly once with a copy button and the warning "You won't see this again". 2. Only a prefix is visible afterwards. 3. Keys can be revoked (immediate 401) and rotated. 4. Last-used time is displayed. 5. Keys cannot obtain permissions beyond their scopes or beyond the Member role, and cannot issue or void invoices.

#### INTEGRATION-003 · Customer upsert from Agency OS
- **Priority:** P1 · **Scope:** `customers:write`
- **Acceptance criteria:** 1. Upsert keyed by connection and external ID. It creates the customer or updates allowed fields. 2. Requires an `Idempotency-Key`. Replays return the same result. 3. No automatic merge by email. Finance OS users can link an external reference to an existing customer manually. 4. Each upsert is audited with actor = API credential.

#### INTEGRATION-004 · Draft invoice request from Agency OS
- **Priority:** P1 · **Scope:** `invoices:write_draft`
- **Acceptance criteria:** 1. Creates a **Draft** invoice for a mapped customer with proposed lines and an external context reference. 2. It never issues. A Finance OS user reviews and issues. 3. Notifies Finance OS users in-app ("New draft from Agency OS").

#### INTEGRATION-005 · Outbound webhook events
- **Priority:** P1
- **Acceptance criteria:** 1. Events `invoice.issued`, `payment.recorded`, `invoice.partially_paid`, `invoice.paid`, `invoice.overdue`, `invoice.voided`, `payment.voided` with the envelope from Architecture §15.3. 2. Signed with HMAC-SHA256 (`webhook-id`, `webhook-timestamp`, `webhook-signature`). 3. Only events for linked customers unless the share policy says all. 4. Payloads never contain expense, bank, budget, or attachment data. 5. Events for changes committed while the peer is down are delivered after recovery (retries up to about 3–4 days).

#### INTEGRATION-006 · Delivery log, test event, redelivery
- **Priority:** P1
- **Acceptance criteria:** Admins see each delivery (event type, time, attempts, last status code, sanitized error) for 30 days, can send a test event, and can redeliver dead deliveries. After sustained failure the connection is Degraded and Owners and Admins are notified.

#### INTEGRATION-007 · Revoke connection
- **Priority:** P1
- **Acceptance criteria:** Revoking immediately invalidates keys, stops deliveries, and cancels pending ones. External references are kept read-only. Audited. Re-connecting requires a new setup.

### 7.16 AI Assistance (AI)

> P1. Off unless the operator enables AI at the instance level **and** a workspace Owner or Admin configures it.

#### AI-001 · Configure AI provider with disclosure
- **Priority:** P1 · **Permissions:** `ai.configure`
- **Acceptance criteria:** 1. Hidden when `AI_FEATURES_ENABLED=false`. 2. Provider type (OpenAI-compatible endpoint, including local servers, or Anthropic), base URL, model, and API key (stored encrypted and never shown again). 3. A disclosure lists exactly which fields are sent and to which provider, and must be accepted before enabling any feature. 4. "Test connection" button. 5. Disable at any time. Disabling stops all AI calls immediately. 6. All members see whether AI is enabled and which provider is used.

#### AI-002 · AI category suggestions for imports
- **Priority:** P1 · **Dependencies:** AI-001, IMPORT-007
- **Acceptance criteria:** 1. Runs only for rows without rule or history suggestions. 2. Suggestions are labeled "AI suggestion" with a short rationale and are visually distinct. 3. Only category IDs from the workspace list are accepted. Invalid output is ignored. 4. Provider errors or timeouts never block the import. 5. Nothing is committed without the user's review confirmation. 6. Usage log shows date, feature, item counts, and status (no content).

### 7.17 Audit and Operations (AUDIT, OPS, DATA)

#### AUDIT-001 · Audit log
- **Priority:** P0 · **Permissions:** `audit.read`
- **Acceptance criteria:** 1. Records all actions listed in Architecture §21.4 with actor, time, entity, summary, and a redacted change set. 2. Filterable by actor, action, entity, and date. 3. Cannot be edited or deleted through the app (or by the app's normal database writes). 4. No secrets or full financial line content in audit details.

#### OPS-001 · Health checks
- **Priority:** P0
- **Acceptance criteria:** `/api/health/live` returns 200 when the process runs. `/api/health/ready` returns 200 when the DB is reachable, migrations are current, and storage is writable. It reports `degraded` if the worker heartbeat is stale and 503 if the database is unavailable. No sensitive data appears in responses.

#### OPS-002 · Configuration validation
- **Priority:** P0
- **Acceptance criteria:** At startup, required environment variables are validated. Missing or weak secrets, an invalid `DATABASE_URL`, an unwritable storage path, or an invalid `REGISTRATION_MODE` stop the process with a clear message naming the variable (never its value). Optional subsystems (SMTP, OAuth, AI) log whether they are enabled.

#### DATA-001 · Delete user account
- **Priority:** P1
- **Acceptance criteria:** Allowed only if the user is not the last Owner of any workspace. Removes identity, sessions, and memberships. Attribution in workspaces becomes "Deleted user". Requires password re-entry. Audited in affected workspaces.

---

## 8. User Workflows

### 8.1 First-time setup (operator and first user)

1. The operator installs Finance OS (README), sets secrets, `APP_URL`, `DATABASE_URL`, and optionally SMTP.
2. Migrations run. App and worker start. `/api/health/ready` returns OK.
3. The operator opens the app. With zero users, the sign-up page is available (AUTH-001).
4. The first user registers, and their personal workspace is created (WORKSPACE-001).
5. Onboarding: choose the default currency and time zone, then optionally create a business workspace and fill in the business profile and logo (PROFILE-001/002), confirm the numbering format (NUMBER-001), add tax rates (TAX-001), and add a financial account (ACCOUNT-001).
6. An empty-state dashboard offers: "Create your first invoice" and "Import a bank statement".

### 8.2 User registration through invitation

```mermaid
sequenceDiagram
    autonumber
    actor Admin
    participant FOS as Finance OS
    participant Mail as SMTP (optional)
    actor Invitee
    Admin->>FOS: Invite email with role Member
    FOS->>FOS: Create invitation (48 h, single use) and audit
    alt SMTP configured
        FOS->>Mail: Send invitation email
        Mail-->>Invitee: Email with link
    else SMTP not configured
        FOS-->>Admin: Show copyable link and warn to share privately
        Admin-->>Invitee: Share link out of band
    end
    Invitee->>FOS: Open link
    alt Has an account
        FOS->>Invitee: Sign in, then accept
    else New user
        FOS->>Invitee: Register (allowed by invitation even in invite_only mode)
        FOS->>Invitee: Verify email (if SMTP)
    end
    FOS->>FOS: Check expiry, unused, email match, then create membership
    FOS-->>Invitee: Redirect to workspace dashboard
```

### 8.3 Workspace creation

User menu, "New workspace", enter name and slug, choose kind (Business) and default currency and time zone. The workspace is created with the user as Owner, default categories are seeded, and the profile onboarding starts.

### 8.4 Daily: create and issue an invoice

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant UI as Invoice editor
    participant S as Server
    participant DB as PostgreSQL
    U->>UI: New invoice, pick customer
    UI->>UI: Live preview with shared calculation function
    U->>UI: Add lines, discount and taxes
    UI->>S: Save draft (version, idempotency key)
    S->>S: Validate, authorize and recompute totals
    S->>DB: Upsert draft and lines
    U->>UI: Issue
    UI->>S: Issue invoice (version)
    S->>DB: BEGIN, lock counter row, assign number, snapshot, totals, outbox, audit, COMMIT
    S-->>UI: Issued INV-2026-014
    U->>UI: Download PDF
    UI->>S: GET PDF
    S-->>U: PDF rendered from snapshot
```

### 8.5 Daily: record a partial payment

1. Open the invoice (Pending), then "Record payment".
2. The form prefills the customer, currency, and an allocation to this invoice equal to the full balance. The user edits the amount to 40,000.00, picks the date and method, and enters a reference.
3. Submit. The server locks the invoice, re-checks the balance, and saves the payment and allocation atomically.
4. The invoice shows Partially paid with balance 60,000.00. Payment history lists the entry.
5. Later payments repeat this flow. When the balance reaches 0, the status becomes Paid.

### 8.6 Monthly: import a bank statement

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant W as Web
    participant J as Worker
    participant DB as PostgreSQL
    U->>W: Upload statement.csv for account Main Bank
    W->>W: Validate size and type, hash file, store file
    W->>DB: Create import batch (UPLOADED)
    W->>J: Enqueue import.parse
    J->>DB: Detected structure, NEEDS_MAPPING
    U->>W: Confirm header row and map columns, choose date format
    W->>J: Enqueue import.validate
    J->>DB: Normalize, validate, fingerprint, detect duplicates, suggest categories, IN_REVIEW
    U->>W: Review rows, fix categories, mark transfer, exclude duplicates
    U->>W: Confirm import
    W->>J: Enqueue import.commit
    J->>DB: One transaction creates expenses and marks COMPLETED
    J->>J: Enqueue recurring detection
    W-->>U: Import complete with counts and link to expenses
```

### 8.7 Export

Open the expenses list, apply filters, then "Export to Excel". Small exports download immediately. Large exports show "Preparing export…" and a notification and link when ready (valid 7 days).

### 8.8 Settings

Workspace settings (WORKSPACE-007), business profile, numbering, taxes, categories and rules, financial accounts, members and invitations, integrations (P1), AI (P1), data (export, deletion), and personal account (sessions, password, 2FA in P1).

### 8.9 Integration setup (P1)

As in Architecture §16.2: create the connection in Finance OS, copy the API key and webhook secret once, configure Agency OS, enter the Agency OS receiver URL, send a test event, and the connection becomes Active.

### 8.10 Error recovery workflows

| Situation | Recovery |
|---|---|
| Invoice issued with a mistake | Void (after reversing allocations if any), then "Create corrected copy", then issue the new invoice with a new number. |
| Payment recorded on the wrong invoice | Reverse that allocation, then allocate the unapplied credit to the correct invoice. |
| Payment recorded twice | Void the duplicate payment (reason required). |
| Import committed with the wrong mapping | Revert the batch (P1), then re-import with the corrected mapping. In the MVP, delete the created expenses via filter (source = that batch) and re-import. |
| Import job failed | The batch shows Failed with a reason, and the user can retry or re-upload. Nothing partial is committed. |
| Webhook endpoint down | Automatic retries. After failure, the connection is Degraded, and the user fixes the endpoint and re-enables or redelivers. |
| Concurrent edit conflict | Reload the latest version, re-apply the changes, save. |
| Lost password without SMTP | Operator reset procedure (planned, OQ-07). |

---

## 9. User Roles and Permissions

| Capability | Owner | Admin | Member | Viewer |
|---|:-:|:-:|:-:|:-:|
| View all workspace financial data and reports | ✓ | ✓ | ✓ | ✓ |
| Export views (Excel and CSV) | ✓ | ✓ | ✓ | ✓ |
| Create and edit customers | ✓ | ✓ | ✓ | — |
| Delete unreferenced customers | ✓ | ✓ | — | — |
| Create, edit, and delete draft invoices | ✓ | ✓ | ✓ | — |
| Issue invoices | ✓ | ✓ | ✓ | — |
| Void invoices, edit due date of issued invoices | ✓ | ✓ | — | — |
| Record payments and allocations | ✓ | ✓ | ✓ | — |
| Void payments, reverse allocations | ✓ | ✓ | — | — |
| Manage expenses, categories, rules, accounts, budgets | ✓ | ✓ | ✓ | — |
| Run imports | ✓ | ✓ | ✓ | — |
| Revert imports, download source statements | ✓ | ✓ | — | — |
| Business profile, numbering, taxes, workspace settings | ✓ | ✓ | — | — |
| Invite, change roles of, and remove non-owner members | ✓ | ✓ | — | — |
| Manage Owners, transfer ownership, delete workspace | ✓ | — | — | — |
| Integrations and API keys (P1) | ✓ | ✓ | — | — |
| AI configuration (P1) | ✓ | ✓ | — | — |
| Full workspace export (P1) | ✓ | ✓ | — | — |
| Read audit log | ✓ | ✓ | — | — |

Product-specific permission rules:

1. Nobody can change their own role. Admins cannot affect Owners. The last Owner is protected (INV-22, INV-24).
2. All members (including Viewers) see all financial data of the workspace. Per-record or per-module visibility restrictions are not supported in the MVP (OQ-05).
3. Integration keys are capped at Member permissions intersected with their scopes, and can never issue or void.
4. Permission failures show a clear message ("Only Admins and Owners can void invoices") and are enforced on the server.

---

## 10. Interface Requirements

### 10.1 Navigation

Persistent sidebar (desktop) or bottom bar and drawer (mobile) inside a workspace:

- **Dashboard**
- **Invoices** (Invoices, Payments, Customers)
- **Expenses** (Expenses, Imports, Budgets, Recurring)
- **Reports** (Trends, Categories, Budget performance)
- **Settings**

Top bar: workspace switcher, global search (customers, invoices by number, expenses by payee) (P1), user menu. Personal workspaces may hide the Invoices group (P1 preference).

### 10.2 Key pages

| Page | Key components |
|---|---|
| Dashboard | Per-currency metric cards with definitions, overdue list, budgets at risk, recent payments, recurring candidates |
| Invoice list | Data table (TanStack) with status chips, filters, search, summary row per currency |
| Invoice editor | Customer combobox (inline create), dates, currency, sortable lines (dnd-kit + keyboard), tax multi-select per line, discount control, totals panel, live preview pane, Save and Issue actions |
| Invoice detail | Document view, status, payment history, actions (PDF, record payment, void, duplicate) |
| Payment form | Customer, amount, currency, date, method, reference, allocation table with auto-distribute, unapplied credit indicator, duplicate warning |
| Customers | List, detail with balances per currency and credit |
| Expenses | List with filters, quick-add drawer, bulk recategorize |
| Import wizard | Steps: Upload, Structure, Mapping, Review, Confirm, Result. Progress persisted. |
| Import history | Batches with counts and status. Batch detail with row outcomes. |
| Budgets | Month selector, budget cards with progress (text and icon, not color only) |
| Recurring | Candidate list with evidence drawer, Confirm or Dismiss |
| Settings | Sections listed in §8.8 |

### 10.3 Design system

- shadcn/ui and Radix foundations restyled into a **product-specific** system: neutral, high-legibility, restrained color used for status semantics, tabular numerals for all amounts, right-aligned numeric columns, consistent currency formatting (`Intl.NumberFormat` with the currency's minor units, display only).
- No decorative animation. Motion only to clarify state changes, and it respects `prefers-reduced-motion`.
- Light and dark themes (P1 for dark).

### 10.4 Responsive behavior

Fully usable from 360 px width. Tables collapse into stacked cards on small screens. The invoice editor uses a preview toggle on mobile. Touch targets ≥ 44 px.

### 10.5 Loading, empty, and error states

- **Loading:** skeletons for lists and cards, with streaming server rendering where possible. Buttons show pending state and are disabled during submission (no double submission).
- **Empty:** every list has an explanatory empty state with the primary next action.
- **Errors:** inline field errors (form), toast plus persistent banner for action failures, segment-level error boundary with "Try again" and the request ID for unexpected errors, and a "Not found" page for missing or foreign resources.
- **Background work:** imports and exports show status chips and notify on completion.

### 10.6 Accessibility

Target WCAG 2.2 AA: keyboard operability (including line reordering), visible focus, labels for all inputs, color contrast, charts with data-table alternatives, status conveyed by text and icon, and automated axe checks in E2E.

---

## 11. Data Requirements

Deeper modeling: Architecture §11. This section lists product-level fields and validation.

| Entity | Required fields | Optional fields | Key validation |
|---|---|---|---|
| Workspace settings | time zone, default currency, rounding mode | locale, date format, week start | IANA time zone. ISO 4217 currency. |
| Business profile | legal name (to issue) | display name, email, phone, address, website, tax IDs, logo, defaults | email and URL formats, ISO 3166 country |
| Customer | type, display name | company, emails, phone, billing address, tax IDs, default currency, notes | name ≤ 200 chars, email format |
| Tax rate | name, percent | description, default flag | 0 ≤ percent ≤ 100, ≤ 4 decimals |
| Invoice (to issue) | customer, invoice date, due date, currency, ≥ 1 line | discount, notes, terms, payment instructions, internal note | due ≥ invoice date. Discount ≤ subtotal. |
| Invoice line | description, quantity, unit price | tax rates | quantity > 0, unit price ≥ 0, ≤ 4 decimals |
| Payment | customer, amount, currency, date, method | reference, notes, allocations | amount > 0 at currency precision. Allocation rules (INV-13/14). |
| Financial account | name, type, currency | institution, last 4 digits | never a full account number |
| Expense | kind, amount, currency, date, category | payee, description, method, account, notes, attachments, recurring | amount > 0 at currency precision |
| Category | name | color, icon, order | unique (case-insensitive) among active |
| Rule | field, match type, pattern, target | direction, amount range, currency, priority | no regex. Pattern 1–200 chars. |
| Budget | scope (overall or category), currency, monthly limit, effective month | alert threshold | limit > 0 |
| Import batch | account, file | mapping template | size and type limits |

**Data retention requirements:** Architecture §23.5.

**Data import sources (MVP):** manual entry. CSV, TSV, and XLSX bank statements. Agency OS customer and draft invoice API (P1).

**Data export requirements:** Excel (P0), CSV (P1), full workspace JSON, CSV, and files archive (P1). All exports preserve currency codes, exact amounts, ISO dates, categories, and source references.

---

## 12. Business Rules

### 12.1 Calculation (authoritative definition: Architecture §13.2)

- Amounts are decimal-exact and rounded to currency minor units with the workspace rounding mode (default half up, meaning away from zero).
- Line subtotal = round(quantity × unit price).
- Discount (invoice-level, percent or fixed) is allocated to lines proportionally by largest remainder.
- Tax per rate = round(Σ taxable amounts of lines carrying the rate × rate %). There are no compound taxes.
- Total = subtotal − discount + Σ taxes. Amount paid = Σ active allocations. Balance = total − amount paid.

### 12.2 Invoice status rules

| Display status | Rule |
|---|---|
| Draft | Not issued |
| Void | Issued, then voided |
| Paid | Issued, balance = 0 (including total = 0) |
| Overdue | Issued, balance > 0, and today (workspace time zone) > due date. Shows a "partially paid" cue if amount paid > 0. |
| Partially paid | Issued, 0 < amount paid < total, not overdue |
| Pending | Issued, amount paid = 0, not overdue |

A payment record existing does **not** make an invoice Paid. Only balance = 0 does. An invoice is not overdue *on* its due date, only after it.

### 12.3 Lifecycle rules

- Draft → Issued → Void only. Issued financial content is immutable (due date and internal note excepted).
- Void requires zero active allocations and a reason.
- Numbers: assigned at issue, unique per workspace, gap-free per series and year, never reused. The year comes from the invoice date.
- Payments: never deleted. Voiding reverses all allocations. Allocations are immutable and reversed by timestamp.

### 12.4 Expense, import, and budget rules

- Imported debits are not automatically expenses until the user confirms the import. Only Expense and Refund rows that are included become expense records.
- Transfers are excluded from spending, income, and budgets. Income credits are not expenses.
- Refunds reduce spending in the month of the refund date.
- Budget spent = expenses − refunds in the budget currency (and category). Other currencies are excluded and reported.
- Duplicate rules: exact duplicates are excluded by default. Possible duplicates are flagged and included by default. Identical same-file rows are distinct by occurrence.
- Imported data is never silently discarded.

### 12.5 Currency rules

- Every amount has a currency. Totals are per currency. There is no automatic conversion.
- A payment can be allocated only to invoices in the same currency.
- Budgets are per currency.

### 12.6 Edge cases (business)

- Invoice total of 0 (fully discounted) is issued as Paid. No payment is needed.
- A payment larger than all open invoices is allowed, and the remainder is unapplied credit.
- Due date edited to a later date: an Overdue invoice may return to Pending or Partially paid. A new `invoice.overdue` event may fire again if the new due date also passes.
- Back-dated invoice across a year boundary takes the earlier year's sequence (NUMBER-002).
- A customer archived after drafting still allows issuing, with a warning.
- A category archived while used in budgets: the budget is flagged and must be reassigned or ended.

---

## 13. Integration Requirements

| Integration | Mandatory? | Requirement |
|---|---|---|
| PostgreSQL 18 | **Mandatory** | Operator-provided database. |
| Persistent file storage | **Mandatory** | Local volume (S3-compatible P2). |
| SMTP | Optional | Enables verification, password reset email, invitation email, invoice email (P1), notifications. The UI lists which features are unavailable without it. |
| OAuth (GitHub, Google) | Optional (P1) | Sign-in only. |
| AI provider | Optional (P1) | Category suggestions. User-supplied key. Disclosure required. |
| Agency OS | Optional (P1) | Customer upsert and draft invoice requests inbound. Invoice and payment events outbound. Explicit setup, scopes, share policy, revocation. See INTEGRATION-001…007. |
| Viral Trend Analyzer | **None** | No integration planned. Generic export only. |
| Generic API clients | Optional (P1) | REST API v1 with workspace API keys. |

Every integration must have: permission scoping, input validation, error handling with user-visible status, audit, and revocation.

---

## 14. AI Requirements

| Aspect | Requirement |
|---|---|
| Features | P1: expense category suggestions during import review. P2 candidates: merchant name cleanup, receipt field extraction, spending summaries. |
| Availability | Instance flag `AI_FEATURES_ENABLED` (default false) **and** workspace configuration **and** per-feature toggle **and** accepted disclosure. |
| Configuration | Owner or Admin only. User-supplied credentials stored encrypted. Provider choices: OpenAI-compatible endpoint (including self-hosted local models) or Anthropic. |
| Data disclosure | Only transaction description (truncated, long digit runs masked), amount, direction, currency, and category names are sent. Never customers, invoices, account details, attachments, or identities. |
| Authority | Suggestions only. AI never sets amounts, totals, statuses, or balances, and never commits data without user review. |
| Fallback | AI disabled or failing means the deterministic rules and history suggestions still work. Import proceeds normally. |
| Validation | Structured output validated against a schema. Unknown or invalid category IDs are discarded. |
| Limitations | Suggestions may be wrong. They are clearly labeled. Prompt-injection attempts in descriptions can at most produce a wrong suggestion visible for review. |
| Transparency | Usage log (counts and status only) visible to Admins. Members can see that AI is enabled. |

---

## 15. Non-Functional Requirements

Targets marked **(provisional)** must be validated during implementation. They are not guarantees.

| Category | Requirement |
|---|---|
| **Security** | Threat model and mitigations in Architecture §22. OWASP ASVS Level 2 used as a review checklist (provisional, not a certification claim). Secure cookies, CSP, SSRF guard, upload validation, rate limits, secrets encrypted at rest, no secrets in logs. |
| **Privacy** | No telemetry. No outbound traffic without configuration. Full export (P1). Deletion paths documented. |
| **Performance** | List pages p95 server time ≤ 500 ms at the design envelope (Architecture §26.1) on a 2 vCPU / 4 GB host (provisional). Invoice preview update ≤ 150 ms (provisional). A 5,000-row statement goes from parse to review-ready in ≤ 60 s (provisional). |
| **Reliability** | No lost financial writes (transactions). No lost integration events after commit (outbox). Idempotent jobs. Graceful shutdown. |
| **Scalability** | Single instance by default. Stateless web tier that can scale out with shared storage (Architecture §26.7). |
| **Accessibility** | WCAG 2.2 AA target. Keyboard-complete flows. Automated axe checks. |
| **Maintainability** | Module boundaries enforced by lint. Domain logic pure and unit-tested. ADRs for significant decisions. Strict TypeScript, no `any` outside audited boundaries. |
| **Compatibility** | Node.js 24 LTS, PostgreSQL 18, the latest two versions of Chrome, Firefox, Safari, and Edge. Mobile Safari and Chrome. |
| **Data integrity** | Invariants INV-01…INV-28 enforced in code and, where specified, in the database. Concurrency tests in CI. |
| **Usability** | First invoice within 10 minutes of first sign-in for a new user in moderated tests (provisional). Plain-language status definitions. Explanations for every automatic suggestion. |
| **Internationalization** | Locale-aware number and date display. Currency minor units from ISO 4217. UI strings externalized for future translation (English only in MVP). |
| **Operability** | Health endpoints, structured logs, documented backup, restore, and upgrade. |

---

## 16. Error and Edge-Case Requirements

| # | Scenario | Required behavior |
|---|---|---|
| E1 | Invalid input (amount with too many decimals, bad dates) | Field-level errors. Nothing saved. |
| E2 | Duplicate submission (double-click, network retry) | Idempotency key gives a single record. The second response returns the original result. |
| E3 | Concurrent edits of the same draft, customer, or settings | Second save gets a conflict with a reload option. No silent overwrite. |
| E4 | Concurrent issue of many invoices | Unique, gap-free numbers (NUMBER-002). |
| E5 | Concurrent allocations exceeding balance | Exactly one succeeds (PAYMENT-003). |
| E6 | Permission failure (role or scope) | Server rejects with a clear message. UI hides unavailable actions but never relies on hiding. |
| E7 | Cross-workspace ID manipulation | "Not found". No data leaked. Isolation test suite. |
| E8 | Time zones: due date boundary, month boundary | Determined using the workspace time zone. Tests at 23:59 and 00:00 in UTC−12 and UTC+14 time zones. |
| E9 | Daylight-saving transitions | Business dates are calendar dates, so they are unaffected. Scheduled jobs use UTC with per-workspace date computation. |
| E10 | Malformed import (wrong delimiter, preamble lines, merged cells, empty rows, BOM, mixed encodings) | Detected and surfaced with override options. Bad rows marked invalid, never dropped. |
| E11 | Malicious import (zip bomb, macro file, formulas, huge row count) | Rejected or capped with a specific message. Formulas never evaluated. |
| E12 | Ambiguous date format | User must choose. No silent guess. |
| E13 | Missing data (no currency column, no payee) | Account currency default. Payee optional. Never fabricate values. |
| E14 | Failed integration delivery | Retries with backoff, then Degraded status and notification. No data loss within the retry horizon. |
| E15 | AI provider failure or invalid output | Ignored. Deterministic suggestions remain. Non-blocking notice. |
| E16 | Database unavailable | 503 page and API errors with retry guidance. Worker pauses and retries. No partial writes. |
| E17 | Storage full or unwritable | Uploads fail clearly. Readiness degraded. Existing data unaffected. |
| E18 | SMTP failure | The action still succeeds where possible (for example the invitation is created with a copyable link). Email failure is shown. |
| E19 | Member removed while a job they started is pending | The job fails safely with "authorization revoked" and no side effects. |
| E20 | Payment in a different currency than the invoice | Allocation blocked with an explanation. |
| E21 | Voiding an invoice with payments | Blocked until allocations are reversed. Guided flow. |
| E22 | Very large invoice (200 lines) | Supported. Beyond the cap, a clear limit message. |
| E23 | Year rollover during numbering | Handled by invoice-date year (NUMBER-002 criterion 5). |
| E24 | Re-importing an overlapping statement period | Exact duplicates excluded by default. Possible duplicates flagged. |
| E25 | Refund larger than month's expenses in a category | Spent may be negative. Percent used floors at 0%. Displayed clearly. |
| E26 | Logo file missing from storage | PDF renders without a logo. Warning logged. |
| E27 | Workspace slug changed while user has old link | "Not found". The workspace switcher still works. |

---

## 17. MVP Scope

### 17.1 P0 — Essential (first functional release)

- AUTH-001, 002, 003, 004, 007
- WORKSPACE-001, 002, 003, 004, 005, 007
- PROFILE-001, 002
- CUSTOMER-001, 002, 003, 004
- TAX-001, NUMBER-001, 002
- INVOICE-001 … 011
- PAYMENT-001 … 007
- ACCOUNT-001
- EXPENSE-001 … 006
- CATEGORY-001 … 004
- IMPORT-001 … 009
- BUDGET-001, 002
- INSIGHT-001 … 005
- EXPORT-001
- AUDIT-001, OPS-001, OPS-002

### 17.2 P1 — Important (next release)

AUTH-005 (OAuth), AUTH-006 (2FA), WORKSPACE-006 (ownership transfer), WORKSPACE-008 (workspace deletion), INVOICE-012 (duplicate), INVOICE-013 (email invoice), IMPORT-010 (mapping templates), IMPORT-011 (revert), BUDGET-003 (history), EXPORT-002 (CSV), EXPORT-003 (full export), API-001, INTEGRATION-001 … 007 (Agency OS), AI-001, AI-002, DATA-001, dark theme, global search, personal-workspace navigation preference, receipt EXIF stripping, background activity view.

### 17.3 P2 — Future enhancements

Credit notes and customer refunds. Recurring invoices. Quotes and estimates. Overdue reminder emails (INVOICE-014). Tax-inclusive pricing and per-line rounding option. Explicit FX rates for reporting. OFX, CAMT.053, and MT940 import. S3-compatible storage. Custom roles. Historical invoice import. Automatic recurring expense creation. Accounting software export formats. Metrics endpoint. Additional AI features. Translations.

---

## 18. Release Roadmap

No dates are committed. Releases ship when their exit criteria are met.

| Release | Theme | Contents | Exit criteria |
|---|---|---|---|
| **0.1 — Foundation** | Skeleton you can run | Repo setup, Docker Compose and native run, config validation, Better Auth with workspaces and roles, invitations, settings, audit log, health checks, CI with isolation-test harness | Isolation and permission suites green. Install from README by a fresh tester. |
| **0.2 — Invoicing core** | Get paid | Business profile, customers, taxes, numbering, drafts, live preview, issue, PDF, void, invoice list, receivables summary | Calculation, numbering, and concurrency suites green. Invoice E2E journeys pass. |
| **0.3 — Payments** | Track money in | Payments, allocations, partial payments, credit, void, payment history | Allocation invariants (property and concurrency tests) green |
| **0.4 — Expenses & import** | Track money out | Accounts, expenses, refunds, attachments, categories, rules, import pipeline, history | Import corpus suite green. No-data-loss checks. |
| **0.5 — Budgets & insights (MVP complete)** | Understand | Budgets, dashboard, trends, category breakdown, recurring candidates, Excel export | All P0 acceptance criteria verified. Security review done. **First public alpha.** |
| **0.6 — Connect** | Interoperate | REST API v1 and OpenAPI, API keys, Agency OS connection, webhooks with outbox, CSV export, full data export | Contract tests, webhook signature interop test with a reference verifier |
| **0.7 — Assist & harden** | Optional AI, security | AI suggestions, 2FA, OAuth, ownership transfer, workspace and account deletion, import revert, templates | Beta readiness review |
| **1.0 — Stable** | Production-ready | Stabilization, documentation, upgrade path guarantees | No known critical defects. Upgrade tested across 0.x releases. |

---

## 19. Acceptance and Definition of Done

A feature (requirement) is **done** only when all of the following are true:

1. **Functional behavior verified** against every acceptance criterion, with automated tests where feasible and documented manual checks otherwise.
2. **Validation complete**: all inputs validated server-side with Zod. Money as decimal strings. Error messages clear.
3. **Permission checks verified**: role matrix tests for the feature. Cross-workspace isolation tests added to the registry.
4. **Relevant tests written**: unit (domain logic), integration (database and transactions), component (UI states), and E2E if part of a critical journey. Regression test for any bug fixed.
5. **Error states handled**: loading, empty, error, conflict, and permission states implemented.
6. **Security considered**: threat review of new inputs, outputs, files, and outbound calls. No secrets in logs. Audit events added for sensitive actions.
7. **Accessibility checked**: keyboard path and axe scan clean for new UI.
8. **Documentation updated**: PRD and Architecture changes if behavior or design changed, README if setup or usage changed, OpenAPI snapshot if the API changed, migration notes if the schema changed.
9. **Migrations reviewed**: non-destructive, tested from empty and from the previous release.
10. **No known critical regressions**: full CI green (lint, typecheck, unit, integration, isolation, E2E).
11. **Invariants intact**: no change weakens an `INV-xx` rule without an approved ADR.

---

## 20. Success Metrics

Finance OS has **no telemetry**, so metrics are gathered through tests, moderated usability sessions, voluntary community feedback, and the public repository. The project never collects usage data from instances.

| Area | Metric | Target (provisional) | How measured |
|---|---|---|---|
| Correctness | Open confirmed calculation, allocation, or numbering defects | 0 | Issue tracker label `financial-correctness` |
| Correctness | Invariant and concurrency suites | 100% passing on main | CI |
| Efficiency | Time to issue an invoice for an existing customer | ≤ 2 min median | Moderated usability tests |
| Efficiency | Time from first sign-in to first issued invoice | ≤ 10 min median | Usability tests |
| Import quality | Share of rows pre-categorized (rules + history) on the 2nd monthly import of the same account | ≥ 70% | Usability tests with synthetic and volunteer data, measured locally by the participant |
| Import safety | Rows lost or silently altered during import | 0 | Import corpus tests |
| Self-hosting | Fresh install success following the README only | ≥ 90% of testers | Install test sessions and community reports |
| Upgrades | Failed upgrades reported per release | 0 critical | Issue tracker |
| Security | Time to fix reported high or critical vulnerabilities | Fix or mitigation within 14 days of confirmation | Security advisory records |
| Community | Issues receiving a first response | ≤ 7 days | GitHub (public data) |
| Accessibility | Critical axe violations on key pages | 0 | CI E2E |

Vanity metrics (stars, downloads) may be observed but are never used as goals.

---

## 21. Assumptions and Open Questions

| ID | Question | Current assumption | Impact | Recommended resolution | Owner approval needed? |
|---|---|---|---|---|---|
| OQ-01 | Project license | **Resolved (2026-12-07): Apache-2.0**, LICENSE file added | Contribution and fork terms | — | Decided by owner |
| OQ-02 | Can Members void invoices or payments? | No, Admin+ only | Workflow friction for small teams | Keep Admin+ for MVP. Revisit with custom roles (P2). | Yes |
| OQ-03 | Default rounding mode and tax rounding level | Half up. Tax rounded per rate per invoice. | Totals may differ by a minor unit from tools that round per line | Keep as default. Offer per-line option (P2). | Yes |
| OQ-04 | Invoice number year source | Invoice date year | Back-dated invoices across years use the previous year's counter | Keep. Show a notice. | Yes |
| OQ-05 | Should some members be restricted from viewing bank or expense data in business workspaces? | No, all members see all workspace data | Privacy in mixed-use workspaces | Recommend separate workspaces for sensitive data. Consider module-level visibility in P2. | Yes |
| OQ-06 | Personal and business data in one workspace? | Allowed, but personal workspace is separate by default | Report clarity | Keep separate by default. | No |
| OQ-07 | Password recovery when SMTP is not configured | Operator command-line reset (to be implemented) | Lockout risk on SMTP-less instances | Design the admin command in 0.1. Document it in README. | No |
| OQ-08 | Credit notes vs void-and-reissue | Void and reissue in MVP | Some jurisdictions expect credit notes | Add credit notes in P2 if users need them. | Yes |
| OQ-09 | Invitation expiry duration | 48 h | Usability vs security | Keep 48 h, make it configurable later. | No |
| OQ-10 | Upload size limits (10 MB statements and receipts, 2 MB logo) | As stated, configurable by operator | Large statement files | Validate with real-world samples (synthetic) during 0.4. | No |
| OQ-11 | Supported PDF scripts (RTL, CJK) | Latin, Cyrillic, Greek in MVP | Non-Latin users | Evaluate font bundling and RTL support during 0.2. | No |
| OQ-12 | XLS (legacy) import support | Not supported | Some banks still export .xls | Ask users to re-save as XLSX/CSV. Reconsider with a safe parser. | No |
| OQ-13 | Overall vs category budget interaction | Independent (overall includes all categories) | Users may expect categories to sum to overall | Show the unbudgeted remainder in the UI. | No |
| OQ-14 | Workspace deletion grace period | 7 days | Recovery window vs data minimization | Keep 7 days. Configurable later. | No |
| OQ-15 | Agency OS contract details (exact endpoints and fields on the Agency OS side) | As drafted in Architecture §15–16 | Integration compatibility | Align with the Agency OS repository's documentation before 0.6. | Yes (cross-project) |
| OQ-16 | Better Auth organization-plugin custom-role API and invitation options | As described in Architecture §21 (Verify) | Implementation approach for Viewer role | Technical spike at the start of 0.1. | No |
| OQ-17 | Project domain, security contact, repository URL | Unknown. Placeholders used. | README links, Problem Details `type` URIs | Owner provides before public release. | **Yes** |

**Standing assumptions:** single currency per invoice; tax-exclusive prices; no FX conversion; users are responsible for jurisdictional tax correctness and record-retention obligations; English-only UI in MVP; target scale per Architecture §26.1.

---

*End of PRD.md*
