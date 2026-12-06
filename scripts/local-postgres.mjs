// Local development PostgreSQL 18 using the `embedded-postgres` binaries.
// For development and tests only. Production deployments use a real
// PostgreSQL 18 server (see README).
//
// Usage: npm run db:local   (keeps running until Ctrl+C)
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const port = Number(process.env.LOCAL_PG_PORT ?? 5433);
const databaseDir = path.resolve(process.env.LOCAL_PG_DIR ?? ".data/pg");
const database = process.env.LOCAL_PG_DATABASE ?? "finance_os";

const pg = new EmbeddedPostgres({
  databaseDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  // Always UTF-8, regardless of the host OS locale (Windows defaults to WIN1252).
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});

const fresh = !existsSync(path.join(databaseDir, "PG_VERSION"));
if (fresh) {
  console.log(`Initialising PostgreSQL data directory at ${databaseDir}`);
  await pg.initialise();
}
await pg.start();
try {
  await pg.createDatabase(database);
  console.log(`Created database "${database}"`);
} catch {
  // database already exists
}
console.log(`PostgreSQL listening on localhost:${port} (database "${database}"). Ctrl+C to stop.`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
