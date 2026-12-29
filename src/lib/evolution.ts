const DEFAULT_EVENTS = ['CONNECTION_UPDATE', 'MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'SEND_MESSAGE'];

export class EvolutionError extends Error {
  constructor(readonly code: string, message: string, readonly status?: number) {
    super(message);
    this.name = 'EvolutionError';
  }
}

export function isEvolutionConfigured() {
  return Boolean(process.env.EVOLUTION_API_URL?.trim() && process.env.EVOLUTION_API_KEY?.trim());
}

function apiBase() {
  const value = process.env.EVOLUTION_API_URL?.trim();
  if (!value) throw new EvolutionError('notConfigured', 'Configure EVOLUTION_API_URL no servidor.');
  let url: URL;
  try { url = new URL(value); } catch { throw new EvolutionError('invalidUrl', 'EVOLUTION_API_URL não é uma URL válida.'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new EvolutionError('invalidUrl', 'EVOLUTION_API_URL deve ser uma origem HTTP(S) sem credenciais ou parâmetros.');
  return value.replace(/\/+$/, '');
}

export async function evolutionRequest<T = any>(path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<T> {
  const key = process.env.EVOLUTION_API_KEY?.trim();
  if (!key) throw new EvolutionError('notConfigured', 'Configure EVOLUTION_API_KEY no servidor.');
  let response: Response;
  try {
    response = await fetch(`${apiBase()}${path}`, {
      ...init,
      headers: { apikey: key, Accept: 'application/json', 'User-Agent': 'HotNumberSMS/1.0 Evolution-Integration', ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new EvolutionError('offline', 'A Evolution API está indisponível. Confira o notebook e o Cloudflare Tunnel.', 503);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof body?.response?.message?.[0] === 'string' ? 'providerRejected' : `http_${response.status}`;
    throw new EvolutionError(code, 'A Evolution API recusou a solicitação.', response.status);
  }
  return body as T;
}

export function evolutionWebhookConfig() {
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim();
  if (!origin || !secret) throw new EvolutionError('notConfigured', 'Configure NEXT_PUBLIC_SITE_URL e EVOLUTION_WEBHOOK_SECRET.');
  return {
    enabled: true,
    url: `${origin.replace(/\/+$/, '')}/api/evolution/webhook`,
    byEvents: false,
    base64: false,
    events: DEFAULT_EVENTS,
    headers: { 'x-evolution-webhook-secret': secret },
  };
}

export async function createEvolutionInstance(providerName: string) {
  return evolutionRequest<any>('/instance/create', {
    method: 'POST',
    body: JSON.stringify({ instanceName: providerName, qrcode: true, integration: 'WHATSAPP-BAILEYS', webhook: evolutionWebhookConfig() }),
  });
}

export async function fetchEvolutionInstances() {
  return evolutionRequest<any[]>('/instance/fetchInstances');
}

export async function configureEvolutionWebhook(providerName: string) {
  const webhook = evolutionWebhookConfig();
  return evolutionRequest(`/webhook/set/${encodeURIComponent(providerName)}`, { method: 'POST', body: JSON.stringify({ webhook }) });
}

export async function connectEvolutionInstance(providerName: string) {
  return evolutionRequest<any>(`/instance/connect/${encodeURIComponent(providerName)}`);
}

export async function evolutionConnectionState(providerName: string) {
  return evolutionRequest<any>(`/instance/connectionState/${encodeURIComponent(providerName)}`);
}

export async function logoutEvolutionInstance(providerName: string) {
  return evolutionRequest<any>(`/instance/logout/${encodeURIComponent(providerName)}`, { method: 'DELETE' });
}

export async function deleteEvolutionInstance(providerName: string) {
  return evolutionRequest<any>(`/instance/delete/${encodeURIComponent(providerName)}`, { method: 'DELETE' });
}

export async function sendEvolutionText(providerName: string, phoneE164: string, text: string) {
  return evolutionRequest<any>(`/message/sendText/${encodeURIComponent(providerName)}`, {
    method: 'POST',
    body: JSON.stringify({ number: phoneE164.replace(/\D/g, ''), text }),
  });
}

export function calculateTypingSeconds(text: string, maxSeconds = 8) {
  const safeMaximum = Math.min(10, Math.max(2, Math.floor(maxSeconds)));
  return Math.min(safeMaximum, Math.max(2, Math.ceil(text.length / 40)));
}

export async function sendEvolutionPresence(providerName: string, phoneE164: string, delayMs: number, presence: 'composing' | 'recording' = 'composing') {
  if (!Number.isInteger(delayMs) || delayMs < 1 || delayMs > 10_000) {
    throw new EvolutionError('invalidPresenceDelay', 'O tempo de digitação deve ser entre 1 e 10 segundos.');
  }
  return evolutionRequest(`/chat/sendPresence/${encodeURIComponent(providerName)}`, {
    method: 'POST',
    body: JSON.stringify({ number: phoneE164.replace(/\D/g, ''), presence, delay: delayMs }),
  }, Math.min(12_000, delayMs + 2_000));
}

export async function sendEvolutionMedia(providerName: string, phoneE164: string, bytes: Uint8Array, mimeType: string, mediaType: 'image' | 'video' | 'audio', fileName: string, caption?: string | null) {
  const form = new FormData();
  form.set('number', phoneE164.replace(/\D/g, ''));
  form.set('mediatype', mediaType);
  form.set('mimetype', mimeType);
  form.set('fileName', fileName);
  if (caption) form.set('caption', caption);
  form.set('file', new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeType }), fileName);
  return evolutionRequest<any>(`/message/sendMedia/${encodeURIComponent(providerName)}`, { method: 'POST', body: form }, 60_000);
}

export async function sendEvolutionVoiceNote(providerName: string, phoneE164: string, bytes: Uint8Array) {
  return evolutionRequest<any>(`/message/sendWhatsAppAudio/${encodeURIComponent(providerName)}`, {
    method: 'POST',
    body: JSON.stringify({ number: phoneE164.replace(/\D/g, ''), audio: Buffer.from(bytes).toString('base64'), encoding: false }),
  }, 60_000);
}

export async function sendEvolutionTextWithTyping(providerName: string, phoneE164: string, text: string, typingDelayMs: number) {
  if (typingDelayMs > 0) {
    try {
      await sendEvolutionPresence(providerName, phoneE164, typingDelayMs);
    } catch (error) {
      console.warn('Evolution composing presence failed; continuing with text delivery.', {
        instance: providerName,
        code: error instanceof EvolutionError ? error.code : 'unknown',
        status: error instanceof EvolutionError ? error.status : undefined,
      });
    }
  }
  return sendEvolutionText(providerName, phoneE164, text);
}
