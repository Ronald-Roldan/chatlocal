# Seguridad

## Reportar una vulnerabilidad

No publiques detalles de una vulnerabilidad en un issue público. Envía una descripción privada al propietario del repositorio con pasos reproducibles, impacto y una propuesta de mitigación.

## Controles implementados

- Contraseñas con `scrypt` y salt aleatorio.
- Códigos de verificación y recuperación protegidos con HMAC y `AUTH_CODE_PEPPER`.
- Expiración, consumo único y límite de intentos para códigos.
- Rate limiting para operaciones sensibles.
- Tokens de sesión opacos, hashados y revocables.
- Revocación de sesiones al cambiar la contraseña.
- Respuesta genérica en recuperación para reducir enumeración de cuentas.
- Validación de entrada con Zod y consultas parametrizadas.
- Helmet y ocultación de `x-powered-by`.

## Checklist antes de producción

- [ ] Ejecutar detrás de HTTPS.
- [ ] Usar un PostgreSQL administrado con TLS y backups automáticos.
- [ ] Generar un `AUTH_CODE_PEPPER` nuevo y mantenerlo fuera del repositorio.
- [ ] Usar SMTP transaccional con SPF, DKIM y DMARC.
- [ ] Mover avatares a almacenamiento de objetos/CDN.
- [ ] Configurar logs centralizados, alertas y trazabilidad.
- [ ] Definir política de retención y eliminación de mensajes.
- [ ] Probar restauración de backups.
- [ ] Revisar CORS, `TRUST_PROXY` y límites del reverse proxy.
- [ ] Añadir MFA, bloqueo/reportes y control de sesiones activas si el riesgo del producto lo requiere.
