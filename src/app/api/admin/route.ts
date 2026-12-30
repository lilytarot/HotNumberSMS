import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { getStoreOffers } from '@/lib/catalog';
import { isMailerConfigured, sendPasswordResetEmail } from '@/lib/mailer';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function adminSession() {
  const user = await getSessionUser();
  if (!user) return { user: null, admin: false };
  const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { isAdmin: true } });
  return { user, admin: profile?.isAdmin === true };
}

async function issuePasswordReset(userId: string, email: string) {
  if (!isMailerConfigured()) throw new Error('MAILER_NOT_CONFIGURED');
  const rawToken = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  await prisma.passwordResetToken.deleteMany({ where: { userId, usedAt: null } });
  await prisma.passwordResetToken.create({ data: { userId, tokenHash, expiresAt } });
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.hotnumbersms.shop';
  try {
    await sendPasswordResetEmail(email, new URL(`/redefinir-senha?token=${encodeURIComponent(rawToken)}`, baseUrl).toString());
  } catch {
    await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
    throw new Error('MAIL_DELIVERY_FAILED');
  }
}

export async function GET() {
  const { user, admin } = await adminSession();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar' }, { status: 401 });
  if (!admin) return NextResponse.json({ error: 'Acesso restrito' }, { status: 403 });
  try {
    const now = new Date();
    const since14Days = new Date(now.getTime() - 13 * 24 * 60 * 60 * 1000);
    const [profiles, salesAggregate, recentSales, stock, activations, ticketsOpen, ticketsClosed] = await Promise.all([
      prisma.profile.findMany({ select: { id: true, email: true, balanceCents: true, createdAt: true, isActive: true, suspendedUntil: true, isAdmin: true, user: { select: { emailVerifiedAt: true } } }, orderBy: { createdAt: 'desc' }, take: 500 }),
      prisma.activation.aggregate({ where: { status: { not: 'cancelled' } }, _count: { _all: true }, _sum: { chargeCents: true, providerCostCents: true } }),
      prisma.activation.findMany({ where: { status: { not: 'cancelled' }, createdAt: { gte: since14Days } }, select: { chargeCents: true, providerCostCents: true, createdAt: true } }),
      getStoreOffers(0).catch(() => null),
      prisma.activation.findMany({ orderBy: { createdAt: 'desc' }, take: 500, include: { user: { select: { email: true } } } }),
      prisma.supportTicket.count({ where: { status: 'open' } }),
      prisma.supportTicket.count({ where: { status: 'closed' } }),
    ]);
    const salesByDay = Array.from({ length: 14 }, (_, index) => {
      const date = new Date(since14Days); date.setDate(date.getDate() + index);
      const key = date.toISOString().slice(0, 10);
      const entries = recentSales.filter(item => item.createdAt.toISOString().slice(0, 10) === key);
      return { date: key, sales: entries.length, gross_cents: entries.reduce((sum, item) => sum + Number(item.chargeCents), 0), net_cents: entries.reduce((sum, item) => sum + Number(item.chargeCents - item.providerCostCents), 0) };
    });
    const stockByService = { wa: 0, tg: 0 };
    for (const offer of stock || []) if (offer.service === 'wa' || offer.service === 'tg') stockByService[offer.service] += offer.available;
    return NextResponse.json({
      data: profiles.filter(profile => !profile.isAdmin).map(profile => ({ id: profile.id, email: profile.email, balance_cents: Number(profile.balanceCents), created_at: profile.createdAt, is_active: profile.isActive, suspended_until: profile.suspendedUntil, email_verified: Boolean(profile.user.emailVerifiedAt) })),
      activations: activations.map(item => ({ id: item.id, customer_email: item.user.email, phone: item.phone, service: item.service, country: item.country, country_name: stock?.find(offer => offer.country === item.country && offer.service === item.service)?.countryName || `País ${item.country}`, provider_cost_cents: Number(item.providerCostCents), charge_cents: Number(item.chargeCents), status: item.status, cancellation_reason: item.cancellationReason, created_at: item.createdAt })),
      metrics: { sales_count: salesAggregate._count._all, gross_cents: Number(salesAggregate._sum.chargeCents || BigInt(0)), net_cents: Number((salesAggregate._sum.chargeCents || BigInt(0)) - (salesAggregate._sum.providerCostCents || BigInt(0))), stock_whatsapp: stockByService.wa, stock_telegram: stockByService.tg, stock_available: stock !== null, tickets_open: ticketsOpen, tickets_closed: ticketsClosed, sales_by_day: salesByDay },
    }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch {
    return NextResponse.json({ error: 'Não foi possível carregar os dados administrativos.' }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const { user, admin } = await adminSession();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar' }, { status: 401 });
  if (!admin) return NextResponse.json({ error: 'Acesso restrito' }, { status: 403 });
  try {
    const body = await req.json();
    const action = String(body.action || 'credit');
    if (action === 'create') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return NextResponse.json({ error: 'Digite um e-mail válido.' }, { status: 400 });
      if (!isMailerConfigured()) return NextResponse.json({ error: 'Configure o envio de e-mail antes de criar contas pelo admin.' }, { status: 503 });
      const randomPassword = randomBytes(32).toString('base64url');
      const account = await prisma.appUser.create({ data: { email, passwordHash: await bcrypt.hash(randomPassword, 12), emailVerifiedAt: new Date(), profile: { create: { email } } }, select: { id: true, email: true } });
      try { await issuePasswordReset(account.id, account.email); }
      catch { await prisma.appUser.delete({ where: { id: account.id } }); return NextResponse.json({ error: 'Não foi possível enviar o link para definir a senha. A conta não foi criada.' }, { status: 503 }); }
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'admin_customer_created', entityType: 'customer', entityId: account.id, metadata: {} } });
      return NextResponse.json({ ok: true }, { status: 201 });
    }
    const userId = typeof body.user_id === 'string' ? body.user_id : '';
    if (!userId) return NextResponse.json({ error: 'Cliente inválido.' }, { status: 400 });
    const target = await prisma.profile.findUnique({ where: { id: userId }, include: { user: { select: { email: true } } } });
    if (!target || target.isAdmin) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
    if (action === 'credit') {
      const amount = Number(body.amount_brl);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) return NextResponse.json({ error: 'Informe um crédito válido (até R$ 100.000).' }, { status: 400 });
      const amountCents = BigInt(Math.round(amount * 100));
      await prisma.$transaction(async tx => {
        await tx.profile.update({ where: { id: userId }, data: { balanceCents: { increment: amountCents } } });
        await tx.walletTransaction.create({ data: { userId, amountCents, kind: 'adjustment', description: 'Crédito manual pelo painel administrativo' } });
      });
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'admin_customer_credit', entityType: 'customer', entityId: userId, metadata: { amountCents: Number(amountCents) } } });
      return NextResponse.json({ ok: true });
    }
    if (action === 'status') {
      if (typeof body.is_active !== 'boolean') return NextResponse.json({ error: 'Estado da conta inválido.' }, { status: 400 });
      await prisma.profile.update({ where: { id: userId }, data: { isActive: body.is_active } });
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: body.is_active ? 'admin_customer_activated' : 'admin_customer_deactivated', entityType: 'customer', entityId: userId, metadata: {} } });
      return NextResponse.json({ ok: true });
    }
    if (action === 'suspend') {
      const days = Number(body.days);
      if (!Number.isInteger(days) || days < 1 || days > 365) return NextResponse.json({ error: 'Escolha um prazo de suspensão entre 1 e 365 dias.' }, { status: 400 });
      const until = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      await prisma.profile.update({ where: { id: userId }, data: { suspendedUntil: until } });
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'admin_customer_suspended', entityType: 'customer', entityId: userId, metadata: { days, until: until.toISOString() } } });
      return NextResponse.json({ ok: true, suspended_until: until });
    }
    if (action === 'unsuspend') {
      await prisma.profile.update({ where: { id: userId }, data: { suspendedUntil: null } });
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'admin_customer_unsuspended', entityType: 'customer', entityId: userId, metadata: {} } });
      return NextResponse.json({ ok: true });
    }
    if (action === 'reset_password') {
      try { await issuePasswordReset(userId, target.user.email); }
      catch { return NextResponse.json({ error: 'Não foi possível enviar o link de redefinição de senha.' }, { status: 503 }); }
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'admin_customer_password_reset_requested', entityType: 'customer', entityId: userId, metadata: {} } });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Ação administrativa inválida.' }, { status: 400 });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') return NextResponse.json({ error: 'Já existe uma conta com esse e-mail.' }, { status: 409 });
    if (error instanceof Error && error.message === 'MAILER_NOT_CONFIGURED') return NextResponse.json({ error: 'O envio de e-mail não está configurado.' }, { status: 503 });
    return NextResponse.json({ error: 'Não foi possível concluir a ação administrativa.' }, { status: 500 });
  }
}
