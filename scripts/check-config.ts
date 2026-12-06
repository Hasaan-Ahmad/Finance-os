// Validates .env before anything else starts (runs first in the Docker `migrate` service).
// Uses the same rules as the app (src/platform/config.ts), so a bad secret stops
// `docker compose up` with a readable message instead of a broken web page.
// Prints variable names only — never their values.
import { getConfig } from "../src/platform/config";

try {
  getConfig();
  console.log("Configuration OK.");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`
============================================================
 Finance OS cannot start: your .env file has a problem.
============================================================
${message}

How to fix:
  1. Generate secure values (works on every OS, needs only Docker):

     docker run --rm node:24-alpine node -e "const c=require('crypto');console.log('BETTER_AUTH_SECRET='+c.randomBytes(32).toString('base64'));console.log('APP_ENCRYPTION_KEY='+c.randomBytes(32).toString('base64'))"

  2. Paste the printed lines over the matching lines in .env.
     Do not type your own passwords for these two — they must be random.
  3. Run:  docker compose up -d

Keep POSTGRES_PASSWORD as it is if the database was already created.
See README -> "Run with Docker" -> Step 2 and Troubleshooting.
`);
  process.exit(1);
}
