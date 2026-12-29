import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ keyFindFirst: vi.fn(), keyUpdate: vi.fn(), apiRate: vi.fn(), mediaRate: vi.fn(), aggregate: vi.fn(), create: vi.fn(), update: vi.fn(), upload: vi.fn(), createSigned: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: {
  museApiKey: { findFirst: mocks.keyFindFirst, update: mocks.keyUpdate },
  museApiRateLimit: { upsert: mocks.apiRate },
  museMediaRateLimit: { upsert: mocks.mediaRate },
  museMedia: { aggregate: mocks.aggregate, create: mocks.create, update: mocks.update },
} }));
vi.mock('@/lib/media-storage', () => ({ uploadPrivateMedia: mocks.upload, createPrivateUploadUrl: mocks.createSigned }));

import { POST } from '../src/app/api/v1/media/route';

const apiKey = 'hnm_abcdefghijklmnopqrstuvwxyz1234567890';
const reqForFile = (bytes: Uint8Array, filename = 'upload.bin') => {
  const form = new FormData();
  form.set('file', new File([Uint8Array.from(bytes).buffer as ArrayBuffer], filename, { type: 'application/octet-stream' }));
  return { headers: new Headers({ authorization: `Bearer ${apiKey}`, 'content-type': 'multipart/form-data' }), formData: async () => form } as any;
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.keyFindFirst.mockResolvedValue({ id: 'key-1' });
  mocks.keyUpdate.mockResolvedValue({});
  mocks.apiRate.mockResolvedValue({ count: 1 });
  mocks.mediaRate.mockResolvedValue({ count: 1 });
  mocks.aggregate.mockResolvedValue({ _sum: { byteSize: BigInt(0) } });
  mocks.create.mockImplementation(async ({ data }: any) => ({ ...data, createdAt: new Date() }));
  mocks.upload.mockResolvedValue(undefined);
});

describe('POST /api/v1/media', () => {
  it.each([
    ['image', Uint8Array.from([0xff, 0xd8, 0xff, 0])],
    ['video', Buffer.from('0000ftypisom0000')],
    ['audio', Buffer.from('OggS0000OpusHead')],
  ])('recebe upload válido de %s e grava metadados privados', async (_type, bytes) => {
    const response = await POST(reqForFile(bytes));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.media_id).toBeDefined();
    expect(body.status).toBe('ready');
    expect(mocks.upload).toHaveBeenCalledOnce();
    expect(mocks.create.mock.calls[0][0].data.mediaType).toBe(_type);
  });

  it('recusa tipo proibido e arquivo maior que 16 MB', async () => {
    const unsupported = await POST(reqForFile(Buffer.from('<svg>payload</svg>')));
    expect(unsupported.status).toBe(400);
    const oversized = await POST(reqForFile(new Uint8Array(16 * 1024 * 1024 + 1)));
    expect(oversized.status).toBe(413);
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('prepara upload assinado, reservado à chave da Muse', async () => {
    mocks.createSigned.mockResolvedValue({ url: 'https://storage.test/signed', token: 'one-time-token' });
    const request = { headers: new Headers({ authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }), json: async () => ({ filename: 'clip.mp4', mimetype: 'video/mp4', size: 6000000 }) } as any;
    const response = await POST(request);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ upload_url: 'https://storage.test/signed', upload_method: 'PUT', status: 'uploading' });
    expect(mocks.createSigned).toHaveBeenCalledOnce();
  });
});
