import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  keyFindFirst: vi.fn(), rateUpsert: vi.fn(), keyUpdate: vi.fn(),
  messageFindUnique: vi.fn(), messageCreate: vi.fn(), messageUpdateMany: vi.fn(), messageUpdate: vi.fn(), messageCount: vi.fn(),
  recipientFindUnique: vi.fn(), recipientUpdate: vi.fn(), senderFindUnique: vi.fn(), senderUpdate: vi.fn(),
  mediaFindFirst: vi.fn(), optOutFindUnique: vi.fn(), auditCreate: vi.fn(), deliver: vi.fn(), calculateTypingSeconds: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ prisma: {
  museApiKey: { findFirst: mocks.keyFindFirst, update: mocks.keyUpdate },
  museApiRateLimit: { upsert: mocks.rateUpsert },
  heatingMessage: { findUnique: mocks.messageFindUnique, create: mocks.messageCreate, updateMany: mocks.messageUpdateMany, update: mocks.messageUpdate, count: mocks.messageCount },
  recipientNumber: { findUnique: mocks.recipientFindUnique, update: mocks.recipientUpdate },
  senderInstance: { findUnique: mocks.senderFindUnique, update: mocks.senderUpdate },
  museMedia: { findFirst: mocks.mediaFindFirst },
  heatingOptOut: { findUnique: mocks.optOutFindUnique },
  heatingAuditLog: { create: mocks.auditCreate },
} }));
vi.mock('@/lib/evolution', () => ({
  calculateTypingSeconds: mocks.calculateTypingSeconds,
}));
vi.mock('@/lib/muse-message-delivery', () => ({ deliverMuseMessage: mocks.deliver }));

import { POST } from '../src/app/api/v1/[...path]/route';

const key = 'hnm_abcdefghijklmnopqrstuvwxyz1234567890';
const sender = { id: 'sender-1', providerName: 'Muse', status: 'conectado', sendsPaused: false, dailyLimit: 50, typingEnabled: true, typingMaxSeconds: 8 };
const recipient = { id: 'recipient-1', status: 'active', consentAcceptedAt: new Date(), phoneE164: '+5511999999999', subscription: { status: 'active', expiresAt: new Date(Date.now() + 86_400_000) } };
const context = { params: Promise.resolve({ path: ['messages'] }) };
const createRequest = (body: object = { recipient_id: recipient.id, sender_id: sender.id, text: 'Mensagem de teste', idempotency_key: 'typing-idem-key-001' }) => new Request('https://hotnumber.test/api/v1/messages', {
  method: 'POST',
  headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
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
    stored = { id: 'message-1', status: 'queued', ...data, sender, recipient, media: data.mediaId ? { ...media, id: data.mediaId } : null };
    return stored;
  });
  mocks.messageUpdateMany.mockResolvedValue({ count: 1 });
  mocks.messageUpdate.mockImplementation(async ({ data }: any) => Object.assign(stored, data));
  mocks.messageCount.mockResolvedValue(0);
  mocks.recipientFindUnique.mockResolvedValue(recipient);
  mocks.recipientUpdate.mockResolvedValue({});
  mocks.senderFindUnique.mockResolvedValue(sender);
  mocks.senderUpdate.mockResolvedValue({});
  mocks.mediaFindFirst.mockResolvedValue(media);
  mocks.optOutFindUnique.mockResolvedValue(null);
  mocks.auditCreate.mockResolvedValue({});
  mocks.calculateTypingSeconds.mockReturnValue(3);
  mocks.deliver.mockResolvedValue({ key: { id: 'provider-1' } });
});

const media = { id: 'media-1', apiKeyId: 'key-1', storageKey: 'key-1/media-1', mediaType: 'image', mimeType: 'image/png', byteSize: BigInt(128), originalName: 'welcome.png', durationSeconds: null, status: 'ready', deletedAt: null };

describe('API Muse typing/idempotência', () => {
  it('usa o tempo proporcional e não repete typing nem envio para a mesma idempotency_key', async () => {
    const first = await POST(createRequest(), context as any);
    const duplicate = await POST(createRequest(), context as any);

    expect(first.status).toBe(202);
    expect(duplicate.status).toBe(200);
    expect(mocks.messageCreate).toHaveBeenCalledOnce();
    expect(mocks.deliver).toHaveBeenCalledOnce();
    expect(mocks.messageCreate.mock.calls[0][0].data.typingDelayMs).toBe(3_000);
    expect(mocks.deliver).toHaveBeenCalledOnce();
  });

  it('permite a Muse desligar o typing nesta mensagem', async () => {
    const request = new Request('https://hotnumber.test/api/v1/messages', {
      method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ recipient_id: recipient.id, sender_id: sender.id, text: 'Sem typing', typing: false, idempotency_key: 'typing-disabled-001' }),
    }) as any;
    const response = await POST(request, context as any);
    expect(response.status).toBe(202);
    expect(mocks.messageCreate.mock.calls[0][0].data.typingDelayMs).toBe(0);
    expect(mocks.deliver).toHaveBeenCalledOnce();
  });

  it('salva imagem com legenda usando media_id', async () => {
    mocks.mediaFindFirst.mockResolvedValue({ ...media, mediaType: 'image' });
    const response = await POST(createRequest({ recipient_id: recipient.id, sender_id: sender.id, media_id: media.id, caption: 'Imagem teste', idempotency_key: 'image-caption-idem-01' }), context as any);
    expect(response.status).toBe(202);
    expect(mocks.messageCreate.mock.calls[0][0].data).toMatchObject({ mediaId: media.id, mediaType: 'image', caption: 'Imagem teste', text: '', voiceNote: false });
    expect(mocks.deliver).toHaveBeenCalledOnce();
  });

  it('salva vídeo com text como legenda quando caption não veio', async () => {
    mocks.mediaFindFirst.mockResolvedValue({ ...media, mediaType: 'video', mimeType: 'video/mp4' });
    const response = await POST(createRequest({ recipient_id: recipient.id, sender_id: sender.id, media_id: media.id, text: 'Vídeo teste', idempotency_key: 'video-caption-idem-01' }), context as any);
    expect(response.status).toBe(202);
    expect(mocks.messageCreate.mock.calls[0][0].data).toMatchObject({ mediaType: 'video', caption: 'Vídeo teste' });
  });

  it('usa recording proporcional à duração para áudio de voz e permite áudio comum', async () => {
    mocks.mediaFindFirst.mockResolvedValue({ ...media, mediaType: 'audio', mimeType: 'audio/ogg', durationSeconds: 6.4 });
    const voice = await POST(createRequest({ recipient_id: recipient.id, sender_id: sender.id, media_id: media.id, idempotency_key: 'voice-note-idem-01' }), context as any);
    expect(voice.status).toBe(202);
    expect(mocks.messageCreate.mock.calls[0][0].data).toMatchObject({ mediaType: 'audio', voiceNote: true, typingDelayMs: 7_000 });
    mocks.messageFindUnique.mockResolvedValueOnce(null);
    mocks.messageCreate.mockImplementationOnce(async ({ data }: any) => { stored = { id: 'message-2', status: 'queued', ...data, sender, recipient, media: { ...media, mediaType: 'audio', mimeType: 'audio/mpeg' } }; return stored; });
    mocks.mediaFindFirst.mockResolvedValue({ ...media, mediaType: 'audio', mimeType: 'audio/mpeg' });
    const common = await POST(createRequest({ recipient_id: recipient.id, sender_id: sender.id, media_id: media.id, voice_note: false, idempotency_key: 'audio-file-idem-01' }), context as any);
    expect(common.status).toBe(202);
    expect(mocks.messageCreate.mock.calls[1][0].data.voiceNote).toBe(false);
  });

  it('recusa mídia inexistente, áudio com texto e remetente desconectado', async () => {
    mocks.mediaFindFirst.mockResolvedValue(null);
    const missing = await POST(createRequest({ recipient_id: recipient.id, sender_id: sender.id, media_id: 'missing', idempotency_key: 'missing-media-idem' }), context as any);
    expect(missing.status).toBe(404);
    mocks.mediaFindFirst.mockResolvedValue({ ...media, mediaType: 'audio', mimeType: 'audio/ogg' });
    const audioText = await POST(createRequest({ recipient_id: recipient.id, sender_id: sender.id, media_id: media.id, text: 'caption?', idempotency_key: 'audio-text-idem-1' }), context as any);
    expect(audioText.status).toBe(400);
    mocks.senderFindUnique.mockResolvedValue({ ...sender, status: 'desconectado' });
    const disconnected = await POST(createRequest({ recipient_id: recipient.id, sender_id: sender.id, media_id: media.id, idempotency_key: 'sender-offline-idem' }), context as any);
    expect(disconnected.status).toBe(409);
  });
});
