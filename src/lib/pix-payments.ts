import { prisma } from '@/lib/prisma';

const finalUnpaidStatuses = new Set(['failed', 'refused', 'med', 'refunded', 'cancelled', 'chargeback', 'three_ds_failed']);

export async function applyPixPaymentStatus(paymentId: string, status: string, paidAmountCents?: number) {
  const normalized = status.toLowerCase();
  return prisma.$transaction(async (tx) => {
    const payment = await tx.pixPayment.findUnique({ where: { id: paymentId }, select: { id: true, userId: true, amountCents: true, status: true } });
    if (!payment) return { applied: false, status: 'not_found' };
    if (normalized === 'completed') {
      if (paidAmountCents === undefined || BigInt(paidAmountCents) !== payment.amountCents) return { applied: false, status: 'amount_mismatch' };
      const updated = await tx.pixPayment.updateMany({ where: { id: payment.id, status: 'pending', amountCents: BigInt(paidAmountCents) }, data: { status: 'completed', paidAt: new Date() } });
      if (updated.count !== 1) return { applied: false, status: payment.status };
      await tx.profile.update({ where: { id: payment.userId }, data: { balanceCents: { increment: payment.amountCents } } });
      await tx.walletTransaction.create({ data: { userId: payment.userId, amountCents: payment.amountCents, kind: 'topup', description: 'Saldo adicionado via Pix SyncPay', pixPaymentId: payment.id } });
      return { applied: true, status: 'completed' };
    }
    if (finalUnpaidStatuses.has(normalized)) {
      await tx.pixPayment.updateMany({ where: { id: payment.id, status: 'pending' }, data: { status: normalized } });
      return { applied: false, status: normalized };
    }
    return { applied: false, status: payment.status };
  });
}
