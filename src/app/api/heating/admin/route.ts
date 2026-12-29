import { NextRequest, NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { prisma } from '@/lib/prisma';
import { addCalendarDays, remainingDays } from '@/lib/heating-domain';

export const runtime = 'nodejs';

export async function GET() {
  const { user, response } = await adminDenied();
  if (response) return response;
  try {
    const subscriptions = await prisma.heatingSubscription.findMany({ orderBy: { createdAt: 'desc' }, take: 500, include: { user: { select: { email: true } }, plan: true, recipient: { select: { countryName: true, phoneE164: true, status: true } } } });
    const data = subscriptions.map((item) => {
      const expired = item.status === 'active' && item.expiresAt !== null && item.expiresAt <= new Date();
      return {
        id: item.id, email: item.user.email, plan: item.plan.name, days: item.plan.days,
        status: expired ? 'expired' : item.status, started_at: item.startedAt, expires_at: item.expiresAt,
        remaining_days: remainingDays(item.expiresAt), number: item.recipient?.phoneE164 || null,
        country: item.recipient?.countryName || null,
      };
    });
    const keys = await prisma.museApiKey.findMany({ where: { revokedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, label: true, keyPrefix: true, createdAt: true, lastUsedAt: true } });
    return NextResponse.json({ subscriptions: data, muse_keys: keys.map((key) => ({ id: key.id, label: key.label, prefix: key.keyPrefix, created_at: key.createdAt, last_used_at: key.lastUsedAt })) });
  } catch {
    return NextResponse.json({ error: 'Não foi possível carregar a administração do Aquecimento.' }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const { user, response } = await adminDenied();
  if (response) return response;
  try {
    const body = await req.json();
    const subscriptionId = String(body.subscription_id || '');
    const action = String(body.action || '');
    if (!subscriptionId || !['extend', 'cancel'].includes(action)) return NextResponse.json({ error: 'Ação ou assinatura inválida.' }, { status: 400 });
    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.heatingSubscription.findUnique({ where: { id: subscriptionId }, include: { recipient: true } });
      if (!item) throw new Error('NOT_FOUND');
      if (action === 'cancel') {
        await tx.heatingSubscription.update({ where: { id: item.id }, data: { status: 'cancelled' } });
        await tx.recipientNumber.updateMany({ where: { subscriptionId: item.id }, data: { status: 'expired' } });
        await tx.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'subscription_cancelled_admin', entityType: 'subscription', entityId: item.id, metadata: {} } });
        return { status: 'cancelled', expiresAt: item.expiresAt };
      }
      const days = Number(body.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('INVALID_DAYS');
      const now = new Date();
      const base = item.status === 'active' && item.expiresAt && item.expiresAt > now ? item.expiresAt : now;
      const expiresAt = addCalendarDays(base, days);
      const startedAt = item.startedAt || now;
      await tx.heatingSubscription.update({ where: { id: item.id }, data: { status: 'active', startedAt, expiresAt, durationDays: { increment: days } } });
      if (item.recipient) await tx.recipientNumber.update({ where: { id: item.recipient.id }, data: { status: 'active' } });
      await tx.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'subscription_extended_admin', entityType: 'subscription', entityId: item.id, metadata: { days } } });
      return { status: 'active', expiresAt };
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') return NextResponse.json({ error: 'Assinatura não encontrada.' }, { status: 404 });
    if (error instanceof Error && error.message === 'INVALID_DAYS') return NextResponse.json({ error: 'Informe uma extensão de 1 a 365 dias.' }, { status: 400 });
    return NextResponse.json({ error: 'Não foi possível atualizar a assinatura.' }, { status: 503 });
  }
}
