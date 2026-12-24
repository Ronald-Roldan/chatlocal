import nodemailer from 'nodemailer';

const escapeHtml = (value) => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;');

export const createMailer = (config) => {
  const transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user
      ? { user: config.smtp.user, pass: config.smtp.password }
      : undefined,
  });

  return {
    sendVerificationEmail: async ({ email, displayName, code, expiresInMinutes }) => {
      const safeName = escapeHtml(displayName);
      await transport.sendMail({
        from: config.smtp.from,
        to: email,
        subject: 'Tu código de verificación',
        text: `Hola ${displayName}, tu código de verificación es ${code}. Caduca en ${expiresInMinutes} minutos.`,
        html: `<p>Hola ${safeName},</p><p>Tu código de verificación es:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>Caduca en ${expiresInMinutes} minutos.</p>`,
      });
    },
    sendPasswordResetEmail: async ({ email, displayName, code, expiresInMinutes }) => {
      const safeName = escapeHtml(displayName);
      await transport.sendMail({
        from: config.smtp.from,
        to: email,
        subject: 'Código para recuperar tu contraseña',
        text: `Hola ${displayName}, tu código para recuperar la contraseña es ${code}. Caduca en ${expiresInMinutes} minutos.`,
        html: `<p>Hola ${safeName},</p><p>Tu código para recuperar la contraseña es:</p><p style="font-size:28px;font-weight:700;letter-spacing:8px">${code}</p><p>Caduca en ${expiresInMinutes} minutos.</p>`,
      });
    },
  };
};
