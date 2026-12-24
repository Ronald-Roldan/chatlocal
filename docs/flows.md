# Flujos principales

## Registro y verificación

```mermaid
sequenceDiagram
    actor Usuario
    participant UI as React
    participant API as Express
    participant DB as PostgreSQL
    participant SMTP as Correo

    Usuario->>UI: Completa nombre, correo y contraseña
    UI->>API: POST /api/auth/register
    API->>DB: Guarda usuario y hash de contraseña
    API->>DB: Guarda código HMAC con expiración
    API->>SMTP: Envía código de 6 dígitos
    API-->>UI: Cuenta creada
    Usuario->>UI: Introduce el código
    UI->>API: POST /api/auth/verify-email
    API->>DB: Valida código y marca correo verificado
    API-->>UI: Usuario verificado
```

## Recuperación de contraseña

```mermaid
sequenceDiagram
    actor Usuario
    participant UI as React
    participant API as Express
    participant DB as PostgreSQL
    participant SMTP as Correo

    Usuario->>UI: Solicita recuperar contraseña
    UI->>API: POST /api/auth/forgot-password
    API->>DB: Invalida códigos anteriores
    API->>DB: Guarda código de recuperación hashado
    API->>SMTP: Envía código temporal
    API-->>UI: Respuesta genérica
    Usuario->>UI: Introduce código y nueva contraseña
    UI->>API: POST /api/auth/reset-password
    API->>DB: Valida código, intentos y expiración
    API->>DB: Actualiza contraseña y revoca sesiones
    API-->>UI: Contraseña actualizada
```

## Mensajería en tiempo real

```mermaid
sequenceDiagram
    actor A as Usuario A
    participant UIA as UI A
    participant WS as WebSocket hub
    participant DB as PostgreSQL
    participant UIB as UI B
    actor B as Usuario B

    A->>UIA: Escribe un mensaje
    UIA->>WS: message {to, body}
    WS->>DB: Persiste mensaje
    WS-->>UIA: Mensaje creado
    WS-->>UIB: Nuevo mensaje
    B->>UIB: Abre/lee el mensaje
    UIB->>WS: read {messageId}
    WS->>DB: Marca read_at
    WS-->>UIA: Estado leído
```
