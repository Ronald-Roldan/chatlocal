import express from 'express';
import helmet from 'helmet';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './src/config.js';
import { createPool, closePool } from './src/db.js';
import { runMigrations } from './src/migrations.js';
import { createAuthRouter } from './src/auth.js';
import { createMailer } from './src/mailer.js';
import { attachChatWebSocket, createChatHub, createChatRouter } from './src/chat.js';

const app = express();
const config = loadConfig();
const frontendDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend/dist');
const pool = createPool(config);
const mailer = createMailer(config);
const httpServer = createServer(app);
const chatHub = createChatHub();

app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);
app.use(helmet());
app.use(express.json({ limit: '3mb' }));

app.get('/health/live', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/health/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'ok' });
  } catch {
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

app.use('/api/auth', createAuthRouter({ pool, config, mailer }));
app.use('/api/chat', createChatRouter({ pool, hub: chatHub }));
attachChatWebSocket(httpServer, { pool, hub: chatHub });

app.use(express.static(frontendDist, { index: false }));
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/health/') && req.path !== '/ws') {
    return res.sendFile(path.join(frontendDist, 'index.html'));
  }
  return next();
});

app.use((error, req, res, next) => {
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ error: 'invalid_json', message: 'El cuerpo JSON no es válido.' });
  }

  if (error.statusCode && error.statusCode < 500) {
    return res.status(error.statusCode).json({
      error: 'validation_error',
      message: error.message,
      ...(config.environment === 'development' && error.details ? { details: error.details } : {}),
    });
  }

  console.error('Unhandled request error:', error.message);
  return res.status(500).json({ error: 'internal_server_error', message: 'Error interno del servidor.' });
});

const shutdown = async (signal) => {
  console.log(`Received ${signal}; shutting down`);
  httpServer.close();
  await closePool(pool);
  process.exit(0);
};

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

const start = async () => {
  await runMigrations(pool);

  httpServer.listen(config.port, config.host, () => {
    console.log(`API listening on ${config.host}:${config.port}`);
  });

  httpServer.on('error', async (error) => {
    console.error('Unable to start HTTP server:', error.message);
    await closePool(pool);
    process.exitCode = 1;
  });
};

start().catch(async (error) => {
  console.error('Unable to start API:', error.message);
  await closePool(pool);
  process.exitCode = 1;
});
