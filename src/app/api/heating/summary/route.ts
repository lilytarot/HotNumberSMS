import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { HEATING_PLAN_CATALOG, remainingDays } from '@/lib/heating-domain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  try {
    let subscription = await prisma.heatingSubscription.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      include: { plan: true, recipient: true, payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, amountCents: true, status: true, pixCode: true, createdAt: true, purpose: true } } },
    });
    const now = new Date();
    if (subscription?.status === 'active' && subscription.expiresAt && subscription.expiresAt <= now) {
      await prisma.$transaction(async (tx) => {
        const changed = await tx.heatingSubscription.updateMany({ where: { id: subscription!.id, status: 'active', expiresAt: { lte: now } }, data: { status: 'expired' } });
        if (changed.count === 1) {
          await tx.recipientNumber.updateMany({ where: { subscriptionId: subscription!.id }, data: { status: 'expired' } });
          await tx.heatingAuditLog.create({ data: { action: 'subscription_expired', entityType: 'subscription', entityId: subscription!.id, metadata: {} } });
        }
      });
      subscription = await prisma.heatingSubscription.findUnique({
        where: { id: subscription.id },
        include: { plan: true, recipient: true, payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, amountCents: true, status: true, pixCode: true, createdAt: true, purpose: true } } },
      });
    }
    return NextResponse.json({
      plans: HEATING_PLAN_CATALOG.map((plan) => ({ id: plan.id, name: plan.name, days: plan.days, price_cents: plan.priceCents })),
      subscription: subscription ? {
        id: subscription.id,
        status: subscription.status,
        duration_days: subscription.durationDays,
        started_at: subscription.startedAt,
        expires_at: subscription.expiresAt,
        remaining_days: remainingDays(subscription.expiresAt, now),
        renewal_discount_eligible: subscription.status === 'active' && Boolean(subscription.expiresAt && subscription.expiresAt > now && subscription.expiresAt.getTime() - now.getTime() <= 3 * 24 * 60 * 60 * 1000),
        plan: { id: subscription.plan.id, name: subscription.plan.name, days: subscription.plan.days, price_cents: Number(subscription.plan.priceCents) },
        recipient: subscription.recipient ? { id: subscription.recipient.id, country_code: subscription.recipient.countryCode, country_name: subscription.recipient.countryName, phone_e164: subscription.recipient.phoneE164, status: subscription.recipient.status, consent_accepted_at: subscription.recipient.consentAcceptedAt, last_message_at: subscription.recipient.lastMessageAt, total_messages_sent: subscription.recipient.totalMessagesSent } : null,
        latest_payment: subscription.payments[0] ? { id: subscription.payments[0].id, amount_cents: Number(subscription.payments[0].amountCents), status: subscription.payments[0].status, pix_code: subscription.payments[0].pixCode, created_at: subscription.payments[0].createdAt } : null,
      } : null,
    }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch {
    return NextResponse.json({ error: 'Não foi possível carregar o Aquecimento.' }, { status: 503 });
  }
}
