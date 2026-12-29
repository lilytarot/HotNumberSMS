import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { isSyncPayConfigured, createSyncPayPix, SyncPayError } from '@/lib/syncpay';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

function validCpf(value: string) {
  const cpf = value.replace(/\D/g, '');
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let length = 9; length <= 10; length++) {
    let sum = 0;
    for (let index = 0; index < length; index++) sum += Number(cpf[index]) * (length + 1 - index);
    const digit = (sum * 10) % 11 % 10;
    if (digit !== Number(cpf[length])) return false;
  }
  return true;
}

function publicPixPayment(payment: { id: string; amountCents: bigint; pixCode: string | null; status: string; statusCheckCount: number; createdAt: Date; purpose: string }) {
  return { id: payment.id, amount_cents: Number(payment.amountCents), pix_code: payment.pixCode, status: payment.status, status_checks: payment.statusCheckCount, purpose: payment.purpose, created_at: payment.createdAt };
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  const payments = await prisma.pixPayment.findMany({ where: { userId: user.id, purpose: 'topup' }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, amountCents: true, pixCode: true, status: true, statusCheckCount: true, purpose: true, createdAt: true } });
  return NextResponse.json({ data: payments.map(publicPixPayment) });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  if (!isSyncPayConfigured()) return NextResponse.json({ error: 'Configure SYNCPAY_CLIENT_ID e SYNCPAY_CLIENT_SECRET para habilitar o Pix.' }, { status: 503 });
  try {
    const body = await req.json();
    const amount = Number(body.amount_brl);
    const amountCents = Math.round(amount * 100);
    const name = String(body.name || '').trim();
    const cpf = String(body.cpf || '').replace(/\D/g, '');
    const phone = String(body.phone || '').replace(/\D/g, '');
    if (!Number.isFinite(amount) || amountCents < 100 || amountCents > 1_000_000) return NextResponse.json({ error: 'Escolha um valor entre R$ 1,00 e R$ 10.000,00.' }, { status: 400 });
    if (name.length < 2 || name.length > 120) return NextResponse.json({ error: 'Informe o nome completo do pagador.' }, { status: 400 });
    if (!validCpf(cpf)) return NextResponse.json({ error: 'Confira o CPF informado.' }, { status: 400 });
    if (!/^\d{10,11}$/.test(phone)) return NextResponse.json({ error: 'Informe um telefone com DDD.' }, { status: 400 });
    const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { email: true, isAdmin: true } });
    if (!profile) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
    if (profile.isAdmin) return NextResponse.json({ error: 'A conta administrativa não pode adicionar saldo à carteira.' }, { status: 403 });

    const payment = await prisma.pixPayment.create({ data: { userId: user.id, amountCents: BigInt(amountCents), status: 'creating' }, select: { id: true } });
    try {
      const created = await createSyncPayPix({ amountCents, name, cpf, email: profile.email, phone, description: `HotNumber carteira ${payment.id}` });
      const saved = await prisma.pixPayment.update({ where: { id: payment.id }, data: { syncpayIdentifier: created.identifier, pixCode: created.pixCode, status: 'pending' }, select: { id: true, amountCents: true, pixCode: true, status: true, statusCheckCount: true, purpose: true, createdAt: true } });
      return NextResponse.json({ data: publicPixPayment(saved) }, { status: 201 });
    } catch (error) {
      const uncertain = error instanceof SyncPayError && error.code === 'connection';
      await prisma.pixPayment.update({ where: { id: payment.id }, data: { status: uncertain ? 'unknown' : 'failed' } });
      if (error instanceof SyncPayError) return NextResponse.json({ error: error.message, uncertain, payment_id: payment.id }, { status: uncertain ? 202 : 502 });
      return NextResponse.json({ error: 'Não foi possível confirmar a criação do Pix. Confira sua carteira antes de tentar novamente.', uncertain: true, payment_id: payment.id }, { status: 202 });
    }
  } catch {
    return NextResponse.json({ error: 'Não foi possível iniciar a cobrança Pix.' }, { status: 503 });
  }
}
