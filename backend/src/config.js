import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const backendRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const envFiles = [join(backendRoot, '.env'), join(backendRoot, '.env.local')];

// Hosting platforms inject environment variables themselves. The local .env is
// loaded only when it exists, so production does not depend on a file on disk.
if (typeof process.loadEnvFile === 'function') {
  for (const envFile of envFiles) {
    if (existsSync(envFile)) {
      process.loadEnvFile(envFile);
    }
  }
}

const booleanFromEnv = (defaultValue = 'false') => z
  .enum(['true', 'false'])
  .default(defaultValue)
  .transform((value) => value === 'true');

const email = z.string().trim().email();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  DATABASE_URL: z.string().trim().url().refine(
    (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
    'DATABASE_URL debe usar el esquema postgres:// o postgresql://',
  ),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(0).default(10000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).default(5000),
  DB_SSL: booleanFromEnv('false'),
  DB_SSL_REJECT_UNAUTHORIZED: booleanFromEnv('true'),
  SMTP_HOST: z.string().trim().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  SMTP_SECURE: booleanFromEnv('false'),
  SMTP_USER: z.string().trim().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  SMTP_FROM: email,
  AUTH_CODE_PEPPER: z.string().min(32),
  AUTH_CODE_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  AUTH_MAX_CODE_ATTEMPTS: z.coerce.number().int().min(3).max(10).default(5),
  AUTH_ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(86400).default(3600),
}).superRefine((env, context) => {
  if ((env.SMTP_USER && !env.SMTP_PASSWORD) || (!env.SMTP_USER && env.SMTP_PASSWORD)) {
    context.addIssue({
      code: 'custom',
      path: ['SMTP_USER', 'SMTP_PASSWORD'],
      message: 'SMTP_USER y SMTP_PASSWORD deben definirse juntos',
    });
  }
});

export const loadConfig = () => {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'configuración'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuración inválida: ${details}`);
  }

  const env = result.data;
  return {
    environment: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    trustProxy: env.TRUST_PROXY,
    database: {
      url: env.DATABASE_URL,
      max: env.DB_POOL_MAX,
      idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
      connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
      ssl: env.DB_SSL,
      sslRejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED,
    },
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      from: env.SMTP_FROM,
    },
    auth: {
      codePepper: env.AUTH_CODE_PEPPER,
      codeTtlSeconds: env.AUTH_CODE_TTL_SECONDS,
      maxCodeAttempts: env.AUTH_MAX_CODE_ATTEMPTS,
      accessTokenTtlSeconds: env.AUTH_ACCESS_TOKEN_TTL_SECONDS,
    },
  };
};
