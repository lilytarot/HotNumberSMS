import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

function validSignature(header: string | null, rawBody: string, secret: string) {
  const parts = Object.fromEntries((header || '').split(',').map((part) => part.trim().split('=').map((value) => value.trim())));
  const timestamp = Number(parts.t);
  const provided = typeof parts.v1 === 'string' ? parts.v1 : '';
  if (!Number.isInteger(timestamp) || !provided || Math.abs(Math.floor(Date.now() / 1000) - timestamp) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  const providedBuffer = Buffer.from(provided, 'hex');
  return expectedBuffer.length === providedBuffer.length && expectedBuffer.length > 0 && timingSafeEqual(expectedBuffer, providedBuffer);
}

function isDuplicate(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export async function POST(req: NextRequest) {
  const secret = process.env.SYNCPAY_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: 'Webhook SyncPay não configurado.' }, { status: 503 });
  const rawBody = await req.text();
  if (rawBody.length > 128_000) return NextResponse.json({ error: 'Payload muito grande.' }, { status: 413 });
  if (!validSignature(req.headers.get('x-syncpay-signature'), rawBody, secret)) return NextResponse.json({ error: 'Assinatura inválida.' }, { status: 401 });

  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 }); }
  const eventId = typeof payload?.event_id === 'string' ? payload.event_id : '';
  const eventName = typeof payload?.event === 'string' ? payload.event : req.headers.get('x-syncpay-event') || '';
  const transaction = payload?.transaction;
  const referenceId = typeof transaction?.reference_id === 'string' ? transaction.reference_id : null;
  if (!eventId || eventId.length > 200 || !eventName || !transaction || typeof transaction.status !== 'string') {
    return NextResponse.json({ error: 'Evento incompleto.' }, { status: 400 });
  }
  if (req.headers.get('x-syncpay-event') && req.headers.get('x-syncpay-event') !== eventName) return NextResponse.json({ error: 'Evento inconsistente.' }, { status: 400 });

  try {
    await prisma.$transaction(async (tx) => {
      await tx.syncPayWebhookEvent.create({ data: { eventId, eventName, paymentReferenceId: referenceId } });
      if (eventName !== 'transaction.updated' || !referenceId || transaction.payment_method !== 'pix' || transaction.currency !== 'BRL') return;
      const payment = await tx.pixPayment.findUnique({ where: { syncpayIdentifier: referenceId }, select: { id: true, userId: true, amountCents: true, status: true } });
      if (!payment || payment.status !== 'pending') return;
      const status = transaction.status.toLowerCase();
      if (status === 'completed') {
        const paidCents = Math.round(Number(transaction.amount) * 100);
        if (!Number.isSafeInteger(paidCents) || BigInt(paidCents) !== payment.amountCents) return;
        const updated = await tx.pixPayment.updateMany({ where: { id: payment.id, status: 'pending', amountCents: BigInt(paidCents) }, data: { status: 'completed', paidAt: new Date() } });
        if (updated.count !== 1) return;
        await tx.profile.update({ where: { id: payment.userId }, data: { balanceCents: { increment: payment.amountCents } } });
        await tx.walletTransaction.create({ data: { userId: payment.userId, amountCents: payment.amountCents, kind: 'topup', description: 'Saldo adicionado via Pix SyncPay', pixPaymentId: payment.id } });
      } else if (['failed', 'refused', 'med', 'refunded'].includes(status)) {
        await tx.pixPayment.updateMany({ where: { id: payment.id, status: 'pending' }, data: { status } });
      }
    });
  } catch (error) {
    if (isDuplicate(error)) return NextResponse.json({ ok: true, duplicate: true });
    console.error('SyncPay webhook processing failed:', error instanceof Error ? error.message : 'Unknown error');
    return NextResponse.json({ error: 'Não foi possível processar o evento.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
