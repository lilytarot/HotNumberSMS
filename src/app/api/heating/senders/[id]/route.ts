import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { adminDenied } from '@/lib/heating-auth';
import { deleteEvolutionInstance, evolutionConnectionState, EvolutionError, logoutEvolutionInstance } from '@/lib/evolution';

export const runtime = 'nodejs';

export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, response } = await adminDenied();
  if (response) return response;
  const { id } = await context.params;
  const sender = await prisma.senderInstance.findUnique({ where: { id } });
  if (!sender) return NextResponse.json({ error: 'Remetente não encontrado.' }, { status: 404 });
  try {
    const status = await evolutionConnectionState(sender.providerName);
    const state = String(status?.instance?.state || status?.state || '').toLowerCase();
    const connected = state === 'open' || state === 'connected';
    const nextStatus = connected ? 'conectado' : state === 'connecting' ? 'conectando' : 'desconectado';
    const phone = String(status?.instance?.ownerJid || status?.instance?.number || '').split('@')[0].replace(/\D/g, '') || null;
    const updated = await prisma.senderInstance.update({ where: { id }, data: { status: nextStatus, connectedPhone: phone || sender.connectedPhone, lastActivityAt: connected ? new Date() : sender.lastActivityAt, lastSyncedAt: new Date(), lastError: null } });
    return NextResponse.json({ data: { id: updated.id, status: updated.status === 'conectado' ? 'connected' : updated.status === 'conectando' ? 'connecting' : 'disconnected', number: updated.connectedPhone, last_synced_at: updated.lastSyncedAt } });
  } catch (error) {
    const message = error instanceof EvolutionError ? error.message : 'A Evolution API está indisponível.';
    return NextResponse.json({ error: message, stale: true, data: { id, status: sender.status, number: sender.connectedPhone, last_synced_at: sender.lastSyncedAt } }, { status: 503 });
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, response } = await adminDenied();
  if (response) return response;
  const { id } = await context.params;
  const sender = await prisma.senderInstance.findUnique({ where: { id } });
  if (!sender) return NextResponse.json({ error: 'Remetente não encontrado.' }, { status: 404 });
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'connect');
    if (action === 'disconnect') {
      await logoutEvolutionInstance(sender.providerName);
      await prisma.senderInstance.update({ where: { id }, data: { status: 'desconectado', lastError: null } });
      await prisma.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'sender_disconnected', entityType: 'sender', entityId: id, metadata: {} } });
      return NextResponse.json({ ok: true, status: 'desconectado' });
    }
    if (action !== 'connect' && action !== 'reconnect') return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
    const connected = await evolutionConnectionState(sender.providerName).catch(() => null);
    const state = String(connected?.instance?.state || connected?.state || '').toLowerCase();
    if (state === 'open' || state === 'connected') return NextResponse.json({ data: { id, status: 'conectado', number: sender.connectedPhone, qr_code: null } });
    const qr = await (await import('@/lib/evolution')).connectEvolutionInstance(sender.providerName);
    await prisma.senderInstance.update({ where: { id }, data: { status: 'aguardando_qr', lastError: null } });
    return NextResponse.json({ data: { id, status: 'aguardando_qr', qr_code: qr?.base64 || qr?.code || null, pairing_code: qr?.pairingCode || qr?.pairing_code || null, expires_at: new Date(Date.now() + 60_000).toISOString() } });
  } catch (error) {
    const message = error instanceof EvolutionError ? error.message : 'Não foi possível iniciar a conexão.';
    await prisma.senderInstance.update({ where: { id }, data: { status: 'erro', lastError: message } });
    return NextResponse.json({ error: message }, { status: 503 });
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, response } = await adminDenied();
  if (response) return response;
  const { id } = await context.params;
  try {
    const body = await req.json();
    const data: { label?: string; dailyLimit?: number; sendsPaused?: boolean; typingEnabled?: boolean; typingMaxSeconds?: number } = {};
    if (body.label !== undefined) {
      const label = String(body.label).trim();
      if (label.length < 2 || label.length > 60) return NextResponse.json({ error: 'Nome inválido.' }, { status: 400 });
      data.label = label;
    }
    if (body.daily_limit !== undefined) {
      const dailyLimit = Number(body.daily_limit);
      if (!Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > 10000) return NextResponse.json({ error: 'Limite diário inválido.' }, { status: 400 });
      data.dailyLimit = dailyLimit;
    }
    if (body.sends_paused !== undefined) {
      if (typeof body.sends_paused !== 'boolean') return NextResponse.json({ error: 'Valor de pausa inválido.' }, { status: 400 });
      data.sendsPaused = body.sends_paused;
    }
    if (body.typing_enabled !== undefined) {
      if (typeof body.typing_enabled !== 'boolean') return NextResponse.json({ error: 'Configuração de digitação inválida.' }, { status: 400 });
      data.typingEnabled = body.typing_enabled;
    }
    if (body.typing_max_seconds !== undefined) {
      const typingMaxSeconds = Number(body.typing_max_seconds);
      if (!Number.isInteger(typingMaxSeconds) || typingMaxSeconds < 2 || typingMaxSeconds > 10) return NextResponse.json({ error: 'O tempo máximo de digitação deve ser de 2 a 10 segundos.' }, { status: 400 });
      data.typingMaxSeconds = typingMaxSeconds;
    }
    const sender = await prisma.senderInstance.update({ where: { id }, data });
    await prisma.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'sender_settings_updated', entityType: 'sender', entityId: id, metadata: { ...data } } });
    return NextResponse.json({ ok: true, data: { id: sender.id, label: sender.label, daily_limit: sender.dailyLimit, sends_paused: sender.sendsPaused, typing_enabled: sender.typingEnabled, typing_max_seconds: sender.typingMaxSeconds } });
  } catch {
    return NextResponse.json({ error: 'Não foi possível atualizar o remetente.' }, { status: 404 });
  }
}

export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, response } = await adminDenied();
  if (response) return response;
  const { id } = await context.params;
  const sender = await prisma.senderInstance.findUnique({ where: { id } });
  if (!sender) return NextResponse.json({ error: 'Remetente não encontrado.' }, { status: 404 });
  const removeEvolution = new URL(_req.url).searchParams.get('delete_evolution') === 'true';
  if (removeEvolution) try { await deleteEvolutionInstance(sender.providerName); } catch (error) { return NextResponse.json({ error: error instanceof EvolutionError ? error.message : 'Evolution indisponível.' }, { status: 503 }); }
  await prisma.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'sender_deleted', entityType: 'sender', entityId: id, metadata: { label: sender.label } } });
  await prisma.senderInstance.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
