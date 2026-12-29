import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendEvolutionMedia, sendEvolutionPresence, sendEvolutionVoiceNote } from '../src/lib/evolution';

const originalFetch = globalThis.fetch;
const originalUrl = process.env.EVOLUTION_API_URL;
const originalKey = process.env.EVOLUTION_API_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.EVOLUTION_API_URL; else process.env.EVOLUTION_API_URL = originalUrl;
  if (originalKey === undefined) delete process.env.EVOLUTION_API_KEY; else process.env.EVOLUTION_API_KEY = originalKey;
  vi.restoreAllMocks();
});

function setFetch() {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = vi.fn(async (input, init) => { calls.push({ url: String(input), init }); return new Response('{"key":{"id":"msg-test"}}', { status: 201 }); }) as typeof fetch;
  return calls;
}

describe('Evolution API 2.4.0 media endpoints', () => {
  it('sends image/video/audio as multipart sendMedia with the caption fields', async () => {
    process.env.EVOLUTION_API_URL = 'https://evolution.test'; process.env.EVOLUTION_API_KEY = 'test-key';
    const calls = setFetch();
    await sendEvolutionMedia('muse', '+5511999999999', new Uint8Array([1, 2, 3]), 'image/png', 'image', 'teste.png', 'Legenda');
    expect(calls[0].url).toBe('https://evolution.test/message/sendMedia/muse');
    expect(calls[0].init?.body).toBeInstanceOf(FormData);
    const form = calls[0].init?.body as FormData;
    expect(form.get('number')).toBe('5511999999999');
    expect(form.get('mediatype')).toBe('image');
    expect(form.get('caption')).toBe('Legenda');
    expect((calls[0].init?.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });

  it('uses recording presence before the WhatsApp voice-note endpoint', async () => {
    process.env.EVOLUTION_API_URL = 'https://evolution.test'; process.env.EVOLUTION_API_KEY = 'test-key';
    const calls = setFetch();
    await sendEvolutionPresence('muse', '+5511999999999', 3_000, 'recording');
    await sendEvolutionVoiceNote('muse', '+5511999999999', new Uint8Array([0x4f, 0x67, 0x67, 0x53]));
    expect(calls.map(call => call.url)).toEqual(['https://evolution.test/chat/sendPresence/muse', 'https://evolution.test/message/sendWhatsAppAudio/muse']);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ number: '5511999999999', presence: 'recording', delay: 3_000 });
    expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({ number: '5511999999999', encoding: false });
  });
});
