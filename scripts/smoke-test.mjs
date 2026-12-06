// Smoke test for a running Finance OS instance (used by CI against Docker Compose).
// Usage: node scripts/smoke-test.mjs [baseUrl]
// WARNING: creates a user. Run it only against a fresh, empty instance.
const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
let failures = 0;
const check = (ok, label, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

async function waitForReady(timeoutMs = 180_000) {
  const until = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < until) {
    try {
      const r = await fetch(`${base}/api/health/ready`);
      const body = await r.json();
      last = JSON.stringify(body);
      if (r.ok && body.status === "ok") return body;
    } catch (error) {
      last = String(error);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`Instance not ready: ${last}`);
}

const ready = await waitForReady();
check(ready.checks.database === "ok" && ready.checks.worker === "ok" && ready.checks.storage === "ok", "readiness: database, migrations, worker, storage", JSON.stringify(ready.checks));

const origin = { "content-type": "application/json", origin: base };
const email = `smoke-${Date.now()}@example.test`;
const signUp = await fetch(`${base}/api/auth/sign-up/email`, {
  method: "POST",
  headers: origin,
  body: JSON.stringify({ name: "Smoke Test", email, password: "smoke-test-password-123" }),
});
check(signUp.ok, "first user can register (bootstrap)", `HTTP ${signUp.status}`);
const cookie = signUp.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

const home = await fetch(`${base}/`, { headers: { cookie }, redirect: "manual" });
const location = home.headers.get("location") ?? "";
check(location.startsWith("/w/"), "personal workspace created", location);
const workspace = location;

const pages = ["", "/invoices", "/invoices/new", "/customers", "/payments", "/payments/new", "/expenses", "/expenses/new", "/budgets", "/settings", "/settings/profile", "/settings/members", "/settings/audit"];
for (const page of pages) {
  const r = await fetch(`${base}${workspace}${page}`, { headers: { cookie } });
  const html = await r.text();
  check(r.ok && !/Something went wrong|Application error/.test(html), `page ${workspace}${page}`, `HTTP ${r.status}`);
}

const anon = await fetch(`${base}${workspace}`, { redirect: "manual" });
check(anon.status === 307 && (anon.headers.get("location") ?? "").startsWith("/sign-in"), "signed-out users are redirected to sign-in");
check(!!anon.headers.get("content-security-policy"), "security headers on redirects");
const signInPage = await fetch(`${base}/sign-in`);
check(
  !!signInPage.headers.get("content-security-policy") && signInPage.headers.get("x-content-type-options") === "nosniff",
  "security headers on pages",
);

const second = await fetch(`${base}/api/auth/sign-up/email`, {
  method: "POST",
  headers: origin,
  body: JSON.stringify({ name: "Stranger", email: `stranger-${Date.now()}@example.test`, password: "smoke-test-password-123" }),
});
check(second.status === 403, "invite-only registration blocks a second sign-up", `HTTP ${second.status}`);

console.log(failures === 0 ? "\nAll smoke checks passed." : `\n${failures} smoke check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
