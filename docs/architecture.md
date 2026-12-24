# Arquitectura técnica

## Vista de componentes

```mermaid
flowchart TB
    subgraph Client[Cliente]
        Browser[Navegador]
        React[React UI]
        Browser --> React
    end

    subgraph Server[Backend]
        Express[Express 5]
        Auth[Router de autenticación]
        Chat[Router de chat]
        WS[WebSocket hub]
        Mailer[Nodemailer]
        Config[Config validada con Zod]
        Express --> Auth
        Express --> Chat
        Express --> WS
        Express --> Config
        Auth --> Mailer
    end

    subgraph Data[Persistencia]
        PostgreSQL[(PostgreSQL)]
        Migrations[Migraciones SQL]
        PostgreSQL --> Migrations
    end

    React -->|REST| Express
    React <-->|Eventos en tiempo real| WS
    Auth --> PostgreSQL
    Chat --> PostgreSQL
    WS --> PostgreSQL
    Mailer --> SMTP[SMTP]
```

## Límites de responsabilidad

| Componente | Responsabilidad |
| --- | --- |
| React | Formularios, estado de sesión, conversaciones y responsive UI |
| Express | HTTP, validación, headers de seguridad y manejo de errores |
| Auth | Registro, verificación, login, recuperación y sesiones |
| Chat | Usuarios, mensajes, lecturas, pins y búsqueda |
| WebSocket hub | Mensajes, typing y estados en tiempo real |
| PostgreSQL | Usuarios, códigos, sesiones, mensajes y migraciones |
| Nodemailer | Códigos de verificación y recuperación |

## Persistencia

```mermaid
erDiagram
    USERS ||--o{ VERIFICATION_CODES : receives
    USERS ||--o{ AUTH_SESSIONS : owns
    USERS ||--o{ MESSAGES : sends
    USERS ||--o{ MESSAGES : receives
    USERS ||--o{ MESSAGE_PINS : creates
    MESSAGES ||--o{ MESSAGE_PINS : contains

    USERS {
        uuid id PK
        varchar name
        citext email UK
        text password_hash
        boolean email_verified
        text avatar_url
        timestamptz created_at
    }
    VERIFICATION_CODES {
        uuid id PK
        uuid user_id FK
        varchar purpose
        text code_hash
        timestamptz expires_at
        integer attempts
        timestamptz consumed_at
    }
    AUTH_SESSIONS {
        uuid id PK
        uuid user_id FK
        text token_hash
        timestamptz expires_at
        timestamptz revoked_at
    }
    MESSAGES {
        uuid id PK
        uuid sender_id FK
        uuid recipient_id FK
        text body
        timestamptz delivered_at
        timestamptz read_at
    }
    MESSAGE_PINS {
        uuid user_id FK
        uuid message_id FK
        timestamptz created_at
    }
```

## Despliegue recomendado

```mermaid
flowchart LR
    DNS[Dominio + HTTPS] --> Web[Servicio web Node]
    Web --> DB[(PostgreSQL administrado)]
    Web --> SMTP[SMTP transaccional]
    Web --> Logs[Logs y métricas]
    Backup[Backups automáticos] --> DB
```

En producción, el frontend puede servirse desde CDN y la API desde un servicio Node separado. El WebSocket debe tener soporte de conexiones persistentes y, si hay varias réplicas, usar un broker compartido para eventos.
