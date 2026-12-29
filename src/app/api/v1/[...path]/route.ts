import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { calculateTypingSeconds } from '@/lib/evolution';
import { deliverMuseMessage } from '@/lib/muse-message-delivery';
import { MEDIA_MAX_BYTES } from '@/lib/media-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ path: string[] }> };
const err = (code: string, message: string, status = 400) => NextResponse.json({ error: { code, message } }, { status });
async function auth(req: NextRequest) {
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(hnm_[A-Za-z0-9_-]{32,})$/)?.[1];
  if (!token) return { response: err('unauthorized', 'Informe uma chave Muse válida.', 401) };
  const keyHash = createHash('sha256').update(token).digest('hex');
  const key = await prisma.museApiKey.findFirst({ where: { keyHash, revokedAt: null }, select: { id: true } });
  if (!key) return { response: err('unauthorized', 'Chave Muse inválida ou revogada.', 401) };
  const start = new Date(); start.setUTCSeconds(0, 0);
  const rate = await prisma.museApiRateLimit.upsert({ where: { apiKeyId_windowAt: { apiKeyId: key.id, windowAt: start } }, create: { apiKeyId: key.id, windowAt: start, count: 1 }, update: { count: { increment: 1 } }, select: { count: true } });
  await prisma.museApiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  if (rate.count > 120) return { response: err('rate_limited', 'Limite de 120 chamadas por minuto excedido.', 429) };
  return { keyId: key.id, response: null };
}
const activeWhere = { status: 'active', expiresAt: { gt: new Date() } };
const remaining = (date: Date | null) => date ? Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86400000)) : 0;
async function jsonBody(req: NextRequest) { try { return await req.json(); } catch { return null; } }
async function sendQueued(messageId: string) {
  const message = await prisma.heatingMessage.findUnique({ where: { id: messageId }, include: { sender: true, media: true, recipient: { include: { subscription: true } } } });
  if (!message || message.status !== 'queued') return message;
  const now = new Date();
  if (message.recipient.status !== 'active' || message.recipient.subscription.status !== 'active' || !message.recipient.subscription.expiresAt || message.recipient.subscription.expiresAt <= now) {
    await prisma.heatingMessage.update({ where: { id: message.id }, data: { status: 'failed', lastError: 'A assinatura expirou antes do envio.' } });
    return prisma.heatingMessage.findUnique({ where: { id: message.id } });
  }
  if (message.sender.status !== 'conectado' || message.sender.sendsPaused) return message;
  const claim = await prisma.heatingMessage.updateMany({ where: { id: message.id, status: 'queued' }, data: { status: 'sending', attemptCount: { increment: 1 } } });
  if (!claim.count) return prisma.heatingMessage.findUnique({ where: { id: message.id } });
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const today = await prisma.heatingMessage.count({ where: { senderId: message.senderId, OR: [{ sentAt: { gte: midnight }, status: { in: ['sent', 'delivered', 'read'] } }, { status: 'sending', updatedAt: { gte: midnight } }] } });
  if (today > message.sender.dailyLimit) {
    const tomorrow = new Date(midnight); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    await prisma.heatingMessage.update({ where: { id: message.id }, data: { status: 'queued', nextAttemptAt: tomorrow, lastError: 'Limite diário do remetente atingido.' } });
    return prisma.heatingMessage.findUnique({ where: { id: message.id } });
  }
  try {
    const result = await deliverMuseMessage(message, message.sender, message.recipient, message.media);
    const providerId = result?.key?.id || result?.message?.key?.id || result?.id || null;
    await prisma.heatingMessage.update({ where: { id: message.id }, data: { status: 'sent', providerMessageId: providerId ? String(providerId) : null, sentAt: new Date(), lastError: null, nextAttemptAt: null } });
    await prisma.recipientNumber.update({ where: { id: message.recipientId }, data: { totalMessagesSent: { increment: 1 }, lastMessageAt: new Date() } });
    await prisma.senderInstance.update({ where: { id: message.senderId }, data: { lastActivityAt: new Date(), lastError: null } });
    await prisma.heatingAuditLog.create({ data: { action: 'message_sent', entityType: 'message', entityId: message.id, metadata: { senderId: message.senderId, recipientId: message.recipientId } } });
  } catch (cause) {
    const current = await prisma.heatingMessage.findUnique({ where: { id: message.id }, select: { attemptCount: true } });
    const count = current?.attemptCount || 1;
    await prisma.heatingMessage.update({ where: { id: message.id }, data: { status: count >= 8 ? 'failed' : 'queued', nextAttemptAt: count >= 8 ? null : new Date(Date.now() + Math.min(3600, 15 * 2 ** (count - 1)) * 1000), lastError: cause instanceof Error ? cause.message.slice(0, 300) : 'Evolution indisponível.' } });
  }
  return prisma.heatingMessage.findUnique({ where: { id: message.id } });
}
function messageJson(m: any) { return { id: m.id, status: m.status === 'sending' ? 'queued' : m.status, type: m.mediaType || 'text', media_id: m.mediaId, caption: m.caption, voice_note: m.voiceNote, failure_reason: m.lastError, created_at: m.createdAt, sent_at: m.sentAt }; }

async function handle(req: NextRequest, ctx: Ctx) {
  const segments = (await ctx.params).path;
  const path = segments.join('/');
  if (req.method === 'GET' && path === 'health') return NextResponse.json({ ok: true });
  const verified = await auth(req); if (verified.response) return verified.response;
  const keyId = verified.keyId!;
  try {
    if (req.method === 'GET' && path === 'plans') {
      const rows = await prisma.heatingPlan.findMany({ where: { active: true }, orderBy: { days: 'asc' } });
      return NextResponse.json({ data: rows.map(p => ({ id: p.id, name: p.name, days: p.days, price_cents: Number(p.priceCents) })) });
    }
    if (req.method === 'GET' && path === 'subscriptions') {
      const rows = await prisma.heatingSubscription.findMany({ orderBy: { createdAt: 'desc' }, take: 500, include: { plan: true, user: { select: { email: true } }, recipient: true } });
      const now = new Date();
      return NextResponse.json({ data: rows.map(s => ({ id: s.id, customer: s.user.email, plan: s.plan.name, status: s.status === 'active' && s.expiresAt && s.expiresAt <= now ? 'expired' : s.status, started_at: s.startedAt, expires_at: s.expiresAt, recipient: s.recipient?.phoneE164 || null })) });
    }
    if (req.method === 'GET' && path === 'recipients') {
      const status = new URL(req.url).searchParams.get('status') || 'active';
      const rows = await prisma.recipientNumber.findMany({ where: status === 'active' ? { status: 'active', subscription: activeWhere } : { status }, include: { subscription: { include: { plan: true } } }, orderBy: { createdAt: 'desc' }, take: 1000 });
      return NextResponse.json({ data: rows.map(r => ({ id: r.id, country: r.countryName, country_code: r.countryCode, number: r.phoneE164, plan: r.subscription.plan.name, started_at: r.subscription.startedAt, expires_at: r.subscription.expiresAt, days_remaining: remaining(r.subscription.expiresAt), last_message_at: r.lastMessageAt, total_sent: r.totalMessagesSent })) });
    }
    if (path.startsWith('recipients/') && req.method === 'GET') {
      const id = path.slice('recipients/'.length); const r = await prisma.recipientNumber.findUnique({ where: { id }, include: { subscription: { include: { plan: true } } } });
      if (!r) return err('not_found', 'Cadastro não encontrado.', 404);
      return NextResponse.json({ data: { id: r.id, country: r.countryName, country_code: r.countryCode, number: r.phoneE164, status: r.status, plan: r.subscription.plan.name, started_at: r.subscription.startedAt, expires_at: r.subscription.expiresAt, days_remaining: remaining(r.subscription.expiresAt), last_message_at: r.lastMessageAt, total_sent: r.totalMessagesSent } });
    }
    if (req.method === 'GET' && path === 'senders') {
      const connected = new URL(req.url).searchParams.get('status') === 'connected';
      const rows = await prisma.senderInstance.findMany({ where: connected ? { status: 'conectado', sendsPaused: false } : undefined, orderBy: { createdAt: 'desc' }, take: 100 });
      const midnight = new Date(); midnight.setUTCHours(0, 0, 0, 0);
      return NextResponse.json({ data: await Promise.all(rows.map(async s => ({ id: s.id, name: s.label, instance: s.providerName, number: s.connectedPhone, label: s.label, country: s.countryCode, country_code: s.countryCode, language: s.language, brand: s.brand, status: s.status === 'conectado' ? 'connected' : s.status === 'conectando' ? 'connecting' : 'disconnected', active: !s.sendsPaused, sent_today: await prisma.heatingMessage.count({ where: { senderId: s.id, sentAt: { gte: midnight }, status: { in: ['sent', 'delivered', 'read'] } } }), daily_limit: s.dailyLimit }))) });
    }
    if (req.method === 'POST' && path === 'messages') {
      const b = await jsonBody(req); if (!b || typeof b !== 'object') return err('invalid_json', 'JSON inválido.');
      const recipientId = String(b.recipient_id || ''), senderId = String(b.sender_id || ''), text = typeof b.text === 'string' ? b.text.trim() : '', idem = String(b.idempotency_key || ''), mediaId = typeof b.media_id === 'string' ? b.media_id : '';
      const captionInput = typeof b.caption === 'string' ? b.caption.trim() : '';
      if (!recipientId || !senderId || (!text && !mediaId) || text.length > 4000 || captionInput.length > 4000 || idem.length < 8 || idem.length > 200) return err('invalid_request', 'Informe recipient_id, sender_id, text ou media_id e idempotency_key.');
      if (b.typing !== undefined && typeof b.typing !== 'boolean') return err('invalid_request', 'typing deve ser verdadeiro ou falso.');
      if (b.typing_seconds !== undefined && (typeof b.typing_seconds !== 'number' || !Number.isFinite(b.typing_seconds) || b.typing_seconds < 0 || b.typing_seconds > 10)) return err('invalid_request', 'typing_seconds deve ser um número entre 0 e 10.');
      if (b.voice_note !== undefined && typeof b.voice_note !== 'boolean') return err('invalid_request', 'voice_note deve ser verdadeiro ou falso.');
      const existing = await prisma.heatingMessage.findUnique({ where: { idempotencyKey: idem } });
      if (existing) return NextResponse.json({ message_id: existing.id, status: existing.status }, { status: 200 });
      const [recipient, sender, media] = await Promise.all([prisma.recipientNumber.findUnique({ where: { id: recipientId }, include: { subscription: true } }), prisma.senderInstance.findUnique({ where: { id: senderId } }), mediaId ? prisma.museMedia.findFirst({ where: { id: mediaId, apiKeyId: keyId, status: 'ready', deletedAt: null } }) : Promise.resolve(null)]);
      if (!recipient || recipient.status !== 'active' || recipient.subscription.status !== 'active' || !recipient.subscription.expiresAt || recipient.subscription.expiresAt <= new Date() || !recipient.consentAcceptedAt) return err('recipient_inactive', 'Cadastro, consentimento ou plano inativo.', 403);
      if (!sender) return err('sender_not_found', 'Remetente não encontrado.', 404);
      if (sender.status !== 'conectado' || sender.sendsPaused) return err('sender_disconnected', 'O remetente selecionado está desconectado ou inativo. Atualize o status no painel; nenhuma alternativa foi usada.', 409);
      if (mediaId && (!media || !media.storageKey || Number(media.byteSize) > MEDIA_MAX_BYTES)) return err('media_not_found', 'Mídia não encontrada, não pertence a esta chave ou não está pronta.', 404);
      if (media?.mediaType === 'audio' && (text || captionInput)) return err('audio_text_not_supported', 'Áudio não aceita texto ou legenda nesta chamada. Envie o áudio e o texto em duas chamadas, com idempotency_key diferente para cada mensagem.');
      if (media && media.mediaType !== 'audio' && b.voice_note !== undefined) return err('invalid_request', 'voice_note só se aplica a mídias de áudio.');
      const voiceNote = media?.mediaType === 'audio' ? (b.voice_note !== false) : false;
      if (voiceNote && media && !media.mimeType.startsWith('audio/ogg')) return err('voice_note_format_unsupported', 'Mensagem de voz aceita OGG/Opus. Para MP3, M4A ou WAV, use voice_note=false ou envie OGG/Opus.');
      const caption = media && media.mediaType !== 'audio' ? (captionInput || text || null) : null;
      const typingExplicit = typeof b.typing === 'boolean';
      const secondsExplicit = typeof b.typing_seconds === 'number';
      const typingEnabled = typingExplicit ? b.typing : secondsExplicit ? b.typing_seconds > 0 : sender.typingEnabled;
      const presenceText = media ? (caption || '') : text;
      const proportionalSeconds = media?.mediaType === 'audio' && voiceNote ? Math.min(sender.typingMaxSeconds, Math.max(2, Math.ceil(media.durationSeconds || 2))) : presenceText ? calculateTypingSeconds(presenceText, sender.typingMaxSeconds) : 2;
      const typingDelayMs = !typingEnabled ? 0 : secondsExplicit ? Math.round(b.typing_seconds * 1000) : proportionalSeconds * 1000;
      const optedOut = await prisma.heatingOptOut.findUnique({ where: { senderId_phoneE164: { senderId, phoneE164: recipient.phoneE164 } } });
      if (optedOut) return err('opted_out', 'Este destinatário solicitou o cancelamento.', 403);
      const day = new Date(); day.setUTCHours(0, 0, 0, 0);
      const count = await prisma.heatingMessage.count({ where: { senderId, sentAt: { gte: day }, status: { in: ['sent', 'delivered', 'read'] } } });
      if (count >= sender.dailyLimit) return err('daily_limit', 'O limite diário deste remetente foi atingido.', 429);
      let message; try { message = await prisma.heatingMessage.create({ data: { recipientId, senderId, text, idempotencyKey: idem, typingDelayMs, mediaId: media?.id || null, mediaType: media?.mediaType || null, caption, voiceNote } }); }
      catch (e) { if (typeof e === 'object' && e && 'code' in e && e.code === 'P2002') { const duplicate = await prisma.heatingMessage.findUnique({ where: { idempotencyKey: idem } }); if (duplicate) return NextResponse.json({ message_id: duplicate.id, status: duplicate.status }); } throw e; }
      await prisma.heatingAuditLog.create({ data: { action: 'message_queued', entityType: 'message', entityId: message.id, metadata: { apiKeyId: keyId, senderId, recipientId } } });
      const delivered = await sendQueued(message.id);
      return NextResponse.json({ message_id: message.id, status: delivered?.status || 'queued' }, { status: 202 });
    }
    if (path.startsWith('messages/') && req.method === 'GET') {
      const m = await prisma.heatingMessage.findUnique({ where: { id: path.slice(9) } }); if (!m) return err('not_found', 'Mensagem não encontrada.', 404); return NextResponse.json({ data: messageJson(m) });
    }
    if (req.method === 'GET' && path === 'inbox') {
      const q = new URL(req.url).searchParams, limit = Math.min(100, Math.max(1, Number(q.get('limit') || 50))), since = q.get('since_id');
      const where: any = { ackedAt: null }; if (since) { const cursor = await prisma.inboxEvent.findUnique({ where: { id: since }, select: { receivedAt: true } }); if (cursor) where.receivedAt = { gte: cursor.receivedAt }; }
      const rows = await prisma.inboxEvent.findMany({ where, orderBy: { receivedAt: 'asc' }, take: limit });
      return NextResponse.json({ data: rows.map(r => ({ id: r.id, sender_id: r.senderId, recipient_id: r.recipientId, number: r.fromE164, text: r.text, received_at: r.receivedAt })), next_cursor: rows.at(-1)?.receivedAt.toISOString() || null });
    }
    if (path.startsWith('inbox/') && path.endsWith('/ack') && req.method === 'POST') {
      const id = path.slice(6, -4); const changed = await prisma.inboxEvent.updateMany({ where: { id, ackedAt: null }, data: { ackedAt: new Date() } }); return changed.count ? NextResponse.json({ ok: true }) : err('not_found', 'Evento não encontrado ou já confirmado.', 404);
    }
    if (path.startsWith('recipients/') && path.endsWith('/opt-out') && req.method === 'POST') {
      const id = path.slice(10, -8); const recipient = await prisma.recipientNumber.findUnique({ where: { id }, select: { id: true, phoneE164: true } }); if (!recipient) return err('not_found', 'Cadastro não encontrado.', 404);
      const senders = await prisma.senderInstance.findMany({ where: { status: 'conectado' }, select: { id: true } });
      await prisma.$transaction([prisma.recipientNumber.update({ where: { id }, data: { status: 'opted_out' } }), ...senders.map(s => prisma.heatingOptOut.upsert({ where: { senderId_phoneE164: { senderId: s.id, phoneE164: recipient.phoneE164 } }, create: { senderId: s.id, phoneE164: recipient.phoneE164, reason: 'api_request' }, update: { reason: 'api_request' } }))]);
      await prisma.heatingAuditLog.create({ data: { action: 'recipient_opt_out', entityType: 'recipient', entityId: id, metadata: { apiKeyId: keyId } } }); return NextResponse.json({ ok: true });
    }
    return err('not_found', 'Endpoint não encontrado.', 404);
  } catch {
    return err('internal_error', 'Não foi possível processar a solicitação.', 503);
  }
}
export const GET = handle; export const POST = handle;
