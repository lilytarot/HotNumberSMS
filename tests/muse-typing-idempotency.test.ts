import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  keyFindFirst: vi.fn(), rateUpsert: vi.fn(), keyUpdate: vi.fn(),
  messageFindUnique: vi.fn(), messageCreate: vi.fn(), messageUpdateMany: vi.fn(), messageUpdate: vi.fn(), messageCount: vi.fn(),
  recipientFindUnique: vi.fn(), recipientUpdate: vi.fn(), senderFindUnique: vi.fn(), senderUpdate: vi.fn(),
  optOutFindUnique: vi.fn(), auditCreate: vi.fn(), sendWithTyping: vi.fn(), calculateTypingSeconds: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ prisma: {
  museApiKey: { findFirst: mocks.keyFindFirst, update: mocks.keyUpdate },
  museApiRateLimit: { upsert: mocks.rateUpsert },
  heatingMessage: { findUnique: mocks.messageFindUnique, create: mocks.messageCreate, updateMany: mocks.messageUpdateMany, update: mocks.messageUpdate, count: mocks.messageCount },
  recipientNumber: { findUnique: mocks.recipientFindUnique, update: mocks.recipientUpdate },
  senderInstance: { findUnique: mocks.senderFindUnique, update: mocks.senderUpdate },
  heatingOptOut: { findUnique: mocks.optOutFindUnique },
  heatingAuditLog: { create: mocks.auditCreate },
} }));
vi.mock('@/lib/evolution', () => ({
  calculateTypingSeconds: mocks.calculateTypingSeconds,
  sendEvolutionTextWithTyping: mocks.sendWithTyping,
}));

import { POST } from '../src/app/api/v1/[...path]/route';

const key = 'hnm_abcdefghijklmnopqrstuvwxyz1234567890';
const sender = { id: 'sender-1', providerName: 'Muse', status: 'conectado', sendsPaused: false, dailyLimit: 50, typingEnabled: true, typingMaxSeconds: 8 };
const recipient = { id: 'recipient-1', status: 'active', consentAcceptedAt: new Date(), phoneE164: '+5511999999999', subscription: { status: 'active', expiresAt: new Date(Date.now() + 86_400_000) } };
const context = { params: Promise.resolve({ path: ['messages'] }) };
const createRequest = () => new Request('https://hotnumber.test/api/v1/messages', {
  method: 'POST',
  headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
  body: JSON.stringify({ recipient_id: recipient.id, sender_id: sender.id, text: 'Mensagem de teste', idempotency_key: 'typing-idem-key-001' }),
}) as any;

let stored: any;

beforeEach(() => {
  vi.clearAllMocks();
  stored = null;
  mocks.keyFindFirst.mockResolvedValue({ id: 'key-1' });
  mocks.rateUpsert.mockResolvedValue({ count: 1 });
  mocks.keyUpdate.mockResolvedValue({});
  mocks.messageFindUnique.mockImplementation(async ({ where }: any) => {
    if (where.idempotencyKey) return stored?.idempotencyKey === where.idempotencyKey ? stored : null;
    return stored?.id === where.id ? stored : null;
  });
  mocks.messageCreate.mockImplementation(async ({ data }: any) => {
    stored = { id: 'message-1', status: 'queued', ...data, sender, recipient };
    return stored;
  });
  mocks.messageUpdateMany.mockResolvedValue({ count: 1 });
  mocks.messageUpdate.mockImplementation(async ({ data }: any) => Object.assign(stored, data));
  mocks.messageCount.mockResolvedValue(0);
  mocks.recipientFindUnique.mockResolvedValue(recipient);
  mocks.recipientUpdate.mockResolvedValue({});
  mocks.senderFindUnique.mockResolvedValue(sender);
  mocks.senderUpdate.mockResolvedValue({});
  mocks.optOutFindUnique.mockResolvedValue(null);
  mocks.auditCreate.mockResolvedValue({});
  mocks.calculateTypingSeconds.mockReturnValue(3);
  mocks.sendWithTyping.mockResolvedValue({ key: { id: 'provider-1' } });
});

describe('API Muse typing/idempotência', () => {
  it('usa o tempo proporcional e não repete typing nem envio para a mesma idempotency_key', async () => {
    const first = await POST(createRequest(), context as any);
    const duplicate = await POST(createRequest(), context as any);

    expect(first.status).toBe(202);
    expect(duplicate.status).toBe(200);
    expect(mocks.messageCreate).toHaveBeenCalledOnce();
    expect(mocks.sendWithTyping).toHaveBeenCalledOnce();
    expect(mocks.messageCreate.mock.calls[0][0].data.typingDelayMs).toBe(3_000);
    expect(mocks.sendWithTyping).toHaveBeenCalledWith(sender.providerName, recipient.phoneE164, 'Mensagem de teste', 3_000);
  });

  it('permite a Muse desligar o typing nesta mensagem', async () => {
    const request = new Request('https://hotnumber.test/api/v1/messages', {
      method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ recipient_id: recipient.id, sender_id: sender.id, text: 'Sem typing', typing: false, idempotency_key: 'typing-disabled-001' }),
    }) as any;
    const response = await POST(request, context as any);
    expect(response.status).toBe(202);
    expect(mocks.messageCreate.mock.calls[0][0].data.typingDelayMs).toBe(0);
    expect(mocks.sendWithTyping).toHaveBeenCalledWith(sender.providerName, recipient.phoneE164, 'Sem typing', 0);
  });
});
