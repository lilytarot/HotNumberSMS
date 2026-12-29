import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
export const runtime = 'nodejs';
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  const now = new Date(); const expired = await prisma.heatingSubscription.findMany({ where: { status: 'active', expiresAt: { lte: now } }, select: { id: true }, take: 500 }); let count = 0;
  for (const row of expired) await prisma.$transaction(async tx => { const changed = await tx.heatingSubscription.updateMany({ where: { id: row.id, status: 'active', expiresAt: { lte: now } }, data: { status: 'expired' } }); if (changed.count) { count++; await tx.recipientNumber.updateMany({ where: { subscriptionId: row.id }, data: { status: 'expired' } }); await tx.heatingAuditLog.create({ data: { action: 'subscription_expired', entityType: 'subscription', entityId: row.id, metadata: {} } }); } });
  return NextResponse.json({ ok: true, expired: count });
}
