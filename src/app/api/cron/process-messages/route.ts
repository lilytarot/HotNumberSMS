import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { calculateTypingSeconds, sendEvolutionTextWithTyping } from '@/lib/evolution';
export const runtime = 'nodejs';
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim(); if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  const now = new Date(); const staleBefore = new Date(now.getTime() - 120_000);
  await prisma.heatingMessage.updateMany({ where: { status: 'sending', updatedAt: { lt: staleBefore } }, data: { status: 'queued', nextAttemptAt: now, lastError: 'Tentativa interrompida; retomada automática.' } });
  const pending = await prisma.heatingMessage.findMany({ where: { status: 'queued', OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }] }, orderBy: { createdAt: 'asc' }, take: 50, include: { sender: true, recipient: { include: { subscription: true } } } }); let sent = 0, retried = 0, failed = 0;
  for (const m of pending) {
    if (m.sender.status !== 'conectado' || m.sender.sendsPaused) continue; const expiry = m.recipient.subscription.expiresAt;
    if (m.recipient.status !== 'active' || m.recipient.subscription.status !== 'active' || !expiry || expiry <= now) { await prisma.heatingMessage.updateMany({ where: { id: m.id, status: 'queued' }, data: { status: 'failed', lastError: 'A assinatura expirou antes do envio.' } }); failed++; continue; }
    const claim = await prisma.heatingMessage.updateMany({ where: { id: m.id, status: 'queued' }, data: { status: 'sending', attemptCount: { increment: 1 } } }); if (!claim.count) continue;
    const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const today = await prisma.heatingMessage.count({ where: { senderId: m.senderId, OR: [{ sentAt: { gte: midnight }, status: { in: ['sent', 'delivered', 'read'] } }, { status: 'sending', updatedAt: { gte: midnight } }] } });
    if (today > m.sender.dailyLimit) { const tomorrow = new Date(midnight); tomorrow.setUTCDate(tomorrow.getUTCDate()+1); await prisma.heatingMessage.update({ where: { id: m.id }, data: { status: 'queued', nextAttemptAt: tomorrow, lastError: 'Limite diário do remetente atingido.' } }); continue; }
    try { const typingDelayMs = m.typingDelayMs ?? (m.sender.typingEnabled ? calculateTypingSeconds(m.text, m.sender.typingMaxSeconds) * 1000 : 0); const provider = await sendEvolutionTextWithTyping(m.sender.providerName, m.recipient.phoneE164, m.text, typingDelayMs); const providerId = provider?.key?.id || provider?.message?.key?.id || provider?.id || null;
      await prisma.heatingMessage.update({ where: { id: m.id }, data: { status: 'sent', sentAt: new Date(), providerMessageId: providerId ? String(providerId) : null, nextAttemptAt: null, lastError: null } }); await prisma.recipientNumber.update({ where: { id: m.recipientId }, data: { totalMessagesSent: { increment: 1 }, lastMessageAt: new Date() } }); await prisma.senderInstance.update({ where: { id: m.senderId }, data: { lastActivityAt: new Date(), lastError: null } }); await prisma.heatingAuditLog.create({ data: { action: 'message_sent', entityType: 'message', entityId: m.id, metadata: { senderId: m.senderId, recipientId: m.recipientId } } }); sent++;
    } catch (error) { const attempts = m.attemptCount + 1, stopped = attempts >= 8; await prisma.heatingMessage.update({ where: { id: m.id }, data: { status: stopped ? 'failed' : 'queued', attemptCount: attempts, nextAttemptAt: stopped ? null : new Date(Date.now() + Math.min(3600, 15 * 2 ** (attempts - 1)) * 1000), lastError: error instanceof Error ? error.message.slice(0, 300) : 'Evolution indisponível.' } }); await prisma.heatingAuditLog.create({ data: { action: stopped ? 'message_failed' : 'message_retry_scheduled', entityType: 'message', entityId: m.id, metadata: { attempt: attempts } } }); if (stopped) failed++; else retried++; }
  }
  return NextResponse.json({ ok: true, checked: pending.length, sent, retried, failed });
}
