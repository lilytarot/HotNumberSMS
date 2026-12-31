import { NextRequest, NextResponse } from 'next/server';
import { getFreshStoreOffer, getStoreOffers, type StoreOffer } from '@/lib/catalog';
import { getSessionUser } from '@/lib/auth';
import { SmsFullError, smsfull } from '@/lib/smsfull';
import { prisma } from '@/lib/prisma';

function publicError(error: unknown, offer?: StoreOffer | null) {
  if (error instanceof SmsFullError) {
    if (error.code === 'insufficientBalance') {
      console.error('[store] Provider balance is insufficient to reserve an activation.');
    }
    const messages: Record<string, string> = {
      notConfigured: 'A loja ainda não está configurada para vender números.',
      noNumbersAvailable: 'Esta opção acabou de ficar sem números. Atualize o catálogo.',
      insufficientBalance: 'Não foi possível reservar este número agora. Seu saldo não foi debitado. Tente outro país ou fale com o suporte.',
      priceChanged: 'O fornecedor atualizou a oferta, mas não retornou os dados necessários para confirmar o novo preço. Tente novamente em instantes ou escolha outro país.',
      cancelTooEarly: 'O cancelamento ficará disponível 2 minutos após a compra.',
      activationNotCancelable: 'Esta ativação não pode mais ser cancelada.',
      activationNotFinishable: 'A ativação ainda não pode ser finalizada.',
      activationExpired: 'O prazo desta ativação terminou.',
      activationNotResendable: 'Ainda não é possível solicitar outro SMS.',
      notFound: 'Ativação não encontrada.',
    };
    return NextResponse.json({ error: messages[error.code] || 'Não foi possível concluir agora. Tente novamente.', code: error.code, ...(offer ? { offer } : {}) }, { status: error.code === 'priceChanged' ? 409 : error.code === 'insufficientBalance' ? 503 : 502 });
  }
  return NextResponse.json({ error: 'Não foi possível concluir agora. Tente novamente.' }, { status: 502 });
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar' }, { status: 401 });
  try {
    const action = req.nextUrl.searchParams.get('action');
    if (action === 'coupon') {
      const code = String(req.nextUrl.searchParams.get('code') || '').trim().toUpperCase();
      if (code !== 'BASEFY15') return NextResponse.json({ error: 'Este cupom não é válido.' }, { status: 400 });
      const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
      await prisma.couponRedemption.deleteMany({ where: { userId: user.id, couponCode: code, status: 'pending', createdAt: { lt: staleBefore } } });
      const [previousPurchases, redemption] = await Promise.all([
        prisma.activation.count({ where: { userId: user.id } }),
        prisma.couponRedemption.findUnique({ where: { userId_couponCode: { userId: user.id, couponCode: code } }, select: { status: true } }),
      ]);
      if (previousPurchases > 0) return NextResponse.json({ error: 'Este cupom vale somente na primeira compra da conta. Para aproveitar melhor o cupom, acesse a carteira e adicione saldo suficiente para comprar um número de maior valor e obter um desconto maior.' }, { status: 409 });
      if (redemption) return NextResponse.json({ error: 'Este cupom já foi utilizado nesta conta.' }, { status: 409 });
      return NextResponse.json({ valid: true, code, discount_percent: 15 });
    }
    if (action === 'offers') {
      const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { markupPercent: true } });
      if (!profile) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
      return NextResponse.json({ offers: await getStoreOffers(Number(profile.markupPercent)) });
    }
    if (action === 'offer') {
      const service = String(req.nextUrl.searchParams.get('service') || '').toLowerCase();
      const country = Number(req.nextUrl.searchParams.get('country'));
      if (!['wa', 'tg'].includes(service) || !Number.isInteger(country) || country < 0 || country > 999) {
        return NextResponse.json({ error: 'Selecione um serviço e país válidos.' }, { status: 400 });
      }
      const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { markupPercent: true } });
      if (!profile) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
      const offer = await getFreshStoreOffer(Number(profile.markupPercent), service as 'wa' | 'tg', country);
      if (!offer) return NextResponse.json({ error: 'Esta opção acabou de ficar sem números. Atualize o catálogo.' }, { status: 409 });
      return NextResponse.json({ offer }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
    }
    if (action === 'balance') {
      const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { balanceCents: true, isAdmin: true } });
      if (!profile) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
      return NextResponse.json({ balance_cents: Number(profile.balanceCents), is_admin: profile.isAdmin });
    }
    if (action === 'active') {
      const data = await prisma.activation.findMany({ where: { userId: user.id, status: { in: ['active', 'received'] } }, orderBy: { createdAt: 'desc' }, take: 50 });
      return NextResponse.json({ data: data.map(a => ({ id: a.id, phone: a.phone, service: a.service, country: a.country, charge_cents: Number(a.chargeCents), status: a.status, created_at: a.createdAt })) });
    }
    if (action === 'history') {
      const data = await prisma.walletTransaction.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 30 });
      return NextResponse.json({ data: data.map(t => ({ id: t.id, amount_cents: Number(t.amountCents), kind: t.kind, description: t.description, created_at: t.createdAt })) });
    }
    if (action === 'otp') {
      const id = req.nextUrl.searchParams.get('id');
      if (!id) return NextResponse.json({ error: 'Ativação inválida' }, { status: 400 });
      const owned = await prisma.activation.findFirst({ where: { id, userId: user.id } });
      if (!owned) return NextResponse.json({ error: 'Ativação não encontrada' }, { status: 404 });
      const activation = await smsfull<any>(`/activations/${encodeURIComponent(owned.providerId)}`);
      let activationStatus = owned.status;
      let refunded = false;
      if (activation.status === 'codeReceived' || activation.status === 'resendRequested') {
        await prisma.activation.update({ where: { id: owned.id }, data: { status: 'received' } });
        activationStatus = 'received';
      } else if (['cancelled', 'expired'].includes(activation.status) && owned.status !== 'cancelled') {
        refunded = await refundActivation(owned.id, user.id);
        activationStatus = 'cancelled';
      } else if (activation.status === 'finished') {
        await prisma.activation.update({ where: { id: owned.id }, data: { status: 'finished' } });
        activationStatus = 'finished';
      }
      return NextResponse.json(
        { data: { smsCode: activation.latestCode ?? null, smsText: null, receivedAt: activation.createdAt ?? null, activationStatus, refunded } },
        { headers: { 'Cache-Control': 'no-store, max-age=0' } },
      );
    }
    return NextResponse.json({ error: 'Ação inválida' }, { status: 400 });
  } catch (error) { return publicError(error); }
}

async function refundActivation(id: string, userId: string, cancellationReason?: string) {
  return prisma.$transaction(async tx => {
    const updated = await tx.activation.updateMany({ where: { id, userId, status: { in: ['active', 'received'] } }, data: { status: 'cancelled', ...(cancellationReason ? { cancellationReason } : {}) } });
    if (updated.count !== 1) return false;
    const activation = await tx.activation.findFirstOrThrow({ where: { id, userId } });
    await tx.profile.update({ where: { id: userId }, data: { balanceCents: { increment: activation.chargeCents } } });
    await tx.walletTransaction.create({ data: { userId, amountCents: activation.chargeCents, kind: 'refund', description: 'Reembolso de ativação cancelada', activationId: id } });
    return true;
  });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar' }, { status: 401 });
  const adminProfile = await prisma.profile.findUnique({ where: { id: user.id }, select: { isAdmin: true } });
  if (adminProfile?.isAdmin) return NextResponse.json({ error: 'A conta administrativa não pode comprar ativações.' }, { status: 403 });
  let couponReservationId: string | null = null;
  let externalActivationId: string | null = null;
  let requestedService: 'wa' | 'tg' | null = null;
  let requestedCountry: number | null = null;
  let markupPercent: number | null = null;
  let refreshedOffer: (StoreOffer & { acceptedCost?: number; providerPriceBrl?: number }) | null = null;
  try {
    const { action, ...payload } = await req.json();
    if (action === 'buy') {
      const service = String(payload.service || '').toLowerCase();
      const country = Number(payload.country);
      const couponCode = String(payload.couponCode || '').trim().toUpperCase();
      if (!['wa', 'tg'].includes(service) || !Number.isInteger(country) || country < 0 || country > 999) return NextResponse.json({ error: 'Selecione serviço e país' }, { status: 400 });
      if (couponCode && couponCode !== 'BASEFY15') return NextResponse.json({ error: 'Este cupom não é válido.' }, { status: 400 });
      const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { markupPercent: true, balanceCents: true } });
      if (!profile) return NextResponse.json({ error: 'Conta não encontrada.' }, { status: 404 });
      requestedService = service as 'wa' | 'tg';
      requestedCountry = country;
      markupPercent = Number(profile.markupPercent);
      const offer = await getFreshStoreOffer(markupPercent, requestedService, country);
      if (!offer || offer.available < 1) return NextResponse.json({ error: 'Esta opção não está disponível no momento.' }, { status: 409 });
      const acceptedCost = payload.acceptedCost === undefined ? null : Number(payload.acceptedCost);
      const acceptedProviderPrice = payload.acceptedProviderPriceBrl === undefined ? null : Number(payload.acceptedProviderPriceBrl);
      if ((acceptedCost === null) !== (acceptedProviderPrice === null) || (acceptedCost !== null && (!Number.isFinite(acceptedCost) || acceptedCost < 0 || !Number.isFinite(acceptedProviderPrice) || acceptedProviderPrice! <= 0))) {
        return NextResponse.json({ error: 'A confirmação do novo preço expirou. Confira o preço atualizado e tente novamente.' }, { status: 400 });
      }
      const quoteProviderCents = acceptedProviderPrice === null ? null : Math.ceil(acceptedProviderPrice * 100);
      const quotedCents = quoteProviderCents === null
        ? Math.ceil(offer.retailPriceBrl * 100)
        : Math.ceil(quoteProviderCents * (1 + markupPercent / 100));
      const expectedPriceCents = Number(payload.expectedPriceCents);
      if (!Number.isInteger(expectedPriceCents) || expectedPriceCents !== quotedCents) {
        return NextResponse.json({ error: 'O preço foi atualizado. Confira o novo valor antes de confirmar novamente.', code: 'priceChanged', offer }, { status: 409 });
      }
      const quotedDiscountCents = couponCode ? quotedCents - Math.ceil(quotedCents * 0.85) : 0;
      if (Number(profile.balanceCents) < quotedCents - quotedDiscountCents) return NextResponse.json({ error: 'Saldo insuficiente para esta compra.' }, { status: 402 });
      if (couponCode) {
        const staleBefore = new Date(Date.now() - 10 * 60 * 1000);
        await prisma.couponRedemption.deleteMany({ where: { userId: user.id, couponCode, status: 'pending', createdAt: { lt: staleBefore } } });
        const [previousPurchases, redemption] = await Promise.all([
          prisma.activation.count({ where: { userId: user.id } }),
          prisma.couponRedemption.findUnique({ where: { userId_couponCode: { userId: user.id, couponCode } }, select: { id: true } }),
        ]);
        if (previousPurchases > 0) return NextResponse.json({ error: 'Este cupom vale somente na primeira compra da conta. Para aproveitar melhor o cupom, acesse a carteira e adicione saldo suficiente para comprar um número de maior valor e obter um desconto maior.' }, { status: 409 });
        if (redemption) return NextResponse.json({ error: 'Este cupom já foi utilizado ou está sendo processado nesta conta.' }, { status: 409 });
        try {
          const reservation = await prisma.couponRedemption.create({ data: { userId: user.id, couponCode }, select: { id: true } });
          couponReservationId = reservation.id;
        } catch (error) {
          if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') return NextResponse.json({ error: 'Este cupom já foi utilizado ou está sendo processado nesta conta.' }, { status: 409 });
          throw error;
        }
      }
      const activation = await smsfull<any>('/activations', { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify({ serviceId: offer.serviceId, countryId: country, ...(acceptedCost === null ? {} : { acceptedCost }) }) });
      if (activation?.id) externalActivationId = String(activation.id);
      const providerCost = Number(activation?.price);
      if (!activation?.id || !activation.phoneNumber || !Number.isFinite(providerCost) || providerCost <= 0) throw new Error('Invalid activation response');
      const providerCostCents = BigInt(Math.ceil(providerCost * 100));
      const baseChargeCents = Math.ceil(Number(providerCostCents) * (1 + Number(profile.markupPercent) / 100));
      if (baseChargeCents !== quotedCents) {
        refreshedOffer = { ...offer, retailPriceBrl: baseChargeCents / 100, ...(acceptedCost === null ? {} : { acceptedCost }), providerPriceBrl: providerCost };
        throw new SmsFullError('priceChanged', 'O valor confirmado pelo fornecedor mudou');
      }
      const chargeCents = BigInt(couponCode ? Math.ceil(baseChargeCents * 0.85) : baseChargeCents);
      const activationId = await prisma.$transaction(async tx => {
        const debit = await tx.profile.updateMany({ where: { id: user.id, balanceCents: { gte: chargeCents } }, data: { balanceCents: { decrement: chargeCents } } });
        if (debit.count !== 1) throw new Error('Saldo insuficiente');
        const item = await tx.activation.create({ data: { userId: user.id, providerId: String(activation.id), phone: String(activation.phoneNumber), service, country, providerCostCents, chargeCents, status: activation.status === 'codeReceived' ? 'received' : 'active' } });
        await tx.walletTransaction.create({ data: { userId: user.id, amountCents: -chargeCents, kind: 'purchase', description: couponCode ? 'Compra de ativação SMS · cupom BASEFY15 (-15%)' : 'Compra de ativação SMS', activationId: item.id } });
        if (couponReservationId) await tx.couponRedemption.update({ where: { id: couponReservationId }, data: { activationId: item.id, status: 'redeemed', redeemedAt: new Date() } });
        return item.id;
      });
      return NextResponse.json({ data: [{ id: activationId, phone: String(activation.phoneNumber), service, country, charge_cents: Number(chargeCents), coupon_code: couponCode || null, status: activation.status === 'codeReceived' ? 'received' : 'active' }] }, { status: 201 });
    }
    if ((action === 'cancel' || action === 'finish') && typeof payload.id === 'string') {
      const cancellationReason = typeof payload.reason === 'string' ? payload.reason.trim() : '';
      if (action === 'cancel' && (cancellationReason.length < 5 || cancellationReason.length > 1000)) return NextResponse.json({ error: 'Explique o motivo do cancelamento (entre 5 e 1.000 caracteres).' }, { status: 400 });
      const owned = await prisma.activation.findFirst({ where: { id: payload.id, userId: user.id } });
      if (!owned) return NextResponse.json({ error: 'Ativação não encontrada' }, { status: 404 });
      if (action === 'cancel' && owned.status === 'cancelled') return NextResponse.json({ ok: true, already_cancelled: true, refunded: true });
      if (action === 'cancel' && owned.status !== 'active') return NextResponse.json({ error: 'Esta ativação já foi encerrada ou recebeu um código e não pode mais ser cancelada.' }, { status: 409 });
      await smsfull(`/activations/${encodeURIComponent(owned.providerId)}/${action}`, { method: 'POST' });
      if (action === 'cancel') await refundActivation(owned.id, user.id, cancellationReason);
      else await prisma.activation.update({ where: { id: owned.id }, data: { status: 'finished' } });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Ação inválida' }, { status: 400 });
  } catch (error) {
    if (couponReservationId) await prisma.couponRedemption.deleteMany({ where: { id: couponReservationId, status: 'pending' } }).catch(() => undefined);
    if (externalActivationId) await smsfull(`/activations/${encodeURIComponent(externalActivationId)}/cancel`, { method: 'POST' }).catch(() => undefined);
    if (error instanceof SmsFullError && error.code === 'priceChanged' && requestedService && requestedCountry !== null && markupPercent !== null) {
      if (refreshedOffer) {
        return NextResponse.json({ error: 'O fornecedor confirmou outro valor. Confira o preço atualizado antes de tentar novamente.', code: 'priceChanged', offer: refreshedOffer }, { status: 409 });
      }
      const providerOffer = (error.details as { offer?: { cost?: unknown; price?: unknown } } | undefined)?.offer;
      const acceptedCost = Number(providerOffer?.cost);
      const providerPriceBrl = Number(providerOffer?.price);
      const currentOffer = await getFreshStoreOffer(markupPercent, requestedService, requestedCountry).catch(() => null);
      if (currentOffer && Number.isFinite(acceptedCost) && acceptedCost >= 0 && Number.isFinite(providerPriceBrl) && providerPriceBrl > 0) {
        const retailCents = Math.ceil(Math.ceil(providerPriceBrl * 100) * (1 + markupPercent / 100));
        return NextResponse.json({ error: 'O fornecedor atualizou o preço. Confira o novo valor e confirme novamente para aceitar.', code: 'priceChanged', offer: { ...currentOffer, retailPriceBrl: retailCents / 100, acceptedCost, providerPriceBrl } }, { status: 409 });
      }
      return publicError(error, currentOffer);
    }
    return publicError(error);
  }
}
