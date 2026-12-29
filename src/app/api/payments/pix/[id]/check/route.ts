import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { applyPixPaymentStatus } from '@/lib/pix-payments';
import { getSyncPayTransaction, SyncPayError } from '@/lib/syncpay';

export const runtime = 'nodejs';

export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  const { id } = await context.params;
  const payment = await prisma.pixPayment.findFirst({ where: { id, userId: user.id }, select: { id: true, amountCents: true, syncpayIdentifier: true, status: true, statusCheckCount: true, purpose: true } });
  if (!payment) return NextResponse.json({ error: 'Cobrança Pix não encontrada.' }, { status: 404 });
  if (payment.status === 'completed') return NextResponse.json({ status: 'completed', credited: payment.purpose === 'topup', purpose: payment.purpose });
  if (payment.status !== 'pending' || !payment.syncpayIdentifier) return NextResponse.json({ error: 'Esta cobrança não pode ser consultada. Gere um novo Pix se necessário.', status: payment.status }, { status: 409 });
  if (payment.statusCheckCount >= 5) return NextResponse.json({ error: 'Limite de consultas atingido. Aguarde a confirmação automática pelo webhook.', status: payment.status, status_checks: payment.statusCheckCount }, { status: 429 });

  const reserved = await prisma.pixPayment.updateMany({ where: { id: payment.id, userId: user.id, status: 'pending', statusCheckCount: { lt: 5 } }, data: { statusCheckCount: { increment: 1 } } });
  if (reserved.count !== 1) return NextResponse.json({ error: 'Aguarde a consulta em andamento e tente novamente.' }, { status: 409 });
  try {
    const response = await getSyncPayTransaction(payment.syncpayIdentifier);
    const transaction = response.data?.transaction;
    if (!transaction || transaction.reference_id !== payment.syncpayIdentifier || transaction.payment_method !== 'pix') {
      return NextResponse.json({ error: 'A SyncPay ainda não confirmou esta cobrança.', status: 'pending', status_checks: payment.statusCheckCount + 1 }, { status: 202 });
    }
    const amount = Number(transaction.amount);
    const amountCents = Number.isFinite(amount) ? Math.round(amount * 100) : undefined;
    if (transaction.status === 'completed') {
      const result = await applyPixPaymentStatus(payment.id, transaction.status, amountCents);
      if (result.status === 'amount_mismatch') return NextResponse.json({ error: 'O valor confirmado não corresponde ao valor da cobrança. Fale com o suporte.' }, { status: 409 });
      return NextResponse.json({ status: result.status, credited: result.applied && payment.purpose === 'topup', purpose: payment.purpose });
    }
    const result = await applyPixPaymentStatus(payment.id, transaction.status || 'pending');
    return NextResponse.json({ status: result.status, credited: false, purpose: payment.purpose, status_checks: payment.statusCheckCount + 1 });
  } catch (error) {
    const message = error instanceof SyncPayError ? error.message : 'Não foi possível consultar a cobrança agora.';
    return NextResponse.json({ error: message, status_checks: payment.statusCheckCount + 1 }, { status: 502 });
  }
}
