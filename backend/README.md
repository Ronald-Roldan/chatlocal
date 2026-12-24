# API de autenticación

La API expone el flujo de registro y sesión bajo `/api/auth`.

## Flujo

1. `POST /api/auth/register` con `{ "name", "email", "password" }`.
2. El código de seis dígitos llega al correo configurado en SMTP.
3. `POST /api/auth/verify-email` con `{ "email", "code" }`.
4. `POST /api/auth/login` con `{ "email", "password" }`.
5. Enviar el token recibido en `Authorization: Bearer <accessToken>`.

Rutas adicionales:

- `GET /api/auth/me` devuelve el usuario autenticado.
- `POST /api/auth/logout` revoca la sesión actual.

## Chat

- `GET /api/chat/users` lista usuarios verificados.
- `GET /api/chat/messages?with=correo@example.test` devuelve el historial.
- `POST /api/chat/messages` envía `{ "to", "body" }`.
- `POST /api/chat/messages/:id/read` marca un mensaje como leído.
- WebSocket: `ws://127.0.0.1:3000/ws/chat` con `Authorization: Bearer <accessToken>`.

Para reproducir dos clientes en terminales separadas, inicia sesión con dos usuarios verificados y ejecuta:

```powershell
node scripts/chat-client.js ana@example.test beto@example.test
node scripts/chat-client.js beto@example.test ana@example.test
```

Las contraseñas se almacenan con `scrypt`; los códigos se guardan como HMAC con `AUTH_CODE_PEPPER`; los tokens son aleatorios, opacos, revocables y en la base solo se conserva su hash.

Antes de arrancar, añade al `.env` los valores de `.env.example`, especialmente `AUTH_CODE_PEPPER` con un secreto aleatorio de al menos 32 caracteres.
