import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { adminDenied } from '@/lib/heating-auth';
import { configureEvolutionWebhook, createEvolutionInstance, evolutionConnectionState, EvolutionError, fetchEvolutionInstances } from '@/lib/evolution';

export const runtime = 'nodejs';

const utcDayStart = () => { const date = new Date(); return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())); };

export async function GET() {
  const { user, response } = await adminDenied();
  if (!user) return response;
  try {
    const senders = await prisma.senderInstance.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    const data = await Promise.all(senders.map(async (sender) => ({
      id: sender.id, label: sender.label, provider_name: sender.providerName, country_code: sender.countryCode, language: sender.language, brand: sender.brand,
      number: sender.connectedPhone, status: sender.status === 'conectado' ? 'connected' : sender.status === 'conectando' ? 'connecting' : 'disconnected', active: !sender.sendsPaused, daily_limit: sender.dailyLimit, sends_paused: sender.sendsPaused,
      typing_enabled: sender.typingEnabled, typing_max_seconds: sender.typingMaxSeconds,
      last_synced_at: sender.lastSyncedAt, last_error: sender.lastError,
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
    const action = String(body.action || 'create');
    const providerName = String(body.provider_name || '').trim();
    const label = String(body.label || providerName).trim();
    const countryCode = String(body.country_code || '').toUpperCase();
    const language = String(body.language || '').trim();
    const brand = String(body.brand || '').trim();
    const dailyLimit = Number(body.daily_limit ?? 50);
    const typingEnabled = body.typing_enabled === undefined ? true : body.typing_enabled;
    const typingMaxSeconds = Number(body.typing_max_seconds ?? 8);
    if (typeof typingEnabled !== 'boolean' || !Number.isInteger(typingMaxSeconds) || typingMaxSeconds < 2 || typingMaxSeconds > 10 || label.length < 2 || label.length > 60 || !/^[A-Z]{2}$/.test(countryCode) || language.length < 2 || language.length > 24 || brand.length < 2 || brand.length > 80 || !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10000) {
      return NextResponse.json({ error: 'Confira nome, país, idioma, marca e limite diário.' }, { status: 400 });
    }
    if (!['create', 'import'].includes(action)) return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
    if (action === 'import') {
      if ((!providerName || providerName.length > 80 || /[\u0000-\u001f]/u.test(providerName))) return NextResponse.json({ error: 'Informe o nome exato da instância Evolution.' }, { status: 400 });
      const existing = await prisma.senderInstance.findUnique({ where: { providerName } });
      if (existing) return NextResponse.json({ data: { id: existing.id, label: existing.label, provider_name: existing.providerName, status: existing.status, already_registered: true } }, { status: 200 });
      try {
        const response = await fetchEvolutionInstances() as any;
        const instances = Array.isArray(response) ? response : [response?.instances, response?.data, response?.response?.instances, response?.response].find(Array.isArray) || [];
        const instanceName = (item: any) => String(item?.name || item?.instanceName || item?.instance?.instanceName || item?.instance?.name || '');
        const normalizeName = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^a-z0-9]/g, '');
        const found = instances.find((item: any) => instanceName(item) === providerName || normalizeName(instanceName(item)) === normalizeName(providerName));
        if (!found) return NextResponse.json({ error: instances.length ? `Instância não encontrada. Nomes informados pela Evolution: ${instances.map(instanceName).filter(Boolean).join(', ') || 'resposta sem campo de nome'}.` : 'A Evolution respondeu, mas não retornou instâncias. Confirme se EVOLUTION_API_URL aponta para a mesma Evolution onde o QR foi conectado.', evolution_instances: instances.length }, { status: 404 });
        const stateInfo = await evolutionConnectionState(providerName);
        const rawState = String(stateInfo?.instance?.state || stateInfo?.state || found?.connectionStatus || '').toLowerCase();
        const status = ['open', 'connected'].includes(rawState) ? 'conectado' : rawState === 'connecting' ? 'conectando' : 'desconectado';
        if (status !== 'conectado') return NextResponse.json({ error: `A instância existe, mas está ${status === 'conectando' ? 'conectando' : 'desconectada'}. Conecte-a na Evolution e tente importar novamente.` }, { status: 409 });
        const owner = stateInfo?.instance?.ownerJid || stateInfo?.instance?.number || found?.ownerJid || found?.number || '';
        const number = String(owner).split('@')[0].replace(/\D/g, '') || null;
        await configureEvolutionWebhook(providerName);
        const now = new Date();
        const sender = await prisma.senderInstance.create({ data: { createdByUserId: user.id, providerName, label, countryCode, language, brand, dailyLimit, typingEnabled, typingMaxSeconds, status, connectedPhone: number, lastActivityAt: now, lastSyncedAt: now } });
        await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'sender_instance_imported', entityType: 'sender', entityId: sender.id, metadata: { countryCode } } });
        return NextResponse.json({ data: { id: sender.id, label, provider_name: providerName, status: 'connected', number, daily_limit: dailyLimit } }, { status: 201 });
      } catch (error) {
        return NextResponse.json({ error: error instanceof EvolutionError ? error.message : 'Não foi possível consultar ou importar a instância da Evolution.' }, { status: 503 });
      }
    }
    if (!providerName || (!providerName || providerName.length > 80 || /[\u0000-\u001f]/u.test(providerName))) return NextResponse.json({ error: 'Informe o nome da nova instância.' }, { status: 400 });
    const already = await prisma.senderInstance.findUnique({ where: { providerName } });
    if (already) return NextResponse.json({ error: 'Esta instância já está cadastrada no painel.', data: { id: already.id } }, { status: 409 });
    const sender = await prisma.senderInstance.create({ data: { createdByUserId: user.id, providerName, label, countryCode, language, brand, dailyLimit, typingEnabled, typingMaxSeconds, status: 'aguardando_qr' } });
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
