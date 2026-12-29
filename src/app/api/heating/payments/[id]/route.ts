import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  const { id } = await params;
  const payment = await prisma.pixPayment.findFirst({ where: { id, userId: user.id, purpose: 'heating_plan' }, select: { id: true, status: true, amountCents: true, pixCode: true, createdAt: true, paidAt: true } });
  if (!payment) return NextResponse.json({ error: 'Pagamento não encontrado.' }, { status: 404 });
  return NextResponse.json({ data: { id: payment.id, status: payment.status, amount_cents: Number(payment.amountCents), pix_code: payment.pixCode, created_at: payment.createdAt, paid_at: payment.paidAt } });
}
