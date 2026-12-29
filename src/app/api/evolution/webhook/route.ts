import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

function secretMatches(provided: string | null, expected: string) {
  if (!provided) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

function digitsToE164(value: unknown) {
  if (typeof value !== 'string') return null;
  const digits = value.split('@')[0].replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}

function messageText(message: any) {
  const inner = message?.message || message?.data?.message || {};
  return [inner.conversation, inner.extendedTextMessage?.text, inner.imageMessage?.caption, inner.videoMessage?.caption, inner.documentMessage?.caption]
    .find((value) => typeof value === 'string')?.trim() || '';
}

function messageStatus(payload: any) {
  const value = String(payload?.data?.update?.status || payload?.data?.status || payload?.status || '').toLowerCase();
  if (value.includes('read') || value === '4') return 'read';
  if (value.includes('deliver') || value === '3') return 'delivered';
  if (value.includes('sent') || value === '2') return 'sent';
  if (value.includes('fail') || value.includes('error')) return 'failed';
  return null;
}

export async function POST(req: NextRequest) {
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: 'Webhook não configurado.' }, { status: 503 });
  if (!secretMatches(req.headers.get('x-evolution-webhook-secret'), secret)) return NextResponse.json({ error: 'Assinatura inválida.' }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: 'Payload muito grande.' }, { status: 413 });
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 }); }
  const event = String(payload?.event || payload?.type || '').toUpperCase().replaceAll('-', '_');
  const providerName = String(payload?.instance || payload?.instanceName || payload?.data?.instance || payload?.data?.instanceName || '');
  if (!event || !providerName) return NextResponse.json({ error: 'Evento incompleto.' }, { status: 400 });
  const sender = await prisma.senderInstance.findUnique({ where: { providerName }, select: { id: true, status: true, connectedPhone: true } });
  if (!sender) return NextResponse.json({ ok: true, ignored: true });

  try {
    if (event === 'CONNECTION_UPDATE') {
      const rawState = String(payload?.data?.state || payload?.data?.instance?.state || '').toLowerCase();
      const status = rawState === 'open' || rawState === 'connected' ? 'conectado' : rawState === 'connecting' ? 'conectando' : 'desconectado';
      const owner = payload?.data?.instance?.ownerJid || payload?.data?.owner || payload?.data?.wid?.user;
      const phone = digitsToE164(owner);
      await prisma.senderInstance.update({ where: { id: sender.id }, data: { status, ...(phone ? { connectedPhone: phone } : {}), lastActivityAt: new Date(), lastSyncedAt: new Date(), lastError: null } });
      await prisma.heatingAuditLog.create({ data: { action: 'sender_connection_status', entityType: 'sender', entityId: sender.id, metadata: { status } } });
      return NextResponse.json({ ok: true });
    }
    if (event === 'MESSAGES_UPDATE' || event === 'SEND_MESSAGE_UPDATE') {
      const items = Array.isArray(payload?.data) ? payload.data : [payload?.data];
      const status = messageStatus(payload);
      if (status) {
        for (const item of items) {
          const externalId = String(item?.key?.id || item?.id || payload?.data?.key?.id || '');
          if (!externalId) continue;
          await prisma.heatingMessage.updateMany({ where: { senderId: sender.id, providerMessageId: externalId }, data: { status, lastError: null } });
        }
      }
      return NextResponse.json({ ok: true });
    }
    if (event !== 'MESSAGES_UPSERT') return NextResponse.json({ ok: true, ignored: true });
    const messages = Array.isArray(payload?.data) ? payload.data : [payload?.data];
    for (const item of messages) {
      if (item?.key?.fromMe) continue;
      const remoteJid = String(item?.key?.remoteJid || '');
      if (!remoteJid.endsWith('@s.whatsapp.net')) continue;
      const fromE164 = digitsToE164(remoteJid);
      const text = messageText(item);
      if (!fromE164 || !text) continue;
      const recipient = await prisma.recipientNumber.findFirst({
        where: { phoneE164: fromE164, status: 'active', subscription: { status: 'active', expiresAt: { gt: new Date() } } },
        select: { id: true },
      });
      const command = text.trim().toLocaleUpperCase('pt-BR').replace(/[!.\s]+$/g, '');
      if (command === 'SAIR' || command === 'STOP') {
        await prisma.heatingOptOut.upsert({ where: { senderId_phoneE164: { senderId: sender.id, phoneE164: fromE164 } }, create: { senderId: sender.id, phoneE164: fromE164, reason: command.toLowerCase() }, update: { reason: command.toLowerCase() } });
        if (recipient) await prisma.recipientNumber.update({ where: { id: recipient.id }, data: { status: 'opted_out' } });
        await prisma.heatingAuditLog.create({ data: { action: 'recipient_opt_out', entityType: 'sender', entityId: sender.id, metadata: { matchedRecipient: Boolean(recipient) } } });
      }
      if (!recipient) continue;
      const externalMessageId = typeof item?.key?.id === 'string' ? item.key.id : null;
      try {
        await prisma.inboxEvent.create({ data: { senderId: sender.id, recipientId: recipient.id, externalMessageId, fromE164, text } });
        await prisma.recipientNumber.update({ where: { id: recipient.id }, data: { lastMessageAt: new Date() } });
        await prisma.senderInstance.update({ where: { id: sender.id }, data: { lastActivityAt: new Date() } });
        await prisma.heatingAuditLog.create({ data: { action: 'inbox_message_received', entityType: 'recipient', entityId: recipient.id, metadata: { senderId: sender.id } } });
      } catch (error) {
        if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002')) throw error;
      }
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Não foi possível processar o evento.' }, { status: 500 });
  }
}
