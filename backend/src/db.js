import pg from 'pg';

const { Pool } = pg;

export const createPool = (config) => {
  const pool = new Pool({
    connectionString: config.database.url,
    max: config.database.max,
    idleTimeoutMillis: config.database.idleTimeoutMillis,
    connectionTimeoutMillis: config.database.connectionTimeoutMillis,
    ssl: config.database.ssl
      ? { rejectUnauthorized: config.database.sslRejectUnauthorized }
      : undefined,
  });

  pool.on('error', (error) => {
    console.error('Unexpected PostgreSQL pool error:', error.message);
  });

  return pool;
};

export const closePool = async (pool) => {
  if (pool) {
    await pool.end();
  }
};
