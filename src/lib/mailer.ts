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
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.hotnumbersms.shop';
  const logoUrl = new URL('/logotipo-oficial.png', siteUrl).toString();
  const safeActionUrl = actionUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeLogoUrl = logoUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const purpose = actionLabel.toLowerCase().includes('senha') ? 'RECUPERAÇÃO DE SENHA' : 'CONFIRMAÇÃO DE E-MAIL';
  return transporter.sendMail({
    from: { name: process.env.SMTP_FROM_NAME || 'HotNumber', address: from },
    to,
    subject,
    text: `${intro}\n\n${actionLabel}:\n${actionUrl}\n\n${footer}`,
    html: `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f4f2ef;font-family:Arial,Helvetica,sans-serif;color:#171717"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${intro}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f2ef"><tr><td align="center" style="padding:38px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#fff;border:1px solid #e9e3dc;border-radius:20px;overflow:hidden"><tr><td height="6" style="height:6px;background:#ff6a00;font-size:0;line-height:0">&nbsp;</td></tr><tr><td style="padding:22px 34px;border-bottom:1px solid #f0ece7"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="left"><img src="${safeLogoUrl}" width="148" alt="HotNumber" style="display:block;width:148px;max-width:100%;height:auto;border:0"></td><td align="right" style="color:#8a8178;font-size:10px;font-weight:bold;letter-spacing:1.2px">CENTRAL DE SEGURANÇA</td></tr></table></td></tr><tr><td style="padding:35px 34px 12px"><span style="display:inline-block;padding:7px 11px;border:1px solid #ffe4ca;border-radius:20px;background:#fff6ed;color:#b94b0c;font-size:10px;font-weight:bold;letter-spacing:1px">${purpose}</span><h1 style="margin:17px 0 9px;color:#171717;font-size:28px;line-height:1.2;letter-spacing:-.55px">${heading}</h1><p style="margin:0;color:#625c56;font-size:15px;line-height:1.7">${intro}</p></td></tr><tr><td align="left" style="padding:20px 34px 11px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#e95008" style="border-radius:10px"><a href="${safeActionUrl}" style="display:inline-block;padding:15px 24px;border:1px solid #e95008;border-radius:10px;color:#fff;text-decoration:none;font-size:14px;font-weight:bold;line-height:1.2">${actionLabel}</a></td></tr></table></td></tr><tr><td style="padding:3px 34px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:9px 11px;border-radius:8px;background:#fff8f1;color:#806a57;font-size:12px;line-height:1.5">${purpose === 'CONFIRMAÇÃO DE E-MAIL' ? 'Link válido por <strong style="color:#51443a">24 horas</strong>.' : 'Por segurança, este link expira em <strong style="color:#51443a">30 minutos</strong>.'}</td></tr></table></td></tr><tr><td style="padding:24px 34px 30px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#faf9f7;border:1px solid #eee9e3;border-radius:12px"><tr><td style="padding:16px"><p style="margin:0 0 6px;color:#39342f;font-size:12px;font-weight:bold">Não conseguiu abrir o botão?</p><p style="margin:0 0 9px;color:#817970;font-size:12px;line-height:1.5">Copie e cole este link no navegador:</p><a href="${safeActionUrl}" style="color:#c34d0b;font-size:12px;line-height:1.6;word-break:break-all;text-decoration:underline">${safeActionUrl}</a></td></tr></table><p style="margin:19px 0 0;color:#827b74;font-size:12px;line-height:1.65">${footer}</p></td></tr><tr><td align="center" style="padding:18px 24px;background:#faf9f7;border-top:1px solid #f0ece7;color:#938c84;font-size:10px;line-height:1.7"><strong style="color:#4e4944;letter-spacing:1.15px">HOTNUMBER</strong><br>Segurança da conta · Mensagem automática</td></tr></table></td></tr></table></body></html>`,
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
