import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { adminDenied } from '@/lib/heating-auth';
import { createEvolutionInstance, EvolutionError } from '@/lib/evolution';

export const runtime = 'nodejs';

const utcDayStart = () => { const date = new Date(); return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())); };

export async function GET() {
  const { user, response } = await adminDenied();
  if (!user) return response;
  try {
    const senders = await prisma.senderInstance.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    const data = await Promise.all(senders.map(async (sender) => ({
      id: sender.id, label: sender.label, country_code: sender.countryCode, language: sender.language, brand: sender.brand,
      number: sender.connectedPhone, status: sender.status, daily_limit: sender.dailyLimit, sends_paused: sender.sendsPaused,
      last_activity_at: sender.lastActivityAt, last_error: sender.lastError,
      sent_today: await prisma.heatingMessage.count({ where: { senderId: sender.id, sentAt: { gte: utcDayStart() }, status: { in: ['sent', 'delivered', 'read'] } } }),
    })));
    return NextResponse.json({ data });
  } catch {
    return NextResponse.json({ error: 'Não foi possível carregar os remetentes.' }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const { user, response } = await adminDenied();
  if (!user) return response;
  try {
    const body = await req.json();
    const label = String(body.label || '').trim();
    const countryCode = String(body.country_code || '').toUpperCase();
    const language = String(body.language || '').trim();
    const brand = String(body.brand || '').trim();
    const dailyLimit = Number(body.daily_limit ?? 50);
    if (label.length < 2 || label.length > 60 || !/^[A-Z]{2}$/.test(countryCode) || language.length < 2 || language.length > 24 || brand.length < 2 || brand.length > 80 || !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10000) {
      return NextResponse.json({ error: 'Confira nome, país, idioma, marca e limite diário.' }, { status: 400 });
    }
    const providerName = `hn-${randomBytes(12).toString('hex')}`;
    const sender = await prisma.senderInstance.create({ data: { createdByUserId: user.id, providerName, label, countryCode, language, brand, dailyLimit, status: 'aguardando_qr' } });
    try {
      const created = await createEvolutionInstance(providerName);
      const qr = created?.qrcode?.base64 || created?.qrcode?.code || null;
      await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'sender_instance_created', entityType: 'sender', entityId: sender.id, metadata: { label, countryCode } } });
      return NextResponse.json({ data: { id: sender.id, label: sender.label, status: 'aguardando_qr', qr_code: qr, expires_at: new Date(Date.now() + 60_000).toISOString() } }, { status: 201 });
    } catch (error) {
      const message = error instanceof EvolutionError ? error.message : 'Não foi possível criar a conexão na Evolution.';
      await prisma.senderInstance.update({ where: { id: sender.id }, data: { status: 'erro', lastError: message } });
      return NextResponse.json({ error: message, sender_id: sender.id }, { status: 503 });
    }
  } catch {
    return NextResponse.json({ error: 'Não foi possível criar o remetente.' }, { status: 503 });
  }
}
