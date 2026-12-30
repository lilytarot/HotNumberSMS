import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createSyncPayPix, isSyncPayConfigured, SyncPayError } from '@/lib/syncpay';
import { validCpf } from '@/lib/heating-domain';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  if (!isSyncPayConfigured()) return NextResponse.json({ error: 'O Pix ainda não está configurado.' }, { status: 503 });
  try {
    const body = await req.json();
    const planId = String(body.plan_id || '');
    const name = String(body.name || '').trim();
    const cpf = String(body.cpf || '').replace(/\D/g, '');
    const phone = String(body.phone || '').replace(/\D/g, '');
    if (name.length < 2 || name.length > 120) return NextResponse.json({ error: 'Informe o nome completo do pagador.' }, { status: 400 });
    if (!validCpf(cpf)) return NextResponse.json({ error: 'Confira o CPF informado.' }, { status: 400 });
    if (!/^\d{10,11}$/.test(phone)) return NextResponse.json({ error: 'Informe um telefone com DDD.' }, { status: 400 });
    const [plan, profile] = await Promise.all([
      prisma.heatingPlan.findFirst({ where: { id: planId, active: true } }),
      prisma.profile.findUnique({ where: { id: user.id }, select: { email: true, isAdmin: true } }),
    ]);
    if (!plan) return NextResponse.json({ error: 'Plano não encontrado.' }, { status: 404 });
    if (!profile) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
    if (profile.isAdmin) return NextResponse.json({ error: 'A conta administrativa não pode contratar planos.' }, { status: 403 });
    const now = new Date();
    const intent = await prisma.$transaction(async (tx) => {
      const active = await tx.heatingSubscription.findFirst({ where: { userId: user.id, status: 'active', expiresAt: { gt: now } }, orderBy: { expiresAt: 'desc' }, select: { id: true, expiresAt: true } });
      const paid = active ? null : await tx.heatingSubscription.findFirst({ where: { userId: user.id, status: 'paid' }, orderBy: { createdAt: 'desc' }, select: { id: true } });
      const awaiting = active || paid ? null : await tx.heatingSubscription.findFirst({ where: { userId: user.id, status: 'awaiting_payment' }, orderBy: { createdAt: 'desc' }, select: { id: true, payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true } } } });
      if (awaiting && awaiting.payments[0] && ['creating', 'pending', 'unknown'].includes(awaiting.payments[0].status)) throw new Error('PAYMENT_PENDING');
      const subscriptionId = active?.id || paid?.id || (awaiting?.id ?? (await tx.heatingSubscription.create({ data: { userId: user.id, planId: plan.id, status: 'awaiting_payment', durationDays: 0 }, select: { id: true } })).id);
      const renewalDiscount = Boolean(active?.expiresAt && active.expiresAt.getTime() - now.getTime() <= 3 * 24 * 60 * 60 * 1000);
      const baseAmountCents = Number(plan.priceCents);
      const amountCents = renewalDiscount ? Math.round(baseAmountCents * 0.8) : baseAmountCents;
      const existingPayment = await tx.pixPayment.findFirst({ where: { subscriptionId, purpose: 'heating_plan', status: { in: ['creating', 'pending', 'unknown'] } }, select: { id: true } });
      if (existingPayment) throw new Error('PAYMENT_PENDING');
      const payment = await tx.pixPayment.create({ data: { userId: user.id, amountCents: BigInt(amountCents), purpose: 'heating_plan', subscriptionId, heatingPlanId: plan.id, status: 'creating' }, select: { id: true } });
      return { subscriptionId, paymentId: payment.id, amountCents, baseAmountCents, discountPercent: renewalDiscount ? 20 : 0 };
    }, { isolationLevel: 'Serializable' });
    try {
      const created = await createSyncPayPix({ amountCents: intent.amountCents, name, cpf, email: profile.email, phone, description: `HotNumber Aquecimento ${plan.days} dias ${intent.paymentId}` });
      const payment = await prisma.pixPayment.update({ where: { id: intent.paymentId }, data: { syncpayIdentifier: created.identifier, pixCode: created.pixCode, status: 'pending' }, select: { id: true, amountCents: true, pixCode: true, status: true, createdAt: true } });
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'subscription_payment_created', entityType: 'subscription', entityId: intent.subscriptionId, metadata: { paymentId: payment.id, planId: plan.id, baseAmountCents: intent.baseAmountCents, discountPercent: intent.discountPercent, amountCents: intent.amountCents } } });
      return NextResponse.json({ data: { id: payment.id, subscription_id: intent.subscriptionId, amount_cents: Number(payment.amountCents), base_amount_cents: intent.baseAmountCents, discount_percent: intent.discountPercent, pix_code: payment.pixCode, status: payment.status, created_at: payment.createdAt } }, { status: 201 });
    } catch (error) {
      const uncertain = error instanceof SyncPayError && error.code === 'connection';
      await prisma.$transaction(async (tx) => {
        await tx.pixPayment.update({ where: { id: intent.paymentId }, data: { status: uncertain ? 'unknown' : 'failed' } });
        if (!uncertain) await tx.heatingSubscription.updateMany({ where: { id: intent.subscriptionId, status: 'awaiting_payment' }, data: { status: 'cancelled' } });
      });
      if (error instanceof SyncPayError) return NextResponse.json({ error: error.message, uncertain, payment_id: intent.paymentId }, { status: uncertain ? 202 : 502 });
      return NextResponse.json({ error: 'Não foi possível confirmar a criação do Pix. Confira o Aquecimento antes de tentar novamente.', uncertain: true, payment_id: intent.paymentId }, { status: 202 });
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'PAYMENT_PENDING') return NextResponse.json({ error: 'Já existe uma cobrança pendente para este plano. Aguarde a confirmação ou consulte o pagamento atual.' }, { status: 409 });
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') return NextResponse.json({ error: 'A cobrança está sendo criada. Atualize o painel antes de tentar novamente.' }, { status: 409 });
    return NextResponse.json({ error: 'Não foi possível iniciar a cobrança do plano.' }, { status: 503 });
  }
}
