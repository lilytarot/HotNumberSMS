import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  adminDenied: vi.fn(), fetchEvolutionInstances: vi.fn(), evolutionConnectionState: vi.fn(), configureEvolutionWebhook: vi.fn(),
  senderFindUnique: vi.fn(), senderCreate: vi.fn(), senderUpdate: vi.fn(), senderFindMany: vi.fn(),
  auditCreate: vi.fn(), recipientFindUnique: vi.fn(), messageFindUnique: vi.fn(), keyFindFirst: vi.fn(), rateUpsert: vi.fn(), keyUpdate: vi.fn(), messageCount: vi.fn(),
}));
vi.mock('@/lib/heating-auth', () => ({ adminDenied: mocks.adminDenied }));
vi.mock('@/lib/evolution', () => ({ fetchEvolutionInstances: mocks.fetchEvolutionInstances, evolutionConnectionState: mocks.evolutionConnectionState, configureEvolutionWebhook: mocks.configureEvolutionWebhook, createEvolutionInstance: vi.fn(), EvolutionError: class EvolutionError extends Error {} }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  senderInstance: { findUnique: mocks.senderFindUnique, create: mocks.senderCreate, update: mocks.senderUpdate, findMany: mocks.senderFindMany },
  heatingAuditLog: { create: mocks.auditCreate }, recipientNumber: { findUnique: mocks.recipientFindUnique }, heatingMessage: { findUnique: mocks.messageFindUnique, count: mocks.messageCount },
  museApiKey: { findFirst: mocks.keyFindFirst, update: mocks.keyUpdate }, museApiRateLimit: { upsert: mocks.rateUpsert },
} }));

import { POST as addSender } from '../src/app/api/heating/senders/route';
import { GET as syncSender } from '../src/app/api/heating/senders/[id]/route';
import { POST as evolutionWebhook } from '../src/app/api/evolution/webhook/route';
import { GET as museGet, POST as musePost } from '../src/app/api/v1/[...path]/route';

const sender = { id: 'sender-1', providerName: 'Saudação Musa', label: 'Teste', countryCode: 'BR', language: 'pt-BR', brand: 'HotNumber', connectedPhone: '+5511999999999', status: 'conectado', dailyLimit: 50, sendsPaused: false, lastActivityAt: new Date(), lastSyncedAt: new Date(), lastError: null };
const adminCtx = { params: Promise.resolve({ id: sender.id }) };
const bodyRequest = (body: unknown) => new Request('https://hotnumber.test/api/heating/senders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as any;
const museCtx = (path: string[]) => ({ params: Promise.resolve({ path }) });
const museRequest = (url: string, body?: unknown) => new Request(url, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer hnm_abcdefghijklmnopqrstuvwxyz1234567890', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }) as any;

beforeEach(() => {
  vi.clearAllMocks(); process.env.EVOLUTION_WEBHOOK_SECRET = 'test-secret';
  mocks.adminDenied.mockResolvedValue({ user: { id: 'admin-1' }, response: null });
  mocks.senderFindUnique.mockResolvedValue(null); mocks.senderCreate.mockResolvedValue(sender); mocks.senderUpdate.mockResolvedValue(sender);
  mocks.auditCreate.mockResolvedValue({}); mocks.configureEvolutionWebhook.mockResolvedValue({});
  mocks.keyFindFirst.mockResolvedValue({ id: 'key-1' }); mocks.rateUpsert.mockResolvedValue({ count: 1 }); mocks.keyUpdate.mockResolvedValue({});
});

describe('remetentes Evolution e API Muse', () => {
  it('importa instância conectada sem recriá-la e configura webhook', async () => {
    mocks.fetchEvolutionInstances.mockResolvedValue([{ name: 'Saudação Musa', ownerJid: '5511999999999@s.whatsapp.net' }]);
    mocks.evolutionConnectionState.mockResolvedValue({ instance: { state: 'open', ownerJid: '5511999999999@s.whatsapp.net' } });
    const response = await addSender(bodyRequest({ action: 'import', provider_name: 'Saudação Musa', label: 'Teste', country_code: 'BR', language: 'pt-BR', brand: 'HotNumber', daily_limit: 50 }));
    expect(response.status).toBe(201); expect(mocks.senderCreate).toHaveBeenCalledOnce(); expect(mocks.configureEvolutionWebhook).toHaveBeenCalledWith('Saudação Musa');
  });
  it('recusa instância inexistente e desconectada', async () => {
    mocks.fetchEvolutionInstances.mockResolvedValue([]);
    const missing = await addSender(bodyRequest({ action: 'import', provider_name: 'naoexiste', label: 'Teste', country_code: 'BR', language: 'pt-BR', brand: 'HotNumber', daily_limit: 50 }));
    expect(missing.status).toBe(404);
    mocks.fetchEvolutionInstances.mockResolvedValue([{ name: 'Saudação Musa' }]); mocks.evolutionConnectionState.mockResolvedValue({ instance: { state: 'close' } });
    const disconnected = await addSender(bodyRequest({ action: 'import', provider_name: 'Saudação Musa', label: 'Teste', country_code: 'BR', language: 'pt-BR', brand: 'HotNumber', daily_limit: 50 }));
    expect(disconnected.status).toBe(409); expect(mocks.senderCreate).not.toHaveBeenCalled();
  });
  it('atualiza o status e timestamp quando Evolution responde', async () => {
    mocks.senderFindUnique.mockResolvedValue(sender); mocks.evolutionConnectionState.mockResolvedValue({ instance: { state: 'open' } });
    const response = await syncSender(new Request('https://hotnumber.test') as any, adminCtx as any);
    expect(response.status).toBe(200); expect(mocks.senderUpdate.mock.calls[0][0].data.status).toBe('conectado'); expect(mocks.senderUpdate.mock.calls[0][0].data.lastSyncedAt).toBeInstanceOf(Date);
  });
  it('webhook de desconexão marca remetente desconectado', async () => {
    mocks.senderFindUnique.mockResolvedValue(sender);
    const response = await evolutionWebhook(new Request('https://hotnumber.test/api/evolution/webhook', { method: 'POST', headers: { 'x-evolution-webhook-secret': 'test-secret' }, body: JSON.stringify({ event: 'CONNECTION_UPDATE', instance: 'Saudação Musa', data: { state: 'close' } }) }) as any);
    expect(response.status).toBe(200); expect(mocks.senderUpdate.mock.calls[0][0].data.status).toBe('desconectado');
  });
  it('Muse lista remetentes conectados e ativos', async () => {
    mocks.senderFindMany.mockResolvedValue([sender]); mocks.messageCount.mockResolvedValue(0);
    const response = await museGet(museRequest('https://hotnumber.test/api/v1/senders?status=connected'), museCtx(['senders']) as any);
    expect(response.status).toBe(200); expect((await response.json()).data[0]).toMatchObject({ id: sender.id, status: 'connected', active: true, instance: sender.providerName });
    expect(mocks.senderFindMany.mock.calls[0][0].where).toEqual({ status: 'conectado', sendsPaused: false });
  });
  it('Muse recusa envio quando o remetente está desconectado', async () => {
    const recipient = { id: 'recipient-1', status: 'active', consentAcceptedAt: new Date(), phoneE164: '+5511999999999', subscription: { status: 'active', expiresAt: new Date(Date.now() + 86400000) } };
    mocks.messageFindUnique.mockResolvedValueOnce(null); mocks.recipientFindUnique.mockResolvedValue(recipient); mocks.senderFindUnique.mockResolvedValue({ ...sender, status: 'desconectado' });
    const response = await musePost(museRequest('https://hotnumber.test/api/v1/messages', { recipient_id: recipient.id, sender_id: sender.id, text: 'Teste autorizado', idempotency_key: 'test-msg-123456' }), museCtx(['messages']) as any);
    expect(response.status).toBe(409); expect((await response.json()).error.code).toBe('sender_disconnected'); expect(mocks.senderCreate).not.toHaveBeenCalled();
  });
});
