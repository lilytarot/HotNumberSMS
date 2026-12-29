export type OfficialEmailTemplateInput = {
  notificationType: 'account-verification' | 'password-reset' | 'email-change' | 'security' | 'authentication-code' | 'invitation' | 'administrative' | 'transactional';
  heading: string;
  intro: string;
  actionLabel: string;
  actionUrl: string;
  validity: string;
  footer: string;
  logoUrl: string;
};

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

export function renderOfficialEmailTemplate(input: OfficialEmailTemplateInput) {
  const heading = escapeHtml(input.heading);
  const intro = escapeHtml(input.intro);
  const actionLabel = escapeHtml(input.actionLabel);
  const actionUrl = escapeHtml(input.actionUrl);
  const validity = escapeHtml(input.validity);
  const footer = escapeHtml(input.footer);
  const logoUrl = escapeHtml(input.logoUrl);
  const notificationLabel = input.notificationType === 'password-reset' ? 'Recuperação de senha' : input.notificationType === 'account-verification' ? 'Confirmação de cadastro' : 'Aviso de segurança';

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${heading}</title>
  <style>
    @media only screen and (max-width:600px) {
      .email-outer-pad { padding: 12px 7px !important; }
      .email-header-pad { padding: 14px 18px !important; }
      .email-logo { width: 136px !important; }
      .email-security-copy { font-size: 11px !important; }
      .email-main-pad { padding-right: 19px !important; padding-left: 19px !important; }
      .email-heading { font-size: 27px !important; }
      .email-intro { font-size: 15px !important; }
      .email-cta { width: 100% !important; }
      .email-cta-link { padding: 16px 8px !important; font-size: 16px !important; }
      .email-link-pad { padding: 13px !important; }
      .email-benefit-cell { display: block !important; width: 100% !important; padding: 12px 18px !important; text-align: left !important; }
      .email-benefit-separator { display: none !important; }
      .email-footer-logo { width: 138px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#f3f3f3;font-family:Arial,Helvetica,sans-serif;color:#171a20;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(notificationLabel)} · ${intro}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#f3f3f3;">
    <tr><td class="email-outer-pad" align="center" style="padding:22px 14px;">
      <table class="email-shell" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:760px;border:1px solid #e2e3e5;border-radius:18px;overflow:hidden;background:#ffffff;border-collapse:separate;border-spacing:0;">
        <tr><td height="8" style="height:8px;background:#f4510b;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td class="email-header-pad" style="padding:18px 34px;border-bottom:1px solid #e7e8ea;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td align="left" valign="middle" style="width:55%;"><img class="email-logo" src="${logoUrl}" width="190" alt="HotNumber — Números Aquecidos" style="display:block;width:190px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;"></td>
              <td align="right" valign="middle" style="width:45%;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="border-collapse:collapse;">
                  <tr>
                    <td valign="middle" style="padding-right:11px;"><table role="presentation" width="36" height="40" cellpadding="0" cellspacing="0" border="0" style="width:36px;height:40px;border:2px solid #ff6a3d;border-radius:14px 14px 14px 4px;border-collapse:separate;"><tr><td align="center" valign="middle" style="color:#f4510b;font-size:20px;font-weight:bold;line-height:1;">✓</td></tr></table></td>
                    <td align="left" valign="middle" style="font-family:Arial,Helvetica,sans-serif;"><strong class="email-security-copy" style="display:block;color:#171a20;font-size:15px;line-height:1.3;">Central de Segurança</strong><span class="email-security-copy" style="display:block;color:#68707a;font-size:13px;line-height:1.4;">Sua conta protegida</span></td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td></tr>
        <tr><td class="email-main-pad" align="center" style="padding:26px 48px 0;">
          <table role="presentation" width="80" height="80" cellpadding="0" cellspacing="0" border="0" style="width:80px;height:80px;border:2px solid #ffd19f;border-radius:21px;background:#fff0dc;border-collapse:separate;">
            <tr><td align="center" valign="middle" style="color:#ed4e0b;font-family:Arial,Helvetica,sans-serif;font-size:43px;line-height:1;">&#9993;</td></tr>
          </table>
          <h1 class="email-heading" style="margin:16px 0 12px;color:#171a20;font-family:Arial,Helvetica,sans-serif;font-size:38px;line-height:1.17;font-weight:750;letter-spacing:-.7px;text-align:center;">${heading}</h1>
          <p class="email-intro" style="max-width:620px;margin:0 auto;color:#59616c;font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:1.55;text-align:center;">${intro}</p>
        </td></tr>
        <tr><td align="center" style="padding:25px 28px 0;">
          <table class="email-cta" role="presentation" width="72%" cellpadding="0" cellspacing="0" border="0" style="width:72%;max-width:520px;border-collapse:separate;">
            <tr><td align="center" bgcolor="#f4510b" style="border:1px solid #e64a08;border-radius:12px;background:#f4510b;">
              <a class="email-cta-link" href="${actionUrl}" style="display:block;padding:18px 14px;border-radius:12px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:1.2;font-weight:bold;text-align:center;text-decoration:none;white-space:nowrap;">${actionLabel} &nbsp; →</a>
            </td></tr>
          </table>
        </td></tr>
        <tr><td align="center" style="padding:16px 26px 0;color:#68707a;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;text-align:center;">
          <span style="color:#6e747b;font-size:19px;vertical-align:middle;">◷</span>&nbsp; O link expira em <strong style="color:#e9510c;">${validity}</strong>.
        </td></tr>
        <tr><td class="email-main-pad" style="padding:27px 48px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border:1px solid #dfe1e4;border-radius:14px;background:#f7f7f8;border-collapse:separate;">
            <tr><td class="email-link-pad" style="padding:17px 20px 18px;">
              <p style="margin:0 0 5px;color:#171a20;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.35;font-weight:bold;">Não conseguiu abrir o botão?</p>
              <p style="margin:0 0 10px;color:#59616c;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.45;">Copie e cole o link abaixo no seu navegador:</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border:1px solid #d9dce0;border-radius:9px;background:#ffffff;border-collapse:separate;">
                <tr><td style="padding:11px 13px;color:#20242a;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;word-break:break-all;overflow-wrap:anywhere;"><a href="${actionUrl}" style="color:#20242a;text-decoration:none;word-break:break-all;overflow-wrap:anywhere;">${actionUrl}</a></td><td width="48" align="center" valign="middle" style="width:48px;padding:0 10px;border-left:1px solid #e4e4e5;color:#ed4e0b;font-size:23px;">▢</td></tr>
              </table>
            </td></tr>
          </table>
        </td></tr>
        <tr><td class="email-main-pad" align="center" style="padding:20px 48px 26px;color:#59616c;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;text-align:center;">${footer}</td></tr>
        <tr><td style="padding:16px 20px;background:#fff5ec;border-top:1px solid #f1e5dc;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td class="email-benefit-cell" width="33.33%" align="left" valign="middle" style="width:33.33%;padding:10px 12px;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="top" style="padding-right:10px;color:#f4510b;font-size:26px;line-height:1;">ϟ</td><td valign="middle"><strong style="display:block;color:#171a20;font-size:14px;line-height:1.3;">Ativação rápida</strong><span style="display:block;color:#59616c;font-size:12px;line-height:1.4;">Libere seu acesso em poucos segundos</span></td></tr></table></td>
              <td class="email-benefit-separator" width="1" style="width:1px;background:#d8d5d1;font-size:0;line-height:0;">&nbsp;</td>
              <td class="email-benefit-cell" width="33.33%" align="left" valign="middle" style="width:33.33%;padding:10px 12px;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="top" style="padding-right:10px;color:#f4510b;font-size:25px;line-height:1;">✓</td><td valign="middle"><strong style="display:block;color:#171a20;font-size:14px;line-height:1.3;">Conta segura</strong><span style="display:block;color:#59616c;font-size:12px;line-height:1.4;">Seus dados protegidos com alta segurança</span></td></tr></table></td>
              <td class="email-benefit-separator" width="1" style="width:1px;background:#d8d5d1;font-size:0;line-height:0;">&nbsp;</td>
              <td class="email-benefit-cell" width="33.33%" align="left" valign="middle" style="width:33.33%;padding:10px 12px;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="top" style="padding-right:10px;color:#f4510b;font-size:25px;line-height:1;">◉</td><td valign="middle"><strong style="display:block;color:#171a20;font-size:14px;line-height:1.3;">Suporte dedicado</strong><span style="display:block;color:#59616c;font-size:12px;line-height:1.4;">Ajuda sempre que você precisar</span></td></tr></table></td>
            </tr>
          </table>
        </td></tr>
        <tr><td align="center" style="padding:14px 20px 12px;background:#15191f;border-top:1px solid #272b32;">
          <img class="email-footer-logo" src="${logoUrl}" width="165" alt="HotNumber — Números Aquecidos" style="display:block;width:165px;max-width:100%;height:auto;margin:0 auto;border:0;outline:none;text-decoration:none;">
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
