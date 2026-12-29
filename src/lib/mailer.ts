import nodemailer from 'nodemailer';

export function isMailerConfigured() {
  return Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_APP_PASSWORD?.trim() && (process.env.SMTP_FROM_EMAIL?.trim() || process.env.SMTP_USER?.trim()));
}

function sendAuthEmail(to: string, subject: string, heading: string, intro: string, actionLabel: string, actionUrl: string, footer: string) {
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
  return transporter.sendMail({
    from: { name: process.env.SMTP_FROM_NAME || 'HotNumber', address: from },
    to,
    subject,
    text: `${intro}\n\n${actionLabel}:\n${actionUrl}\n\n${footer}`,
    html: `<div style="margin:0;background:#f6f5f3;padding:32px 14px;font-family:Arial,sans-serif;color:#171717"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #eee7df;border-radius:16px;overflow:hidden"><div style="height:6px;background:linear-gradient(90deg,#E63912,#FF6A00,#FF8C00)"></div><div style="padding:32px"><p style="margin:0 0 10px;color:#e45b0b;font-size:11px;font-weight:bold;letter-spacing:1px">HOTNUMBER · SEGURANÇA DA CONTA</p><h1 style="margin:0 0 12px;font-size:24px">${heading}</h1><p style="margin:0 0 24px;color:#68625c;font-size:14px;line-height:1.6">${intro}</p><a href="${actionUrl}" style="display:inline-block;padding:14px 20px;border-radius:9px;background:#FF6A00;color:#fff;text-decoration:none;font-size:14px;font-weight:bold">${actionLabel}</a><p style="margin:24px 0 8px;color:#77716a;font-size:12px;line-height:1.6">Se o botão não abrir, use este endereço:</p><p style="margin:0;color:#a84208;font-size:12px;line-height:1.6;word-break:break-all">${actionUrl}</p><p style="margin:24px 0 0;padding-top:18px;border-top:1px solid #eee9e3;color:#89827b;font-size:11px;line-height:1.6">${footer}</p></div></div></div>`,
  });
}

export function sendPasswordResetEmail(to: string, resetUrl: string) {
  return sendAuthEmail(
    to,
    'Redefinição de senha da sua conta HotNumber',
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
    'Confirme seu e-mail',
    'Sua conta HotNumber foi criada. Confirme seu endereço para liberar o acesso ao painel. O link expira em 24 horas.',
    'Confirmar meu e-mail',
    verificationUrl,
    'Se você não criou uma conta HotNumber, ignore esta mensagem.',
  );
}
