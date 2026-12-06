// Environment configuration, validated with Zod (OPS-002).
// Parsed lazily so `next build` does not require runtime secrets.
// Error messages name the variable, never its value.
import { z } from "zod";

const booleanString = z
  .enum(["true", "false", "1", "0", ""])
  .optional()
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  APP_URL: z.url({ error: "APP_URL must be a valid URL" }),
  DATABASE_URL: z.string().startsWith("postgres", { error: "DATABASE_URL must be a PostgreSQL connection string" }),
  BETTER_AUTH_SECRET: z.string().min(32, { error: "BETTER_AUTH_SECRET must be at least 32 characters" }),
  APP_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, { error: "APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded" }),
  REGISTRATION_MODE: z.enum(["invite_only", "open", "closed"]).default("invite_only"),
  TRUSTED_ORIGINS: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : [])),
  STORAGE_DRIVER: z.enum(["local"]).default("local"),
  STORAGE_LOCAL_PATH: z.string().min(1).default("./.data/files"),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: booleanString,
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  AI_FEATURES_ENABLED: booleanString,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

export type AppConfig = z.infer<typeof schema> & { smtpEnabled: boolean };

let cached: AppConfig | undefined;

export function getConfig(): AppConfig {
  if (cached) return cached;
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  const smtpEnabled = Boolean(result.data.SMTP_HOST && result.data.SMTP_FROM);
  cached = { ...result.data, smtpEnabled };
  return cached;
}
