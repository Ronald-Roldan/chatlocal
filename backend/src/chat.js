import express from 'express';
import { z } from 'zod';
import { WebSocket, WebSocketServer } from 'ws';
import { authenticateToken, publicUser, requireAuth } from './auth.js';
import { consumeRateLimit } from './rate-limit.js';

const emailSchema = z.string().trim().toLowerCase().email().max(320);
const uuidSchema = z.string().uuid();
const messageBodySchema = z.object({
  to: emailSchema,
  body: z.string().trim().min(1).max(4000),
  messageType: z.enum(['text', 'image', 'audio', 'video', 'document', 'location', 'system']).default('text'),
  clientMessageId: uuidSchema.optional(),
  replyToId: uuidSchema.optional(),
}).strict();
const typingSchema = z.object({
  type: z.literal('typing'),
  to: emailSchema,
  isTyping: z.boolean(),
}).strict();
const readSchema = z.object({
  type: z.literal('read'),
  messageId: uuidSchema,
}).strict();
const wsMessageSchema = z.object({
  type: z.literal('message'),
  to: emailSchema,
  body: z.string().trim().min(1).max(4000),
  messageType: messageBodySchema.shape.messageType.optional(),
  clientMessageId: uuidSchema.optional(),
  replyToId: uuidSchema.optional(),
}).strict();

const messageColumns = `
  id, sender_id, recipient_id, client_message_id, reply_to_id,
  message_type, body, metadata, status, sent_at, delivered_at, read_at, created_at
`;

const toMessage = (row) => ({
  id: row.id,
  senderId: row.sender_id,
  recipientId: row.recipient_id,
  clientMessageId: row.client_message_id,
  replyToId: row.reply_to_id,
  messageType: row.message_type,
  body: row.body,
  metadata: row.metadata,
  status: row.status,
  sentAt: row.sent_at,
  deliveredAt: row.delivered_at,
  readAt: row.read_at,
  createdAt: row.created_at,
});

const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const error = new Error('Datos de chat inválidos');
    error.statusCode = 400;
    error.details = result.error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }));
    throw error;
  }
  return result.data;
};

const findVerifiedUserByEmail = async (pool, email) => {
  const result = await pool.query(
    `SELECT id, display_name, email, email_verified_at, avatar_url
       FROM users
      WHERE email = $1 AND email_verified_at IS NOT NULL`,
    [email],
  );
  return result.rows[0] ?? null;
};

const getMessageById = async (pool, id) => {
  const result = await pool.query(`SELECT ${messageColumns} FROM messages WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
};

export const createChatHub = () => {
  const clients = new Map();

  return {
    add(userId, socket) {
      const userSockets = clients.get(userId) ?? new Set();
      userSockets.add(socket);
      clients.set(userId, userSockets);
    },
    remove(userId, socket) {
      const userSockets = clients.get(userId);
      if (!userSockets) return;
      userSockets.delete(socket);
      if (userSockets.size === 0) clients.delete(userId);
    },
    isOnline(userId) {
      return clients.has(userId);
    },
    sendToUser(userId, event) {
      const userSockets = clients.get(userId);
      if (!userSockets) return;
      const serialized = JSON.stringify(event);
      for (const socket of userSockets) {
        if (socket.readyState === WebSocket.OPEN) socket.send(serialized);
      }
    },
  };
};

const setDelivered = async (pool, messageId, recipientId) => {
  const result = await pool.query(
    `UPDATE messages
        SET status = 'delivered', delivered_at = COALESCE(delivered_at, NOW())
      WHERE id = $1 AND recipient_id = $2 AND status = 'sent'
  RETURNING ${messageColumns}`,
    [messageId, recipientId],
  );
  return result.rows[0] ?? null;
};

const setRead = async (pool, messageId, recipientId) => {
  const result = await pool.query(
    `UPDATE messages
        SET status = 'read',
            delivered_at = COALESCE(delivered_at, NOW()),
            read_at = COALESCE(read_at, NOW())
      WHERE id = $1 AND recipient_id = $2 AND status <> 'failed'
  RETURNING ${messageColumns}`,
    [messageId, recipientId],
  );
  return result.rows[0] ?? null;
};

export const saveMessage = async (pool, { senderId, to, body, messageType = 'text', clientMessageId, replyToId }) => {
  const recipient = await findVerifiedUserByEmail(pool, to);
  if (!recipient || recipient.id === senderId) {
    const error = new Error('Destinatario no disponible');
    error.statusCode = 404;
    throw error;
  }

  const result = await pool.query(
    `INSERT INTO messages (sender_id, recipient_id, client_message_id, reply_to_id, message_type, body)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (sender_id, client_message_id) WHERE client_message_id IS NOT NULL DO NOTHING
  RETURNING ${messageColumns}`,
    [senderId, recipient.id, clientMessageId ?? null, replyToId ?? null, messageType, body],
  );

  if (result.rows[0]) {
    return { row: result.rows[0], recipient };
  }

  const existing = await pool.query(
    `SELECT ${messageColumns}
       FROM messages
      WHERE sender_id = $1 AND client_message_id = $2`,
    [senderId, clientMessageId],
  );
  if (!existing.rows[0]) {
    const error = new Error('No se pudo guardar el mensaje');
    error.statusCode = 409;
    throw error;
  }
  return { row: existing.rows[0], recipient, duplicate: true };
};

const publishMessage = (hub, row) => {
  const message = toMessage(row);
  hub.sendToUser(row.sender_id, { type: 'message', message });
  hub.sendToUser(row.recipient_id, { type: 'message', message });
  return message;
};

const enforceChatRateLimit = async (pool, res, userId) => {
  const result = await consumeRateLimit(pool, {
    action: 'chat:send:user',
    key: userId,
    maxAttempts: 120,
    windowSeconds: 60,
    blockSeconds: 60,
  });
  if (result.allowed) return false;
  if (result.retryAfterSeconds) res.set('Retry-After', String(result.retryAfterSeconds));
  res.status(429).json({ error: 'too_many_requests', message: 'Demasiados mensajes. Inténtalo más tarde.' });
  return true;
};

export const createChatRouter = ({ pool, hub }) => {
  const router = express.Router();

  router.get('/users', requireAuth({ pool }), async (req, res, next) => {
    try {
      const query = String(req.query.search ?? '').trim().toLowerCase();
      const limit = Math.min(Math.max(Number(req.query.limit ?? 25), 1), 50);
      const result = await pool.query(
        `SELECT id, display_name, email, email_verified_at, avatar_url
           FROM users
          WHERE id <> $1
            AND email_verified_at IS NOT NULL
            AND ($2 = '' OR email ILIKE '%' || $2 || '%' OR display_name ILIKE '%' || $2 || '%')
          ORDER BY display_name, email
          LIMIT $3`,
        [req.auth.userId, query, limit],
      );
      return res.json({ users: result.rows.map(publicUser) });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/messages', requireAuth({ pool }), async (req, res, next) => {
    try {
      const query = parse(z.object({
        with: emailSchema,
        before: z.string().datetime().optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      }), req.query);
      const otherUser = await findVerifiedUserByEmail(pool, query.with);
      if (!otherUser || otherUser.id === req.auth.userId) {
        return res.status(404).json({ error: 'user_not_found', message: 'Usuario no disponible.' });
      }

      const result = await pool.query(
        `SELECT ${messageColumns}
           FROM messages
          WHERE ((sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1))
            AND ($3::timestamptz IS NULL OR created_at < $3::timestamptz)
          ORDER BY created_at DESC
          LIMIT $4`,
        [req.auth.userId, otherUser.id, query.before ?? null, query.limit],
      );
      const messages = result.rows.reverse();
      for (let index = 0; index < messages.length; index += 1) {
        const row = messages[index];
        if (row.recipient_id !== req.auth.userId || row.status !== 'sent') continue;
        const delivered = await setDelivered(pool, row.id, req.auth.userId);
        if (delivered) {
          messages[index] = delivered;
          hub.sendToUser(delivered.sender_id, { type: 'message_status', message: toMessage(delivered) });
        }
      }
      return res.json({ with: publicUser(otherUser), messages: messages.map(toMessage) });
    } catch (error) {
      return next(error);
    }
  });

  router.get('/pins', requireAuth({ pool }), async (req, res, next) => {
    try {
      const query = parse(z.object({ with: emailSchema }), req.query);
      const otherUser = await findVerifiedUserByEmail(pool, query.with);
      if (!otherUser || otherUser.id === req.auth.userId) {
        return res.status(404).json({ error: 'user_not_found', message: 'Usuario no disponible.' });
      }

      const result = await pool.query(
        `SELECT mp.message_id
           FROM message_pins mp
           JOIN messages m ON m.id = mp.message_id
          WHERE mp.user_id = $1
            AND ((m.sender_id = $1 AND m.recipient_id = $2) OR (m.sender_id = $2 AND m.recipient_id = $1))
          ORDER BY mp.created_at ASC`,
        [req.auth.userId, otherUser.id],
      );
      return res.json({ pinnedMessageIds: result.rows.map((row) => row.message_id) });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/messages/:id/pin', requireAuth({ pool }), async (req, res, next) => {
    try {
      const messageId = parse(uuidSchema, req.params.id);
      const message = await pool.query(
        `SELECT id
           FROM messages
          WHERE id = $1 AND (sender_id = $2 OR recipient_id = $2)`,
        [messageId, req.auth.userId],
      );
      if (!message.rows[0]) return res.status(404).json({ error: 'message_not_found', message: 'Mensaje no disponible.' });

      await pool.query(
        `INSERT INTO message_pins (user_id, message_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, message_id) DO NOTHING`,
        [req.auth.userId, messageId],
      );
      return res.status(201).json({ messageId });
    } catch (error) {
      return next(error);
    }
  });

  router.delete('/messages/:id/pin', requireAuth({ pool }), async (req, res, next) => {
    try {
      const messageId = parse(uuidSchema, req.params.id);
      const result = await pool.query(
        `DELETE FROM message_pins
          WHERE user_id = $1 AND message_id = $2
        RETURNING message_id`,
        [req.auth.userId, messageId],
      );
      if (!result.rows[0]) return res.status(404).json({ error: 'pin_not_found', message: 'El mensaje no está fijado.' });
      return res.json({ messageId });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/messages', requireAuth({ pool }), async (req, res, next) => {
    try {
      if (await enforceChatRateLimit(pool, res, req.auth.userId)) return;
      const input = parse(messageBodySchema, req.body);
      const saved = await saveMessage(pool, { senderId: req.auth.userId, ...input });
      let row = saved.row;
      if (hub.isOnline(saved.recipient.id)) {
        row = await setDelivered(pool, row.id, saved.recipient.id) ?? row;
      }
      const message = publishMessage(hub, row);
      return res.status(saved.duplicate ? 200 : 201).json({ message });
    } catch (error) {
      return next(error);
    }
  });

  router.post('/messages/:id/read', requireAuth({ pool }), async (req, res, next) => {
    try {
      const id = parse(uuidSchema, req.params.id);
      const row = await setRead(pool, id, req.auth.userId);
      if (!row) return res.status(404).json({ error: 'message_not_found', message: 'Mensaje no disponible.' });
      const message = toMessage(row);
      hub.sendToUser(row.sender_id, { type: 'message_status', message });
      return res.json({ message });
    } catch (error) {
      return next(error);
    }
  });

  return router;
};

const sendWsError = (socket, error) => {
  if (socket.readyState === WebSocket.OPEN) {
    const errorCode = error.statusCode === 400
      ? 'invalid_request'
      : error.statusCode === 429
        ? 'too_many_requests'
        : 'server_error';
    socket.send(JSON.stringify({ type: 'error', error: errorCode, message: error.statusCode ? error.message : 'No se pudo procesar la operación.' }));
  }
};

export const attachChatWebSocket = (server, { pool, hub }) => {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', async (request, socket, head) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname !== '/ws/chat') {
      socket.destroy();
      return;
    }

    const authorization = request.headers.authorization ?? '';
    const headerToken = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization)?.[1];
    const token = headerToken ?? url.searchParams.get('token') ?? '';
    let session;
    try {
      session = await authenticateToken(pool, token);
    } catch {
      socket.destroy();
      return;
    }
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      ws.session = session;
      hub.add(session.userId, ws);
      ws.send(JSON.stringify({ type: 'connected', user: session.user }));

      ws.on('message', async (data) => {
        try {
          const payload = JSON.parse(data.toString());
          if (payload.type === 'typing') {
            const input = parse(typingSchema, payload);
            const recipient = await findVerifiedUserByEmail(pool, input.to);
            if (recipient && recipient.id !== session.userId) {
              hub.sendToUser(recipient.id, { type: 'typing', from: session.user, isTyping: input.isTyping });
            }
            return;
          }
          if (payload.type === 'read') {
            const input = parse(readSchema, payload);
            const row = await setRead(pool, input.messageId, session.userId);
            if (row) hub.sendToUser(row.sender_id, { type: 'message_status', message: toMessage(row) });
            return;
          }
          const input = parse(wsMessageSchema, payload);
          const rateLimit = await consumeRateLimit(pool, {
            action: 'chat:send:user',
            key: session.userId,
            maxAttempts: 120,
            windowSeconds: 60,
            blockSeconds: 60,
          });
          if (!rateLimit.allowed) {
            const error = new Error('Demasiados mensajes. Inténtalo más tarde.');
            error.statusCode = 429;
            sendWsError(ws, error);
            return;
          }
          const saved = await saveMessage(pool, { senderId: session.userId, ...input });
          let row = saved.row;
          if (hub.isOnline(saved.recipient.id)) {
            row = await setDelivered(pool, row.id, saved.recipient.id) ?? row;
          }
          publishMessage(hub, row);
        } catch (error) {
          sendWsError(ws, error);
        }
      });

      ws.on('close', () => hub.remove(session.userId, ws));
      ws.on('error', () => hub.remove(session.userId, ws));
    });
  });

  return wss;
};
