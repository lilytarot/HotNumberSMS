import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decryptMailboxSecret, encryptMailboxSecret, hashEmailCodeToken, findRecentEmailCode, refreshOutlookAccessToken } from '@/lib/outlook-mail';

export const runtime = 'nodejs';

export async function GET(req: NextRequest, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return NextResponse.json({ error: 'Este link não é válido.' }, { status: 404 });
  const link = await prisma.emailCodeLink.findUnique({ where: { tokenHash: hashEmailCodeToken(token) }, include: { mailbox: true } });
  if (!link) return NextResponse.json({ error: 'Este link não é válido.' }, { status: 404 });
  if (link.expiresAt <= new Date()) return NextResponse.json({ data: { status: 'expired', product_label: link.productLabel } }, { status: 410 });
  if (link.codeEncrypted) return NextResponse.json({ data: { status: 'ready', product_label: link.productLabel, code: decryptMailboxSecret(link.codeEncrypted), received_at: link.codeReceivedAt } });
  const now = new Date();
  if (link.lastCheckedAt && now.getTime() - link.lastCheckedAt.getTime() < 4000) return NextResponse.json({ data: { status: 'waiting', product_label: link.productLabel } });
  const lock = await prisma.emailCodeLink.updateMany({ where: { id: link.id, OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lt: new Date(now.getTime() - 4000) } }] }, data: { lastCheckedAt: now } });
  if (!lock.count) return NextResponse.json({ data: { status: 'waiting', product_label: link.productLabel } });
  try {
    const tokenResponse = await refreshOutlookAccessToken(decryptMailboxSecret(link.mailbox.refreshTokenEncrypted));
    if (tokenResponse.refresh_token) {
      await prisma.outlookMailbox.update({ where: { id: link.mailboxId }, data: { refreshTokenEncrypted: encryptMailboxSecret(tokenResponse.refresh_token), lastSyncedAt: now, status: 'connected' } });
    } else {
      await prisma.outlookMailbox.update({ where: { id: link.mailboxId }, data: { lastSyncedAt: now, status: 'connected' } });
    }
    const found = await findRecentEmailCode(tokenResponse.access_token, { since: new Date(link.createdAt.getTime() - 2 * 60 * 1000), expectedSender: link.expectedSender });
    if (!found) return NextResponse.json({ data: { status: 'waiting', product_label: link.productLabel } });
    await prisma.emailCodeLink.updateMany({ where: { id: link.id, codeEncrypted: null }, data: { codeEncrypted: encryptMailboxSecret(found.code), codeReceivedAt: found.receivedAt } });
    return NextResponse.json({ data: { status: 'ready', product_label: link.productLabel, code: found.code, received_at: found.receivedAt } });
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown';
    console.error('outlook_email_code_lookup_failed', { linkId: link.id, reason });
    if (reason === 'outlook_access_revoked') await prisma.outlookMailbox.update({ where: { id: link.mailboxId }, data: { status: 'disconnected' } }).catch(() => undefined);
    return NextResponse.json({ error: reason === 'outlook_access_revoked' ? 'A conexão Outlook foi revogada. Avise o suporte.' : 'Não foi possível consultar o e-mail agora. Tente novamente em instantes.' }, { status: 503 });
  }
}
