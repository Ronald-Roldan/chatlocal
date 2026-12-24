# ChatLocal

ChatLocal es una aplicación web de mensajería privada en tiempo real, construida con React, Express 5 y PostgreSQL. Incluye registro seguro, verificación por correo, recuperación de contraseña, sesiones revocables, perfiles con avatar, historial persistente y mensajes fijados por conversación.

## Características

- Registro con nombre, correo y contraseña.
- Verificación de correo con código de 6 dígitos.
- Inicio y cierre de sesión con tokens opacos, almacenados como hash.
- Recuperación de contraseña con código temporal, límite de intentos y revocación de sesiones.
- Chat individual en tiempo real mediante WebSocket.
- Historial de mensajes persistido en PostgreSQL.
- Estados de entrega, lectura y escritura.
- Mensajes fijados por chat y panel de consulta rápida.
- Perfil de usuario y avatar JPG, PNG o WebP.
- Validación de configuración al arrancar, Helmet, rate limiting y migraciones automáticas.
- Interfaz responsive para escritorio y celular.

## Arquitectura

```mermaid
flowchart LR
    U[Usuario en navegador] -->|HTTP / HTTPS| UI[React + Vite]
    UI -->|REST /api| API[Express 5]
    UI <-->|WebSocket /ws/chat| API
    API -->|Pool + migraciones| DB[(PostgreSQL)]
    API -->|SMTP| MAIL[Servidor de correo]
    API --> SEC[Validación, rate limiting y sesiones]
```

Consulta los diagramas completos en [`docs/architecture.md`](docs/architecture.md) y [`docs/flows.md`](docs/flows.md).

## Requisitos

- Node.js 20 o superior.
- PostgreSQL 14 o superior.
- Un servidor SMTP para verificación y recuperación de contraseña.

## Instalación local

```powershell
git clone https://github.com/Ronald-Roldan/chatlocal.git
cd chatlocal

Copy-Item backend/.env.example backend/.env
# Edita backend/.env con DATABASE_URL, SMTP y AUTH_CODE_PEPPER.

Set-Location backend
npm ci
npm run migrate
npm start
```

En otra terminal, durante el desarrollo:

```powershell
Set-Location frontend
npm ci
npm run dev
```

La interfaz de desarrollo estará en `http://127.0.0.1:5173` y la API en `http://127.0.0.1:3000`.

## Ejecución como aplicación integrada

Para servir el frontend compilado desde Express:

```powershell
Set-Location frontend
npm run build
Set-Location ../backend
npm start
```

Después abre `http://127.0.0.1:3000`. Las migraciones se comprueban al iniciar la API.

## Variables de entorno

La plantilla completa está en [`backend/.env.example`](backend/.env.example). Nunca subas `.env` ni credenciales reales. `AUTH_CODE_PEPPER` debe ser un secreto aleatorio de al menos 32 caracteres.

Variables esenciales:

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Conexión de PostgreSQL |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | Envío de códigos |
| `SMTP_USER`, `SMTP_PASSWORD` | Autenticación SMTP, si aplica |
| `AUTH_CODE_PEPPER` | Protección de códigos de verificación |
| `AUTH_CODE_TTL_SECONDS` | Vigencia de los códigos |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS` | Vigencia de las sesiones |

## API principal

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Crear una cuenta |
| `POST` | `/api/auth/verify-email` | Verificar el correo |
| `POST` | `/api/auth/login` | Iniciar sesión |
| `POST` | `/api/auth/forgot-password` | Solicitar recuperación |
| `POST` | `/api/auth/reset-password` | Cambiar contraseña con código |
| `GET` | `/api/auth/me` | Obtener el usuario actual |
| `PATCH` | `/api/auth/profile` | Actualizar el avatar |
| `GET` | `/api/chat/users` | Buscar usuarios verificados |
| `GET` | `/api/chat/messages` | Consultar historial |
| `POST` | `/api/chat/messages` | Enviar mensaje |
| `GET` | `/health/ready` | Comprobar API y base de datos |

La colección de ejemplos está en [`backend/api.http`](backend/api.http).

## Seguridad

- Contraseñas con `scrypt` y códigos con HMAC + pepper.
- Tokens de sesión aleatorios, opacos, hashados y revocables.
- Respuesta genérica en recuperación para evitar enumeración de cuentas.
- Rate limiting para autenticación, verificación y recuperación.
- Códigos de un solo uso, con expiración y máximo de intentos.
- Revocación de sesiones al cambiar la contraseña.
- Helmet y validación estricta con Zod.
- Consultas parametrizadas con `pg`.

Para el checklist de producción, revisa [`SECURITY.md`](SECURITY.md).

## Calidad y CI

Los cambios se validan automáticamente en GitHub Actions:

```powershell
Set-Location frontend
npm run lint
npm run build

Set-Location ../backend
node --check index.js
node --check src/auth.js
node --check src/chat.js
```

## Estructura

```text
.
├── backend/              # API Express, WebSocket, correo y migraciones
│   ├── migrations/       # SQL versionado
│   ├── src/              # configuración, auth, chat, seguridad y DB
│   └── api.http          # ejemplos de consumo
├── frontend/             # aplicación React + Vite
├── docs/                 # arquitectura y flujos Mermaid
├── .github/              # CI y plantillas de colaboración
├── CONTRIBUTING.md
└── SECURITY.md
```

## Estado del proyecto

Base funcional lista para desarrollo local y preparada para una siguiente etapa de despliegue. Antes de producción conviene mover los avatares a almacenamiento de objetos/CDN, configurar HTTPS, observabilidad, copias de seguridad y un proveedor SMTP transaccional.
