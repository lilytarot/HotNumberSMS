import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

async function adminSession() {
  const user = await getSessionUser();
  if (!user) return { user: null, admin: false };
  const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { isAdmin: true } });
  return { user, admin: profile?.isAdmin === true };
}

export async function GET() {
  const { user, admin } = await adminSession();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar' }, { status: 401 });
  if (!admin) return NextResponse.json({ error: 'Acesso restrito' }, { status: 403 });
  const profiles = await prisma.profile.findMany({ select: { id: true, email: true, balanceCents: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 });
  return NextResponse.json({ data: profiles.map(p => ({ id: p.id, email: p.email, balance_cents: Number(p.balanceCents), created_at: p.createdAt })) });
}

export async function POST(req: NextRequest) {
  const { user, admin } = await adminSession();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar' }, { status: 401 });
  if (!admin) return NextResponse.json({ error: 'Acesso restrito' }, { status: 403 });
  try {
    const body = await req.json();
    const amount = Number(body.amount_brl);
    if (typeof body.user_id !== 'string' || !Number.isFinite(amount) || amount <= 0 || amount > 100000) return NextResponse.json({ error: 'Informe cliente e crédito válido (até R$ 100.000)' }, { status: 400 });
    const amountCents = BigInt(Math.round(amount * 100));
    await prisma.$transaction(async tx => {
      if (amountCents < BigInt(0)) {
        const result = await tx.profile.updateMany({ where: { id: body.user_id, balanceCents: { gte: -amountCents } }, data: { balanceCents: { increment: amountCents } } });
        if (result.count !== 1) throw new Error('Cliente não encontrado ou saldo ficaria negativo');
      } else {
        await tx.profile.update({ where: { id: body.user_id }, data: { balanceCents: { increment: amountCents } } });
      }
      await tx.walletTransaction.create({ data: { userId: body.user_id, amountCents, kind: 'adjustment', description: 'Crédito manual pelo painel administrativo' } });
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Não foi possível creditar o saldo.' }, { status: 500 });
  }
}
