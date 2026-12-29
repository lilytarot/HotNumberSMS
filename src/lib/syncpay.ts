const API_BASE = 'https://api.syncpayments.com.br';
const API_V1 = `${API_BASE}/api/partner/v1`;
const API_V2 = `${API_BASE}/api/partner/v2`;

type CachedToken = { value: string; expiresAt: number };
let cachedToken: CachedToken | null = null;

export class SyncPayError extends Error {
  constructor(readonly code: string, message = 'Não foi possível processar o Pix agora.') {
    super(message);
    this.name = 'SyncPayError';
  }
}

export function isSyncPayConfigured() {
  return Boolean(process.env.SYNCPAY_CLIENT_ID?.trim() && process.env.SYNCPAY_CLIENT_SECRET?.trim());
}

async function getAccessToken(forceRefresh = false) {
  const clientId = process.env.SYNCPAY_CLIENT_ID?.trim();
  const clientSecret = process.env.SYNCPAY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new SyncPayError('notConfigured', 'O Pix ainda não está configurado.');
  if (!forceRefresh && cachedToken && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.value;

  let response: Response;
  try {
    response = await fetch(`${API_V1}/auth-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new SyncPayError('connection', 'Não foi possível conectar à SyncPay. Tente novamente.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || typeof data?.access_token !== 'string') {
    throw new SyncPayError(response.status === 401 ? 'credentials' : 'auth', response.status === 401 ? 'As credenciais SyncPay foram recusadas.' : 'A SyncPay não autorizou a solicitação.');
  }
  const lifetime = Number(data.expires_in) || 3600;
  cachedToken = { value: data.access_token, expiresAt: Date.now() + lifetime * 1000 };
  return cachedToken.value;
}

async function syncPayRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAccessToken(attempt > 0);
    let response: Response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new SyncPayError('connection', 'A SyncPay não respondeu. O estado da cobrança precisa ser conferido antes de tentar novamente.');
    }
    if (response.status === 401 && attempt === 0) {
      cachedToken = null;
      continue;
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof data?.action === 'string' ? data.action : typeof data?.error === 'string' ? data.error : `http_${response.status}`;
      const message = response.status === 422 && code === 'wait_for_approval'
        ? 'A conta SyncPay ainda precisa ser aprovada para receber pagamentos.'
        : response.status === 422
          ? 'A SyncPay recusou os dados desta cobrança. Confira os dados e tente novamente.'
          : response.status === 429
            ? 'A SyncPay recebeu muitas solicitações. Aguarde um pouco e tente novamente.'
            : 'A SyncPay não conseguiu criar ou consultar esta cobrança.';
      throw new SyncPayError(code, message);
    }
    return data as T;
  }
  throw new SyncPayError('auth', 'A sessão da SyncPay expirou. Tente novamente.');
}

export async function createSyncPayPix(input: { amountCents: number; name: string; cpf: string; email: string; phone: string; description: string }) {
  const data = await syncPayRequest<{ pix_code?: string; identifier?: string }>('/api/partner/v1/cash-in', {
    method: 'POST',
    body: JSON.stringify({
      amount: Number((input.amountCents / 100).toFixed(2)),
      description: input.description,
      client: { name: input.name, document: input.cpf, email: input.email, phone: input.phone },
    }),
  });
  if (typeof data.pix_code !== 'string' || typeof data.identifier !== 'string') {
    throw new SyncPayError('invalidResponse', 'A SyncPay retornou uma cobrança incompleta.');
  }
  return { pixCode: data.pix_code, identifier: data.identifier };
}

export async function getSyncPayTransaction(identifier: string) {
  return syncPayRequest<{ data?: { transaction?: { reference_id?: string; status?: string; payment_method?: string; amount?: number } } }>(
    `/api/partner/v2/transactions/${encodeURIComponent(identifier)}`,
  );
}
