import nodemailer from 'nodemailer';
import { renderOfficialEmailTemplate } from '@/lib/email-template';

export function isMailerConfigured() {
  return Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_APP_PASSWORD?.trim() && (process.env.SMTP_FROM_EMAIL?.trim() || process.env.SMTP_USER?.trim()));
}

type AuthEmailType = 'account-verification' | 'password-reset';

function sendAuthEmail(to: string, subject: string, notificationType: AuthEmailType, heading: string, intro: string, actionLabel: string, actionUrl: string, footer: string) {
  const user = process.env.SMTP_USER?.trim();
  const appPassword = process.env.SMTP_APP_PASSWORD?.trim();
  const from = process.env.SMTP_FROM_EMAIL?.trim() || user;
  if (!user || !appPassword || !from) throw new Error('Email sender is not configured');
  const port = Number(process.env.SMTP_PORT || 465);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user, pass: appPassword },
  });
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.hotnumbersms.shop';
  const logoUrl = new URL('/logotipo-oficial.png', siteUrl).toString();
  const validity = notificationType === 'password-reset' ? '30 minutos' : '24 horas';
  const html = renderOfficialEmailTemplate({ notificationType, heading, intro, actionLabel, actionUrl, validity, footer, logoUrl });
  return transporter.sendMail({
    from: { name: process.env.SMTP_FROM_NAME || 'HotNumber', address: from },
    to,
    subject,
    text: `${intro}\n\n${actionLabel}:\n${actionUrl}\n\n${footer}`,
    html,
  });
}

export function sendPasswordResetEmail(to: string, resetUrl: string) {
  return sendAuthEmail(
    to,
    'Redefinição de senha da sua conta HotNumber',
    'password-reset',
    'Redefina sua senha',
    'Recebemos um pedido para criar uma nova senha para sua conta. O link expira em 30 minutos.',
    'Criar nova senha',
    resetUrl,
    'Se você não solicitou esta alteração, ignore esta mensagem. Sua senha atual continuará funcionando.',
  );
}

export function sendAccountVerificationEmail(to: string, verificationUrl: string) {
  return sendAuthEmail(
    to,
    'Confirme seu e-mail da HotNumber',
    'account-verification',
    'Confirme seu e-mail',
    'Sua conta HotNumber foi criada. Confirme seu endereço para liberar o acesso ao painel. O link expira em 24 horas.',
    'Confirmar meu e-mail',
    verificationUrl,
    'Se você não criou uma conta HotNumber, ignore esta mensagem.',
  );
}
