// Starts a throwaway PostgreSQL 18 (embedded binaries), applies all migrations
// and seeds reference data. Each test run gets a fresh database.
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject) {
  // CI (or anyone with a disposable PostgreSQL 18) can provide a database directly.
  const external = process.env.TEST_DATABASE_URL;
  if (external) {
    const env = { ...process.env, DATABASE_URL: external };
    execSync("npx prisma migrate reset --force", { env, stdio: "pipe" });
    execSync("npx tsx prisma/seed.ts", { env, stdio: "pipe" });
    project.provide("databaseUrl", external);
    return async () => {};
  }

  const dir = path.resolve(".data", `test-pg-${randomUUID().slice(0, 8)}`);
  mkdirSync(path.dirname(dir), { recursive: true });
  const port = 54_000 + Math.floor(Math.random() * 1000);
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("finance_os_test");
  const url = `postgresql://postgres:postgres@localhost:${port}/finance_os_test`;
  const env = { ...process.env, DATABASE_URL: url };
  execSync("npx prisma migrate deploy", { env, stdio: "pipe" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "pipe" });
  project.provide("databaseUrl", url);

  return async () => {
    await pg.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}
