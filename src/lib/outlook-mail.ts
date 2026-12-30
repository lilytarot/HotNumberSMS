import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPES = ['openid', 'profile', 'email', 'offline_access', 'User.Read', 'Mail.Read'];

export function outlookConfig() {
  const clientId = process.env.MICROSOFT_CLIENT_ID;
  const clientSecret = process.env.MICROSOFT_CLIENT_SECRET;
  const tenant = process.env.MICROSOFT_TENANT_ID || 'common';
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.hotnumbersms.shop';
  if (!clientId || !clientSecret) throw new Error('outlook_oauth_not_configured');
  return { clientId, clientSecret, tenant, redirectUri: `${siteUrl.replace(/\/$/, '')}/api/admin/outlook/callback` };
}

function encryptionKey() {
  const raw = process.env.EMAIL_TOKEN_ENCRYPTION_KEY || '';
  if (!/^[a-f\d]{64}$/i.test(raw)) throw new Error('email_token_encryption_key_invalid');
  return Buffer.from(raw, 'hex');
}

export function encryptMailboxSecret(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptMailboxSecret(value: string) {
  const [version, ivText, tagText, encryptedText] = value.split('.');
  if (version !== 'v1' || !ivText || !tagText || !encryptedText) throw new Error('mailbox_secret_invalid');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]).toString('utf8');
}

export const hashEmailCodeToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const createEmailCodeToken = () => randomBytes(32).toString('base64url');

export function outlookAuthorizationUrl(state: string) {
  const config = outlookConfig();
  const url = new URL(`https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/authorize`);
  url.search = new URLSearchParams({ client_id: config.clientId, response_type: 'code', redirect_uri: config.redirectUri, response_mode: 'query', scope: SCOPES.join(' '), state, prompt: 'select_account' }).toString();
  return url.toString();
}

async function tokenRequest(params: URLSearchParams) {
  const config = outlookConfig();
  params.set('client_id', config.clientId);
  params.set('client_secret', config.clientSecret);
  const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(config.tenant)}/oauth2/v2.0/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params, cache: 'no-store' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.access_token !== 'string') throw new Error('outlook_token_exchange_failed');
  return data as { access_token: string; refresh_token?: string; expires_in?: number };
}

export async function exchangeOutlookCode(code: string) {
  const config = outlookConfig();
  return tokenRequest(new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: config.redirectUri, scope: SCOPES.join(' ') }));
}

export async function refreshOutlookAccessToken(refreshToken: string) {
  return tokenRequest(new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, scope: SCOPES.join(' ') }));
}

export async function getOutlookMailboxProfile(accessToken: string) {
  const response = await fetch(`${GRAPH}/me?$select=displayName,mail,userPrincipalName`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
  if (!response.ok) throw new Error('outlook_profile_lookup_failed');
  const data = await response.json();
  return { email: String(data.mail || data.userPrincipalName || '').toLowerCase(), displayName: typeof data.displayName === 'string' ? data.displayName : null };
}

export async function findRecentEmailCode(accessToken: string, options: { since: Date; expectedSender?: string | null }) {
  const since = options.since.toISOString();
  const url = new URL(`${GRAPH}/me/mailFolders/inbox/messages`);
  url.search = new URLSearchParams({ '$select': 'id,from,subject,body,receivedDateTime', '$top': '25', '$orderby': 'receivedDateTime desc', '$filter': `receivedDateTime ge ${since}` }).toString();
  const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
  if (!response.ok) throw new Error(response.status === 401 ? 'outlook_access_revoked' : 'outlook_mail_lookup_failed');
  const data = await response.json();
  const messages = Array.isArray(data.value) ? data.value as Array<{ from?: { emailAddress?: { address?: string } }; body?: { content?: string }; subject?: string; receivedDateTime?: string }> : [];
  const expected = options.expectedSender?.trim().toLowerCase();
  for (const message of messages) {
    const sender = String(message.from?.emailAddress?.address || '').toLowerCase();
    if (expected && !sender.includes(expected)) continue;
    const content = `${message.subject || ''}\n${message.body?.content || ''}`.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&');
    const labeled = content.match(/(?:c[oó]digo(?:\s+de\s+(?:verifica[cç][aã]o|autentica[cç][aã]o|seguran[cç]a))?|verification\s+code|security\s+code|authentication\s+code|auth\s+code|two[- ](?:factor|step)\s+code|2fa\s+code)[^\d]{0,48}(\d{4,8})/i);
    const code = labeled?.[1] || content.match(/(?:^|\D)(\d{6})(?:\D|$)/)?.[1];
    if (code) return { code, receivedAt: message.receivedDateTime ? new Date(message.receivedDateTime) : new Date() };
  }
  return null;
}
