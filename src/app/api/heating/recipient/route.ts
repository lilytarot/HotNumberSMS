import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { addCalendarDays, CONSENT_TEXT, countryNamePtBR, normalizeE164 } from '@/lib/heating-domain';

export const runtime = 'nodejs';

async function saveRecipient(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  try {
    const body = await req.json();
    const countryCode = String(body.country_code || '').toUpperCase();
    if (body.consent !== true) return NextResponse.json({ error: 'Confirme a autorização antes de cadastrar o número.' }, { status: 400 });
    const phoneE164 = normalizeE164(body.phone, countryCode);
    if (!phoneE164) return NextResponse.json({ error: 'Informe um telefone válido com o código do país selecionado.' }, { status: 400 });
    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const subscription = await tx.heatingSubscription.findFirst({
        where: { userId: user.id, OR: [{ status: 'paid' }, { status: 'active', expiresAt: { gt: now } }] },
        orderBy: { createdAt: 'desc' },
        include: { recipient: true },
      });
      if (!subscription) throw new Error('PLAN_REQUIRED');
      let startedAt = subscription.startedAt;
      let expiresAt = subscription.expiresAt;
      let status = subscription.status;
      if (status === 'paid') {
        if (subscription.durationDays < 1) throw new Error('PLAN_DURATION_MISSING');
        startedAt = now;
        expiresAt = addCalendarDays(now, subscription.durationDays);
        status = 'active';
        await tx.heatingSubscription.update({ where: { id: subscription.id }, data: { status, startedAt, expiresAt } });
      }
      const existingSameNumber = subscription.recipient?.phoneE164 === phoneE164;
      let recipientId: string;
      if (subscription.recipient) {
        if (!existingSameNumber) {
          await tx.recipientNumberChange.create({ data: { recipientId: subscription.recipient.id, actorUserId: user.id, oldPhone: subscription.recipient.phoneE164, newPhone: phoneE164 } });
        }
        const updated = await tx.recipientNumber.update({ where: { id: subscription.recipient.id }, data: { countryCode, countryName: countryNamePtBR(countryCode), phoneE164, consentAcceptedAt: now, consentText: CONSENT_TEXT, status: 'active' } });
        recipientId = updated.id;
      } else {
        const oldRecipient = await tx.recipientNumber.findFirst({ where: { userId: user.id, phoneE164 } });
        if (oldRecipient) {
          await tx.recipientNumber.update({ where: { id: oldRecipient.id }, data: { subscriptionId: subscription.id, countryCode, countryName: countryNamePtBR(countryCode), consentAcceptedAt: now, consentText: CONSENT_TEXT, status: 'active' } });
          recipientId = oldRecipient.id;
        } else {
          const created = await tx.recipientNumber.create({ data: { userId: user.id, subscriptionId: subscription.id, countryCode, countryName: countryNamePtBR(countryCode), phoneE164, consentAcceptedAt: now, consentText: CONSENT_TEXT, status: 'active' } });
          recipientId = created.id;
        }
      }
      await tx.heatingAuditLog.create({ data: { actorUserId: user.id, action: subscription.recipient && !existingSameNumber ? 'recipient_number_changed' : 'recipient_number_registered', entityType: 'recipient', entityId: recipientId, metadata: { subscriptionId: subscription.id, countryCode } } });
      return { recipientId, subscriptionId: subscription.id, status, startedAt, expiresAt };
    }, { isolationLevel: 'Serializable' });
    return NextResponse.json({ ok: true, ...result, country_name: countryNamePtBR(countryCode), phone_e164: phoneE164 });
  } catch (error) {
    if (error instanceof Error && error.message === 'PLAN_REQUIRED') return NextResponse.json({ error: 'Pague um plano antes de cadastrar um número.' }, { status: 402 });
    if (error instanceof Error && error.message === 'PLAN_DURATION_MISSING') return NextResponse.json({ error: 'O plano confirmado está incompleto. Fale com o suporte.' }, { status: 409 });
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') return NextResponse.json({ error: 'Este número já está cadastrado nesta conta.' }, { status: 409 });
    return NextResponse.json({ error: 'Não foi possível salvar o número agora.' }, { status: 503 });
  }
}

export const POST = saveRecipient;
export const PUT = saveRecipient;
