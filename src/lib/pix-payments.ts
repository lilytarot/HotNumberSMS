import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

const finalUnpaidStatuses = new Set(['failed', 'refused', 'med', 'refunded', 'cancelled', 'chargeback', 'three_ds_failed']);

export async function applyPixPaymentStatusInTransaction(
  tx: Prisma.TransactionClient,
  paymentId: string,
  status: string,
  paidAmountCents?: number,
) {
  const normalized = status.toLowerCase();
  const payment = await tx.pixPayment.findUnique({
    where: { id: paymentId },
    select: { id: true, userId: true, amountCents: true, status: true, purpose: true, subscriptionId: true, heatingPlanId: true },
  });
  if (!payment) return { applied: false, status: 'not_found', purpose: null };
  if (normalized === 'completed') {
    if (paidAmountCents === undefined || BigInt(paidAmountCents) !== payment.amountCents) return { applied: false, status: 'amount_mismatch', purpose: payment.purpose };
    if (payment.purpose === 'heating_plan') {
      if (!payment.subscriptionId || !payment.heatingPlanId) return { applied: false, status: 'invalid_plan_payment', purpose: payment.purpose };
      const subscription = await tx.heatingSubscription.findUnique({ where: { id: payment.subscriptionId }, select: { id: true, userId: true, status: true, durationDays: true, startedAt: true, expiresAt: true } });
      const plan = await tx.heatingPlan.findUnique({ where: { id: payment.heatingPlanId }, select: { id: true, days: true } });
      if (!subscription || !plan || subscription.userId !== payment.userId) return { applied: false, status: 'invalid_plan_payment', purpose: payment.purpose };
    }
    const updated = await tx.pixPayment.updateMany({ where: { id: payment.id, status: { in: ['pending', 'creating', 'unknown'] }, amountCents: BigInt(paidAmountCents) }, data: { status: 'completed', paidAt: new Date() } });
    if (updated.count !== 1) return { applied: false, status: payment.status, purpose: payment.purpose };
    if (payment.purpose === 'heating_plan' && payment.subscriptionId && payment.heatingPlanId) {
      const plan = await tx.heatingPlan.findUniqueOrThrow({ where: { id: payment.heatingPlanId }, select: { id: true, days: true } });
      const subscription = await tx.heatingSubscription.findUniqueOrThrow({ where: { id: payment.subscriptionId }, select: { id: true, status: true, durationDays: true, startedAt: true, expiresAt: true } });
      const now = new Date();
      if (subscription.status === 'active' && subscription.expiresAt && subscription.expiresAt > now) {
        const expiresAt = new Date(subscription.expiresAt.getTime() + plan.days * 86_400_000);
        await tx.heatingSubscription.update({ where: { id: subscription.id }, data: { status: 'active', planId: plan.id, durationDays: { increment: plan.days }, expiresAt } });
      } else if (subscription.status === 'paid' && !subscription.startedAt) {
        await tx.heatingSubscription.update({ where: { id: subscription.id }, data: { planId: plan.id, durationDays: { increment: plan.days } } });
      } else if (subscription.status === 'awaiting_payment') {
        await tx.heatingSubscription.update({ where: { id: subscription.id }, data: { status: 'paid', planId: plan.id, durationDays: plan.days } });
      } else {
        await tx.heatingSubscription.update({ where: { id: subscription.id }, data: { status: 'paid', planId: plan.id, durationDays: plan.days, startedAt: null, expiresAt: null } });
      }
      await tx.heatingAuditLog.create({ data: { actorUserId: payment.userId, action: 'subscription_payment_confirmed', entityType: 'subscription', entityId: subscription.id, metadata: { paymentId: payment.id, planId: plan.id } } });
      return { applied: true, status: 'completed', purpose: payment.purpose };
    }
    await tx.profile.update({ where: { id: payment.userId }, data: { balanceCents: { increment: payment.amountCents } } });
    await tx.walletTransaction.create({ data: { userId: payment.userId, amountCents: payment.amountCents, kind: 'topup', description: 'Saldo adicionado via Pix SyncPay', pixPaymentId: payment.id } });
    return { applied: true, status: 'completed', purpose: payment.purpose };
  }
  if (finalUnpaidStatuses.has(normalized)) {
    await tx.pixPayment.updateMany({ where: { id: payment.id, status: { in: ['pending', 'creating', 'unknown'] } }, data: { status: normalized } });
    if (payment.purpose === 'heating_plan' && payment.subscriptionId) {
      await tx.heatingSubscription.updateMany({ where: { id: payment.subscriptionId, status: 'awaiting_payment' }, data: { status: 'cancelled' } });
    }
    return { applied: false, status: normalized, purpose: payment.purpose };
  }
  return { applied: false, status: payment.status, purpose: payment.purpose };
}

export async function applyPixPaymentStatus(paymentId: string, status: string, paidAmountCents?: number) {
  return prisma.$transaction((tx) => applyPixPaymentStatusInTransaction(tx, paymentId, status, paidAmountCents));
}
