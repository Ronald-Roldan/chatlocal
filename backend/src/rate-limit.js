import { createHash } from 'node:crypto';

const keyHash = (action, key) => createHash('sha256').update(`${action}:${key}`).digest('hex');

export const consumeRateLimit = async (pool, { action, key, maxAttempts, windowSeconds, blockSeconds }) => {
  const client = await pool.connect();
  const now = Date.now();

  try {
    await client.query('BEGIN');
    const hash = keyHash(action, key);
    const result = await client.query(
      `SELECT attempts, window_started_at, blocked_until
         FROM auth_rate_limits
        WHERE action = $1 AND key_hash = $2
        FOR UPDATE`,
      [action, hash],
    );
    const current = result.rows[0];
    const windowExpired = !current || now - new Date(current.window_started_at).getTime() >= windowSeconds * 1000;

    if (current?.blocked_until && new Date(current.blocked_until).getTime() > now) {
      await client.query('COMMIT');
      return { allowed: false, retryAfterSeconds: Math.ceil((new Date(current.blocked_until).getTime() - now) / 1000) };
    }

    const attempts = windowExpired ? 1 : current.attempts + 1;
    const blockedUntil = attempts >= maxAttempts ? new Date(now + blockSeconds * 1000) : null;

    await client.query(
      `INSERT INTO auth_rate_limits (action, key_hash, window_started_at, attempts, blocked_until, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (action, key_hash) DO UPDATE SET
         window_started_at = EXCLUDED.window_started_at,
         attempts = EXCLUDED.attempts,
         blocked_until = EXCLUDED.blocked_until,
         updated_at = NOW()`,
      [action, hash, windowExpired ? new Date(now) : current.window_started_at, attempts, blockedUntil],
    );
    await client.query('COMMIT');

    return {
      allowed: true,
      retryAfterSeconds: blockedUntil ? blockSeconds : undefined,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const clearRateLimit = async (pool, action, key) => {
  await pool.query('DELETE FROM auth_rate_limits WHERE action = $1 AND key_hash = $2', [action, keyHash(action, key)]);
};
