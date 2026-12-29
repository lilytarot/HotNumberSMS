import { MEDIA_MAX_BYTES } from '@/lib/media-validation';

export class MediaStorageError extends Error {
  constructor(message = 'O armazenamento privado de mídias está indisponível.') { super(message); this.name = 'MediaStorageError'; }
}

function config() {
  const origin = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.SUPABASE_MEDIA_BUCKET?.trim() || 'muse-media-private';
  if (!origin || !serviceKey) throw new MediaStorageError('Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no servidor para ativar o armazenamento de mídias.');
  let parsed: URL;
  try { parsed = new URL(origin); } catch { throw new MediaStorageError('SUPABASE_URL não é uma URL válida.'); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new MediaStorageError('SUPABASE_URL não é uma origem HTTP(S) válida.');
  return { origin, serviceKey, bucket };
}

function objectPath(path: string) { return path.split('/').map(encodeURIComponent).join('/'); }
function bucketPath(bucket: string) { return encodeURIComponent(bucket); }
function signedUrl(origin: string, value: string) {
  if (/^https?:\/\//i.test(value)) return new URL(value).toString();
  const normalized = value.startsWith('/storage/v1/') ? value : value.startsWith('/') ? `/storage/v1${value}` : `/storage/v1/${value}`;
  return new URL(normalized, origin).toString();
}

async function storageRequest(path: string, init: RequestInit = {}) {
  const { origin, serviceKey } = config();
  try {
    const response = await fetch(`${origin}/storage/v1${path}`, {
      ...init,
      headers: { apikey: serviceKey, ...(serviceKey.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${serviceKey}` }), Accept: 'application/json', ...(init.body && !(init.body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    return response;
  } catch {
    throw new MediaStorageError();
  }
}

export async function ensurePrivateMediaBucket() {
  const { bucket } = config();
  const existing = await storageRequest(`/bucket/${bucketPath(bucket)}`);
  if (existing.ok) return;
  if (existing.status !== 404) throw new MediaStorageError();
  const created = await storageRequest('/bucket', {
    method: 'POST',
    body: JSON.stringify({ id: bucket, name: bucket, public: false, fileSizeLimit: MEDIA_MAX_BYTES, allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav'] }),
  });
  if (!created.ok && created.status !== 409) throw new MediaStorageError();
}

export async function uploadPrivateMedia(path: string, bytes: Uint8Array, mimeType: string) {
  await ensurePrivateMediaBucket();
  const { bucket } = config();
  const response = await storageRequest(`/object/${bucketPath(bucket)}/${objectPath(path)}`, {
    method: 'POST',
    body: bytes.slice().buffer as ArrayBuffer,
    headers: { 'Content-Type': mimeType, 'x-upsert': 'false' },
  });
  if (!response.ok) throw new MediaStorageError();
}

export async function createPrivateUploadUrl(path: string, mimeType: string) {
  await ensurePrivateMediaBucket();
  const { bucket, origin } = config();
  const response = await storageRequest(`/object/upload/sign/${bucketPath(bucket)}/${objectPath(path)}`, {
    method: 'POST',
    headers: { 'x-upsert': 'false' },
    body: JSON.stringify({ contentType: mimeType }),
  });
  const data = await response.json().catch(() => null);
  const signedPath = data?.url || data?.signedURL || data?.signedUrl;
  if (!response.ok || typeof signedPath !== 'string' || typeof data?.token !== 'string') throw new MediaStorageError();
  const upload = new URL(signedUrl(origin, signedPath));
  if (!upload.searchParams.has('token')) upload.searchParams.set('token', data.token);
  return { url: upload.toString(), token: data.token };
}

export async function readPrivateMedia(path: string) {
  const { bucket } = config();
  const response = await storageRequest(`/object/authenticated/${bucketPath(bucket)}/${objectPath(path)}`);
  if (!response.ok) throw new MediaStorageError('O arquivo de mídia não está disponível no armazenamento privado.');
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MEDIA_MAX_BYTES) throw new MediaStorageError('O arquivo armazenado excede o limite de 16 MB.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MEDIA_MAX_BYTES) throw new MediaStorageError('O arquivo armazenado excede o limite de 16 MB.');
  return bytes;
}

export async function createPrivatePreviewUrl(path: string) {
  const { bucket, origin } = config();
  const response = await storageRequest(`/object/sign/${bucketPath(bucket)}/${objectPath(path)}`, {
    method: 'POST',
    body: JSON.stringify({ expiresIn: 300 }),
  });
  const data = await response.json().catch(() => null);
  const url = data?.signedURL || data?.signedUrl;
  if (!response.ok || typeof url !== 'string') throw new MediaStorageError();
  return signedUrl(origin, url);
}

export async function deletePrivateMedia(path: string) {
  const { bucket } = config();
  const response = await storageRequest(`/object/${bucketPath(bucket)}`, {
    method: 'DELETE',
    body: JSON.stringify({ prefixes: [path] }),
  });
  if (!response.ok) throw new MediaStorageError();
}
