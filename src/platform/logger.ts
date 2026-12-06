// Structured JSON logging to stdout. Never log amounts, descriptions,
// customer details, tokens or passwords (Architecture §23.6).
import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { service: process.env.FINANCE_OS_SERVICE ?? "web" },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers['set-cookie']",
      "*.password",
      "*.token",
      "*.secret",
      "*.apiKey",
    ],
    censor: "[redacted]",
  },
});
