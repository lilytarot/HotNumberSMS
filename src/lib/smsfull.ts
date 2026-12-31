const BASE_URL = 'https://core.smsfullbot.com/api/v1';

export class SmsFullError extends Error {
  constructor(readonly code: string, message: string, readonly details?: unknown) {
    super(message);
    this.name = 'SmsFullError';
  }
}

export async function smsfull<T = any>(path: string, init: RequestInit & { next?: { revalidate?: number } } = {}): Promise<T> {
  const key = process.env.SMSFULL_API_KEY?.trim();
  if (!key) throw new SmsFullError('notConfigured', 'Integração indisponível');
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(12_000),
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
    cache: init.cache || 'no-store',
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof body?.error?.code === 'string' ? body.error.code : 'providerError';
    throw new SmsFullError(code, 'Falha na solicitação ao serviço de números', body?.error?.details);
  }
  return body as T;
}
