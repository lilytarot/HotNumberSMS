import { createHash, randomUUID } from 'node:crypto';
import { parseBuffer } from 'music-metadata';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { MEDIA_ACCOUNT_QUOTA_BYTES, MEDIA_MAX_BYTES, MEDIA_UPLOADS_PER_MINUTE, detectMediaType, safeOriginalName } from '@/lib/media-validation';
import { createPrivateUploadUrl, MediaStorageError, uploadPrivateMedia } from '@/lib/media-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const fail = (code: string, message: string, status = 400) => NextResponse.json({ error: { code, message } }, { status });
const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/ogg', 'audio/ogg; codecs=opus', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav']);

async function authenticate(req: NextRequest) {
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(hnm_[A-Za-z0-9_-]{32,})$/)?.[1];
  if (!token) return null;
  const keyHash = createHash('sha256').update(token).digest('hex');
  const key = await prisma.museApiKey.findFirst({ where: { keyHash, revokedAt: null }, select: { id: true } });
  if (!key) return null;
  const start = new Date(); start.setUTCSeconds(0, 0);
  const rate = await prisma.museApiRateLimit.upsert({ where: { apiKeyId_windowAt: { apiKeyId: key.id, windowAt: start } }, create: { apiKeyId: key.id, windowAt: start, count: 1 }, update: { count: { increment: 1 } }, select: { count: true } });
  await prisma.museApiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  if (rate.count > 120) return 'rate-limited' as const;
  const mediaRate = await prisma.museMediaRateLimit.upsert({ where: { apiKeyId_windowAt: { apiKeyId: key.id, windowAt: start } }, create: { apiKeyId: key.id, windowAt: start, count: 1 }, update: { count: { increment: 1 } }, select: { count: true } });
  if (mediaRate.count > MEDIA_UPLOADS_PER_MINUTE) return 'media-rate-limited' as const;
  return key.id;
}

async function quotaRemaining(apiKeyId: string) {
  const agg = await prisma.museMedia.aggregate({ where: { apiKeyId, deletedAt: null, OR: [{ status: 'ready' }, { status: 'uploading', uploadExpiresAt: { gt: new Date() } }] }, _sum: { byteSize: true } });
  return MEDIA_ACCOUNT_QUOTA_BYTES - Number(agg._sum.byteSize || BigInt(0));
}

async function durationOf(bytes: Uint8Array, mime: string) {
  try { const parsed = await parseBuffer(Buffer.from(bytes), mime); return typeof parsed.format.duration === 'number' && Number.isFinite(parsed.format.duration) ? parsed.format.duration : null; } catch { return null; }
}

export async function POST(req: NextRequest) {
  let apiKeyId: string | null;
  try { const auth = await authenticate(req); if (auth === 'rate-limited') return fail('rate_limited', 'Limite de 120 chamadas por minuto excedido.', 429); if (auth === 'media-rate-limited') return fail('upload_rate_limited', 'Limite de 10 uploads por minuto excedido.', 429); if (!auth) return fail('unauthorized', 'Informe uma chave Muse válida.', 401); apiKeyId = auth; }
  catch { return fail('internal_error', 'Não foi possível validar a chave da API.', 503); }
  try {
    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const input = await req.json().catch(() => null);
      const name = typeof input?.filename === 'string' ? safeOriginalName(input.filename) : '';
      const size = Number(input?.size);
      const declaredMime = String(input?.mimetype || '').toLowerCase();
      if (!name || !Number.isInteger(size) || size < 1 || size > MEDIA_MAX_BYTES || !allowedMime.has(declaredMime)) return fail('invalid_media_metadata', 'Informe filename, mimetype permitido e tamanho de 1 byte a 16 MB.');
      if (size > await quotaRemaining(apiKeyId)) return fail('media_quota_exceeded', 'O armazenamento desta chave atingiu a cota de 100 MB.', 413);
      const id = randomUUID(); const storageKey = `${apiKeyId}/${id}`; const expires = new Date(Date.now() + 2 * 60 * 60_000);
      const placeholderType = declaredMime.startsWith('image/') ? 'image' : declaredMime.startsWith('video/') ? 'video' : 'audio';
      await prisma.museMedia.create({ data: { id, apiKeyId, storageKey, mediaType: placeholderType, mimeType: declaredMime, byteSize: BigInt(size), originalName: name, status: 'uploading', uploadExpiresAt: expires } });
      try {
        const signed = await createPrivateUploadUrl(storageKey, declaredMime);
        return NextResponse.json({ media_id: id, upload_url: signed.url, upload_method: 'PUT', upload_headers: { 'Content-Type': declaredMime }, upload_expires_at: expires.toISOString(), status: 'uploading' }, { status: 201 });
      } catch (error) { await prisma.museMedia.update({ where: { id }, data: { status: 'failed' } }); throw error; }
    }
    if (!contentType.includes('multipart/form-data')) return fail('invalid_content_type', 'Envie multipart/form-data com o arquivo no campo file ou JSON para obter upload_url.');
    const contentLength = Number(req.headers.get('content-length') || 0);
    if (contentLength > 4 * 1024 * 1024) return fail('use_signed_upload', 'Para arquivos acima de 4 MB, use o fluxo upload_url para enviar direto ao armazenamento privado.', 413);
    const form = await req.formData(); const file = form.get('file');
    if (!(file instanceof File)) return fail('file_required', 'O arquivo é obrigatório no campo file.');
    if (file.size < 1 || file.size > MEDIA_MAX_BYTES) return fail('file_too_large', 'O arquivo deve ter até 16 MB.', 413);
    if (file.size > await quotaRemaining(apiKeyId)) return fail('media_quota_exceeded', 'O armazenamento desta chave atingiu a cota de 100 MB.', 413);
    const bytes = new Uint8Array(await file.arrayBuffer()); const detected = detectMediaType(bytes);
    if (!detected) return fail('unsupported_media_type', 'Formato não reconhecido. Aceitos: JPG, PNG, WebP, MP4, OGG/Opus, MP3, M4A e WAV.');
    const duration = await durationOf(bytes, detected.mimeType); const id = randomUUID(); const storageKey = `${apiKeyId}/${id}`;
    await uploadPrivateMedia(storageKey, bytes, detected.mimeType);
    try {
      const media = await prisma.museMedia.create({ data: { id, apiKeyId, storageKey, mediaType: detected.mediaType, mimeType: detected.mimeType, byteSize: BigInt(bytes.byteLength), originalName: safeOriginalName(file.name), durationSeconds: duration, status: 'ready' } });
      return NextResponse.json({ media_id: media.id, media_type: media.mediaType, mimetype: media.mimeType, size: Number(media.byteSize), original_name: media.originalName, duration_seconds: media.durationSeconds, created_at: media.createdAt, status: media.status }, { status: 201 });
    } catch (error) { throw error; }
  } catch (error) {
    if (error instanceof MediaStorageError) {
      console.error('muse_media_upload_failed', { category: error.category, operation: error.operation, status: error.status });
    } else if (typeof error === 'object' && error && 'code' in error && (error.code === 'P2021' || error.code === 'P2022')) {
      console.error('muse_media_database_schema_missing', { prismaCode: error.code });
    } else {
      console.error('muse_media_upload_failed', { category: 'application_error', errorType: error instanceof Error ? error.name : 'unknown' });
    }
    return fail('media_storage_unavailable', 'O armazenamento privado de mídias está indisponível.', 503);
  }
}
