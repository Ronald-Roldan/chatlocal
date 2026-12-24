import express from 'express';
import { z } from 'zod';
import {
  createAccessToken,
  generateVerificationCode,
  hashToken,
  hashPassword,
  hashVerificationCode,
  safeEqualStrings,
  verifyPasswordOrDummy,
} from './security.js';
import { consumeRateLimit, clearRateLimit } from './rate-limit.js';

const emailSchema = z.string().trim().toLowerCase().email().max(320);
const passwordSchema = z.string().min(12).max(128);
const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  password: passwordSchema,
}).strict();
const verifyEmailSchema = z.object({
  email: emailSchema,
  code: z.string().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
}).strict();
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
}).strict();
const profileSchema = z.object({
  avatarUrl: z.string()
    .max(2_000_000)
    .regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'La foto debe ser JPG, PNG o WebP válida.')
    .nullable(),
}).strict();
const forgotPasswordSchema = z.object({
  email: emailSchema,
}).strict();
const resetPasswordSchema = z.object({
  email: emailSchema,
  code: z.string().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
  password: passwordSchema,
}).strict();

export const publicUser = (user) => ({
  id: user.id,
  name: user.display_name,
  email: user.email,
  emailVerifiedAt: user.email_verified_at,
  avatarUrl: user.avatar_url ?? null,
});

const parseBody = (schema, body) => {
  const result = schema.safeParse(body);
  if (!result.success) {
    const error = new Error('Datos de entrada inválidos');
    error.statusCode = 400;
    error.details = result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }));
    throw error;
  }
  return result.data;
};

const limitedResponse = (res, result) => {
  if (result.allowed) {
    return false;
  }
  if (result.retryAfterSeconds) {
    res.set('Retry-After', String(result.retryAfterSeconds));
  }
  res.status(429).json({ error: 'too_many_requests', message: 'Demasiados intentos. Inténtalo más tarde.' });
  return true;
};

const checkAuthLimits = async (pool, res, ip, email, action, maxAttempts) => {
  const ipResult = await consumeRateLimit(pool, {
    action: `${action}:ip`,
    key: ip,
    maxAttempts,
    windowSeconds: 15 * 60,
    blockSeconds: 15 * 60,
  });
  if (limitedResponse(res, ipResult)) {
    return true;
  }

  const emailResult = await consumeRateLimit(pool, {
    action: `${action}:email`,
    key: email,
    maxAttempts,
    windowSeconds: 15 * 60,
    blockSeconds: 15 * 60,
  });
  return limitedResponse(res, emailResult);
};

const issueSession = async (pool, config, user, req) => {
  const token = createAccessToken();
  const expiresAt = new Date(Date.now() + config.auth.accessTokenTtlSeconds * 1000);
  await pool.query(
    `INSERT INTO auth_sessions (user_id, token_hash, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, $4, $5)`,
    [user.id, hashToken(token), expiresAt, req.get('user-agent')?.slice(0, 500) ?? null, req.ip ?? null],
  );
  return { token, expiresAt };
};

export const createAuthRouter = ({ pool, config, mailer }) => {
  const router = express.Router();

  router.post('/register', async (req, res, next) => {
    try {
      const input = parseBody(registerSchema, req.body);
      if (await checkAuthLimits(pool, res, req.ip ?? 'unknown', input.email, 'register', 5)) {
        return;
      }

      const passwordHash = await hashPassword(input.password);
      const code = generateVerificationCode();
      const codeHash = hashVerificationCode({
        email: input.email,
        purpose: 'email_verification',
        code,
        pepper: config.auth.codePepper,
      });
      const expiresAt = new Date(Date.now() + config.auth.codeTtlSeconds * 1000);
      const client = await pool.connect();
      let shouldSend = true;

      try {
        await client.query('BEGIN');
        const existing = await client.query(
          `SELECT id, email_verified_at
             FROM users
            WHERE email = $1
            FOR UPDATE`,
          [input.email],
        );

        if (existing.rows[0]?.email_verified_at) {
          shouldSend = false;
        } else if (existing.rows[0]) {
          await client.query(
            `UPDATE users
                SET display_name = $1, password_hash = $2, updated_at = NOW()
              WHERE id = $3`,
            [input.name, passwordHash, existing.rows[0].id],
          );
        } else {
          await client.query(
            `INSERT INTO users (display_name, email, password_hash)
             VALUES ($1, $2, $3)`,
            [input.name, input.email, passwordHash],
          );
        }

        if (shouldSend) {
          await client.query(
            `UPDATE verification_codes
                SET consumed_at = NOW()
              WHERE email = $1 AND purpose = 'email_verification' AND consumed_at IS NULL`,
            [input.email],
          );
          await client.query(
            `INSERT INTO verification_codes (email, purpose, code_hash, expires_at)
             VALUES ($1, 'email_verification', $2, $3)`,
            [input.email, codeHash, expiresAt],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      if (shouldSend) {
        await mailer.sendVerificationEmail({
          email: input.email,
          displayName: input.name,
          code,
          expiresInMinutes: Math.ceil(config.auth.codeTtlSeconds / 60),
        });
      }

      return res.status(202).json({
        message: 'Si el correo puede registrarse, recibirás un código de verificación.',
      });
    } catch (error) {
      if (error.code === '23505') {
        return res.status(202).json({
          message: 'Si el correo puede registrarse, recibirás un código de verificación.',
        });
      }
      return next(error);
    }
  });

  router.post('/verify-email', async (req, res, next) => {
    try {
      const input = parseBody(verifyEmailSchema, req.body);
      if (await checkAuthLimits(pool, res, req.ip ?? 'unknown', input.email, 'verify-email', 10)) {
        return;
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `SELECT id, code_hash
             FROM verification_codes
            WHERE email = $1
              AND purpose = 'email_verification'
              AND consumed_at IS NULL
              AND expires_at > NOW()
              AND attempts < $2
            ORDER BY created_at DESC
            LIMIT 1
            FOR UPDATE`,
          [input.email, config.auth.maxCodeAttempts],
        );
        const codeRecord = result.rows[0];
        const expectedHash = codeRecord?.code_hash ?? hashVerificationCode({
          email: input.email,
          purpose: 'email_verification',
          code: '000000',
          pepper: config.auth.codePepper,
        });
        const matches = safeEqualStrings(
          expectedHash,
          hashVerificationCode({
            email: input.email,
            purpose: 'email_verification',
            code: input.code,
            pepper: config.auth.codePepper,
          }),
        );

        if (!codeRecord || !matches) {
          if (codeRecord) {
            await client.query('UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1', [codeRecord.id]);
          }
          await client.query('COMMIT');
          return res.status(400).json({ error: 'invalid_verification_code', message: 'Código inválido o caducado.' });
        }

        const userResult = await client.query(
          `UPDATE users
              SET email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW()
            WHERE email = $1
        RETURNING id, display_name, email, email_verified_at, avatar_url`,
          [input.email],
        );
        if (!userResult.rows[0]) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'invalid_verification_code', message: 'Código inválido o caducado.' });
        }
        await client.query('UPDATE verification_codes SET consumed_at = NOW() WHERE id = $1', [codeRecord.id]);
        await client.query('COMMIT');
        return res.json({ message: 'Correo verificado correctamente.', user: publicUser(userResult.rows[0]) });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      return next(error);
    }
  });

  router.post('/forgot-password', async (req, res, next) => {
    const genericResponse = { message: 'Si el correo está registrado y verificado, recibirás un código para recuperar tu contraseña.' };
    try {
      const input = parseBody(forgotPasswordSchema, req.body);
      if (await checkAuthLimits(pool, res, req.ip ?? 'unknown', input.email, 'password-reset', 5)) return;

      const result = await pool.query(
        `SELECT id, display_name, email, email_verified_at
           FROM users
          WHERE email = $1`,
        [input.email],
      );
      const user = result.rows[0];
      if (!user?.email_verified_at) return res.status(202).json(genericResponse);

      const code = generateVerificationCode();
      const codeHash = hashVerificationCode({
        email: input.email,
        purpose: 'password_reset',
        code,
        pepper: config.auth.codePepper,
      });
      const expiresAt = new Date(Date.now() + config.auth.codeTtlSeconds * 1000);
      await pool.query(
        `UPDATE verification_codes
            SET consumed_at = NOW()
          WHERE email = $1 AND purpose = 'password_reset' AND consumed_at IS NULL`,
        [input.email],
      );
      await pool.query(
        `INSERT INTO verification_codes (email, purpose, code_hash, expires_at)
         VALUES ($1, 'password_reset', $2, $3)`,
        [input.email, codeHash, expiresAt],
      );
      await mailer.sendPasswordResetEmail({
        email: user.email,
        displayName: user.display_name,
        code,
        expiresInMinutes: Math.ceil(config.auth.codeTtlSeconds / 60),
      });
      return res.status(202).json(genericResponse);
    } catch (error) {
      return next(error);
    }
  });

  router.post('/reset-password', async (req, res, next) => {
    try {
      const input = parseBody(resetPasswordSchema, req.body);
      if (await checkAuthLimits(pool, res, req.ip ?? 'unknown', input.email, 'password-reset-verify', 10)) return;

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const codeResult = await client.query(
          `SELECT id, code_hash
             FROM verification_codes
            WHERE email = $1
              AND purpose = 'password_reset'
              AND consumed_at IS NULL
              AND expires_at > NOW()
              AND attempts < $2
            ORDER BY created_at DESC
            LIMIT 1
            FOR UPDATE`,
          [input.email, config.auth.maxCodeAttempts],
        );
        const codeRecord = codeResult.rows[0];
        const expectedHash = codeRecord?.code_hash ?? hashVerificationCode({
          email: input.email,
          purpose: 'password_reset',
          code: '000000',
          pepper: config.auth.codePepper,
        });
        const matches = safeEqualStrings(
          expectedHash,
          hashVerificationCode({
            email: input.email,
            purpose: 'password_reset',
            code: input.code,
            pepper: config.auth.codePepper,
          }),
        );
        if (!codeRecord || !matches) {
          if (codeRecord) await client.query('UPDATE verification_codes SET attempts = attempts + 1 WHERE id = $1', [codeRecord.id]);
          await client.query('COMMIT');
          return res.status(400).json({ error: 'invalid_password_reset_code', message: 'Código inválido o caducado.' });
        }

        const passwordHash = await hashPassword(input.password);
        const userResult = await client.query(
          `UPDATE users
              SET password_hash = $1, updated_at = NOW()
            WHERE email = $2 AND email_verified_at IS NOT NULL
        RETURNING id`,
          [passwordHash, input.email],
        );
        if (!userResult.rows[0]) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'invalid_password_reset_code', message: 'No se pudo recuperar la cuenta.' });
        }
        await client.query('UPDATE verification_codes SET consumed_at = NOW() WHERE id = $1', [codeRecord.id]);
        await client.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userResult.rows[0].id]);
        await client.query('COMMIT');
        await clearRateLimit(pool, 'password-reset-verify:email', input.email);
        return res.json({ message: 'Contraseña actualizada. Ya puedes iniciar sesión.' });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      return next(error);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const input = parseBody(loginSchema, req.body);
      if (await checkAuthLimits(pool, res, req.ip ?? 'unknown', input.email, 'login', 10)) {
        return;
      }

      const result = await pool.query(
        `SELECT id, display_name, email, email_verified_at, avatar_url, password_hash
           FROM users
          WHERE email = $1`,
        [input.email],
      );
      const user = result.rows[0];
      const passwordMatches = await verifyPasswordOrDummy(input.password, user?.password_hash);

      if (!user || !passwordMatches) {
        return res.status(401).json({ error: 'invalid_credentials', message: 'Correo o contraseña incorrectos.' });
      }
      if (!user.email_verified_at) {
        return res.status(403).json({ error: 'email_not_verified', message: 'Debes verificar tu correo antes de iniciar sesión.' });
      }

      await clearRateLimit(pool, 'login:email', input.email);
      const session = await issueSession(pool, config, user, req);
      return res.json({
        tokenType: 'Bearer',
        accessToken: session.token,
        expiresAt: session.expiresAt,
        user: publicUser(user),
      });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/logout', requireAuth({ pool }), async (req, res, next) => {
    try {
      await pool.query('UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1', [req.auth.sessionId]);
      return res.status(204).send();
    } catch (error) {
      return next(error);
    }
  });

  router.patch('/profile', requireAuth({ pool }), async (req, res, next) => {
    try {
      const input = parseBody(profileSchema, req.body);
      const result = await pool.query(
        `UPDATE users
            SET avatar_url = $1, updated_at = NOW()
          WHERE id = $2
      RETURNING id, display_name, email, email_verified_at, avatar_url`,
        [input.avatarUrl, req.auth.userId],
      );
      if (!result.rows[0]) return res.status(404).json({ error: 'user_not_found', message: 'Usuario no disponible.' });
      return res.json({ user: publicUser(result.rows[0]) });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/me', requireAuth({ pool }), (req, res) => {
    res.json({ user: req.auth.user });
  });

  return router;
};

export const requireAuth = ({ pool }) => async (req, res, next) => {
  try {
    const header = req.get('authorization') ?? '';
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
    if (!match) {
      return res.status(401).json({ error: 'unauthorized', message: 'Token no válido.' });
    }

    const session = await authenticateToken(pool, match[1]);
    if (!session) {
      return res.status(401).json({ error: 'unauthorized', message: 'Token no válido.' });
    }

    req.auth = session;
    return next();
  } catch (error) {
    return next(error);
  }
};

export const authenticateToken = async (pool, token) => {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return null;
  }

  const result = await pool.query(
    `SELECT s.id AS session_id, u.id, u.display_name, u.email, u.email_verified_at, u.avatar_url
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()`,
    [hashToken(token)],
  );
  if (!result.rows[0]) {
    return null;
  }

  const row = result.rows[0];
  return { sessionId: row.session_id, userId: row.id, user: publicUser(row) };
};
