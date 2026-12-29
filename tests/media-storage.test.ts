import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadPrivateMedia } from '../src/lib/media-storage';

const originalFetch = globalThis.fetch;
const originalUrl = process.env.SUPABASE_URL;
const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = originalUrl;
  if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
  vi.restoreAllMocks();
});

describe('Supabase private storage credentials', () => {
  it('sends new sb_secret keys in apikey only, not as a JWT bearer token', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_example';
    const calls: RequestInit[] = [];
    globalThis.fetch = vi.fn(async (_input, init) => { calls.push(init || {}); return new Response('{}', { status: 200 }); }) as typeof fetch;
    await uploadPrivateMedia('key/media', new Uint8Array([1, 2]), 'image/png');
    expect(calls).toHaveLength(2);
    const headers = new Headers(calls[1].headers);
    expect(headers.get('apikey')).toBe('sb_secret_example');
    expect(headers.get('Authorization')).toBeNull();
  });

  it('continues to send legacy service_role JWT as apikey and bearer', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'eyJlegacy-service-role';
    const calls: RequestInit[] = [];
    globalThis.fetch = vi.fn(async (_input, init) => { calls.push(init || {}); return new Response('{}', { status: 200 }); }) as typeof fetch;
    await uploadPrivateMedia('key/media', new Uint8Array([1, 2]), 'image/png');
    const headers = new Headers(calls[1].headers);
    expect(headers.get('apikey')).toBe('eyJlegacy-service-role');
    expect(headers.get('Authorization')).toBe('Bearer eyJlegacy-service-role');
  });

  it('rejects an unrecognized key format before making a provider request', async () => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'unrecognized-key-format';
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;
    await expect(uploadPrivateMedia('key/media', new Uint8Array([1, 2]), 'image/png')).rejects.toMatchObject({ category: 'credentials_rejected', operation: 'configuration' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
