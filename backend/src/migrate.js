import { loadConfig } from './config.js';
import { closePool, createPool } from './db.js';
import { runMigrations } from './migrations.js';

const main = async () => {
  const config = loadConfig();
  const pool = createPool(config);

  try {
    await runMigrations(pool);
    console.log('Database migrations are up to date');
  } finally {
    await closePool(pool);
  }
};

main().catch((error) => {
  console.error('Migration failed:', error.message);
  process.exitCode = 1;
});
