import { MEDIA_MAX_BYTES } from '@/lib/media-validation';

export type MediaStorageFailure = 'missing_environment' | 'invalid_url' | 'credentials_rejected' | 'bucket_missing' | 'bucket_not_private' | 'network_error' | 'timeout' | 'provider_rejected' | 'object_missing' | 'unknown';

export class MediaStorageError extends Error {
  constructor(readonly category: MediaStorageFailure = 'unknown', readonly operation = 'storage', readonly status?: number) {
    super('O armazenamento privado de mídias está indisponível.');
    this.name = 'MediaStorageError';
  }
}

function keyKind(key: string) {
  if (key.startsWith('sb_secret_')) return 'secret';
  if (key.startsWith('eyJ')) return 'legacy_service_role';
  return 'unrecognized';
}

function config() {
  const origin = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.SUPABASE_MEDIA_BUCKET?.trim() || 'muse-media-private';
  if (!origin || !serviceKey) throw new MediaStorageError('missing_environment', 'configuration');
  const kind = keyKind(serviceKey);
  if (kind === 'unrecognized') throw new MediaStorageError('credentials_rejected', 'configuration');
  let parsed: URL;
  try { parsed = new URL(origin); } catch { throw new MediaStorageError('invalid_url', 'configuration'); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) throw new MediaStorageError('invalid_url', 'configuration');
  return { origin, serviceKey, bucket, keyKind: kind, projectHost: parsed.hostname };
}

function objectPath(path: string) { return path.split('/').map(encodeURIComponent).join('/'); }
function bucketPath(bucket: string) { return encodeURIComponent(bucket); }
function signedUrl(origin: string, value: string) {
  if (/^https?:\/\//i.test(value)) return new URL(value).toString();
  const normalized = value.startsWith('/storage/v1/') ? value : value.startsWith('/') ? `/storage/v1${value}` : `/storage/v1/${value}`;
  return new URL(normalized, origin).toString();
}

function classifyResponse(response: Response, operation: string, body: any): MediaStorageFailure {
  const providerCode = String(body?.statusCode || body?.code || '').toLowerCase();
  const providerMessage = String(body?.message || body?.error || '').toLowerCase();
  if (response.status === 401 || response.status === 403 || providerCode.includes('invalidjwt') || providerMessage.includes('jws') || providerMessage.includes('invalid api key')) return 'credentials_rejected';
  if ((response.status === 404 || providerCode === '404') && operation === 'bucket_lookup') return 'bucket_missing';
  if (/bucket.*not found|bucket.*does not exist/.test(providerMessage)) return 'bucket_missing';
  if (response.status === 404 && operation.startsWith('object_')) return 'object_missing';
  return 'provider_rejected';
}

async function providerError(response: Response, operation: string): Promise<MediaStorageError> {
  const body = await response.clone().json().catch(() => null);
  const category = classifyResponse(response, operation, body);
  const providerCode = String(body?.statusCode || body?.code || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 48) || undefined;
  console.error('muse_media_storage_provider_error', { operation, category, status: response.status, providerCode });
  return new MediaStorageError(category, operation, response.status);
}

async function storageRequest(operation: string, path: string, init: RequestInit = {}) {
  const { origin, serviceKey, keyKind: kind } = config();
  const headers = new Headers(init.headers);
  headers.set('apikey', serviceKey);
  headers.set('Accept', 'application/json');
  if (kind === 'legacy_service_role') headers.set('Authorization', `Bearer ${serviceKey}`);
  if (init.body && !(init.body instanceof Uint8Array) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  try {
    return await fetch(`${origin}/storage/v1${path}`, {
      ...init,
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    const category = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError') ? 'timeout' : 'network_error';
    console.error('muse_media_storage_transport_error', { operation, category });
    throw new MediaStorageError(category, operation);
  }
}

export async function ensurePrivateMediaBucket() {
  const { bucket } = config();
  const existing = await storageRequest('bucket_lookup', `/bucket/${bucketPath(bucket)}`);
  if (existing.ok) {
    const details = await existing.clone().json().catch(() => null);
    if (details?.public === true) {
      console.error('muse_media_storage_bucket_public', { bucket });
      throw new MediaStorageError('bucket_not_private', 'bucket_lookup', existing.status);
    }
    return;
  }
  if (!existing.ok) {
    const details = await existing.clone().json().catch(() => null);
    if (classifyResponse(existing, 'bucket_lookup', details) !== 'bucket_missing') throw await providerError(existing, 'bucket_lookup');
  }
  const created = await storageRequest('bucket_create', '/bucket', {
    method: 'POST',
    body: JSON.stringify({ id: bucket, name: bucket, public: false, fileSizeLimit: MEDIA_MAX_BYTES, allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav'] }),
  });
  if (!created.ok && created.status !== 409) throw await providerError(created, 'bucket_create');
}

export async function diagnosePrivateMediaStorage() {
  const { bucket, projectHost, keyKind: kind } = config();
  await ensurePrivateMediaBucket();
  return { project_host: projectHost, bucket, bucket_private: true, credential_kind: kind, status: 'ready' as const };
}

export async function uploadPrivateMedia(path: string, bytes: Uint8Array, mimeType: string) {
  await ensurePrivateMediaBucket();
  const { bucket } = config();
  const response = await storageRequest('object_upload', `/object/${bucketPath(bucket)}/${objectPath(path)}`, {
    method: 'POST',
    body: bytes.slice().buffer as ArrayBuffer,
    headers: { 'Content-Type': mimeType, 'x-upsert': 'false' },
  });
  if (!response.ok) throw await providerError(response, 'object_upload');
}

export async function createPrivateUploadUrl(path: string, mimeType: string) {
  await ensurePrivateMediaBucket();
  const { bucket, origin } = config();
  const response = await storageRequest('signed_upload_create', `/object/upload/sign/${bucketPath(bucket)}/${objectPath(path)}`, {
    method: 'POST',
    headers: { 'x-upsert': 'false' },
    body: JSON.stringify({ contentType: mimeType }),
  });
  const data = await response.clone().json().catch(() => null);
  const signedPath = data?.url || data?.signedURL || data?.signedUrl;
  if (!response.ok) throw await providerError(response, 'signed_upload_create');
  if (typeof signedPath !== 'string' || typeof data?.token !== 'string') {
    console.error('muse_media_storage_malformed_signed_upload_response', { operation: 'signed_upload_create', hasUrl: typeof signedPath === 'string', hasToken: typeof data?.token === 'string' });
    throw new MediaStorageError('provider_rejected', 'signed_upload_create', response.status);
  }
  const upload = new URL(signedUrl(origin, signedPath));
  if (!upload.searchParams.has('token')) upload.searchParams.set('token', data.token);
  return { url: upload.toString(), token: data.token };
}

export async function readPrivateMedia(path: string) {
  const { bucket } = config();
  const response = await storageRequest('object_read', `/object/authenticated/${bucketPath(bucket)}/${objectPath(path)}`);
  if (!response.ok) throw await providerError(response, 'object_read');
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MEDIA_MAX_BYTES) throw new MediaStorageError('provider_rejected', 'object_read', response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MEDIA_MAX_BYTES) throw new MediaStorageError('provider_rejected', 'object_read', response.status);
  return bytes;
}

export async function createPrivatePreviewUrl(path: string) {
  const { bucket, origin } = config();
  const response = await storageRequest('signed_preview_create', `/object/sign/${bucketPath(bucket)}/${objectPath(path)}`, {
    method: 'POST',
    body: JSON.stringify({ expiresIn: 300 }),
  });
  const data = await response.clone().json().catch(() => null);
  const url = data?.signedURL || data?.signedUrl;
  if (!response.ok) throw await providerError(response, 'signed_preview_create');
  if (typeof url !== 'string') throw new MediaStorageError('provider_rejected', 'signed_preview_create', response.status);
  return signedUrl(origin, url);
}

export async function deletePrivateMedia(path: string) {
  const { bucket } = config();
  const response = await storageRequest('object_delete', `/object/${bucketPath(bucket)}`, {
    method: 'DELETE',
    body: JSON.stringify({ prefixes: [path] }),
  });
  if (!response.ok) throw await providerError(response, 'object_delete');
}
