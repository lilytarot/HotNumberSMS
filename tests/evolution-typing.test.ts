import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateTypingSeconds, sendEvolutionTextWithTyping } from '../src/lib/evolution';

const originalFetch = globalThis.fetch;
const originalUrl = process.env.EVOLUTION_API_URL;
const originalKey = process.env.EVOLUTION_API_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.EVOLUTION_API_URL;
  else process.env.EVOLUTION_API_URL = originalUrl;
  if (originalKey === undefined) delete process.env.EVOLUTION_API_KEY;
  else process.env.EVOLUTION_API_KEY = originalKey;
  vi.restoreAllMocks();
});

function mockFetch(responses: Response[]) {
  const calls: Array<{ url: string; body?: Record<string, unknown> }> = [];
  globalThis.fetch = vi.fn(async (input, init) => {
    calls.push({ url: String(input), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    return responses.shift() || new Response('{}', { status: 200 });
  }) as typeof fetch;
  return calls;
}

describe('typing Evolution', () => {
  it('calcula um segundo a cada 40 caracteres, com mínimo e máximo', () => {
    expect(calculateTypingSeconds('a')).toBe(2);
    expect(calculateTypingSeconds('a'.repeat(80))).toBe(2);
    expect(calculateTypingSeconds('a'.repeat(81))).toBe(3);
    expect(calculateTypingSeconds('a'.repeat(500))).toBe(8);
    expect(calculateTypingSeconds('a'.repeat(500), 4)).toBe(4);
  });

  it('chama composing na rota Evolution 2.4.0 antes do envio de texto', async () => {
    process.env.EVOLUTION_API_URL = 'https://evolution.test'; process.env.EVOLUTION_API_KEY = 'test-key';
    const calls = mockFetch([new Response('{"presence":"composing"}', { status: 201 }), new Response('{"key":{"id":"msg-1"}}', { status: 201 })]);
    await sendEvolutionTextWithTyping('instance one', '+5511999999999', 'Teste', 2_000);
    expect(calls.map(call => call.url)).toEqual([
      'https://evolution.test/chat/sendPresence/instance%20one',
      'https://evolution.test/message/sendText/instance%20one',
    ]);
    expect(calls[0].body).toEqual({ number: '5511999999999', presence: 'composing', delay: 2_000 });
  });

  it('não chama presença quando typing está desligado', async () => {
    process.env.EVOLUTION_API_URL = 'https://evolution.test'; process.env.EVOLUTION_API_KEY = 'test-key';
    const calls = mockFetch([new Response('{"key":{"id":"msg-1"}}', { status: 201 })]);
    await sendEvolutionTextWithTyping('instance', '+5511999999999', 'Teste', 0);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain('/message/sendText/');
  });

  it('envia o texto mesmo se a presença falhar', async () => {
    process.env.EVOLUTION_API_URL = 'https://evolution.test'; process.env.EVOLUTION_API_KEY = 'test-key';
    const calls = mockFetch([new Response('{"message":"failed"}', { status: 500 }), new Response('{"key":{"id":"msg-1"}}', { status: 201 })]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(sendEvolutionTextWithTyping('instance', '+5511999999999', 'Teste', 2_000)).resolves.toEqual({ key: { id: 'msg-1' } });
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toContain('/message/sendText/');
    expect(warn).toHaveBeenCalledOnce();
  });
});
