# Contribuir

## Flujo de trabajo

1. Crea una rama descriptiva desde `main`.
2. Realiza cambios pequeños y enfocados.
3. Ejecuta las validaciones locales.
4. Abre un pull request con contexto, capturas si afecta a UI y notas de migración.

## Validaciones locales

```powershell
Set-Location frontend
npm ci
npm run lint
npm run build

Set-Location ../backend
node --check index.js
node --check src/auth.js
node --check src/chat.js
```

Si modificas el esquema, añade una nueva migración SQL numerada y documenta el cambio en el pull request.
