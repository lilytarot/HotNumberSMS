import { createHash } from 'node:crypto';
import { parseBuffer } from 'music-metadata';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { MEDIA_MAX_BYTES, detectMediaType } from '@/lib/media-validation';
import { deletePrivateMedia, readPrivateMedia } from '@/lib/media-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
const fail = (code: string, message: string, status = 400) => NextResponse.json({ error: { code, message } }, { status });

export async function POST(req: NextRequest, context: Context) {
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(hnm_[A-Za-z0-9_-]{32,})$/)?.[1];
  if (!token) return fail('unauthorized', 'Informe uma chave Muse válida.', 401);
  const keyHash = createHash('sha256').update(token).digest('hex');
  try {
    const key = await prisma.museApiKey.findFirst({ where: { keyHash, revokedAt: null }, select: { id: true } });
    if (!key) return fail('unauthorized', 'Chave Muse inválida ou revogada.', 401);
    const { id } = await context.params;
    const media = await prisma.museMedia.findFirst({ where: { id, apiKeyId: key.id, status: 'uploading', deletedAt: null } });
    if (!media || !media.storageKey) return fail('media_not_found', 'Upload pendente não encontrado para esta chave.', 404);
    if (!media.uploadExpiresAt || media.uploadExpiresAt <= new Date()) {
      await prisma.museMedia.update({ where: { id }, data: { status: 'failed' } });
      try { await deletePrivateMedia(media.storageKey); } catch { /* A expiração continua sendo aplicada mesmo se a limpeza falhar. */ }
      return fail('upload_expired', 'O upload expirou. Inicie um novo upload.', 410);
    }
    const bytes = await readPrivateMedia(media.storageKey);
    if (bytes.byteLength !== Number(media.byteSize) || bytes.byteLength > MEDIA_MAX_BYTES) {
      await prisma.museMedia.update({ where: { id }, data: { status: 'failed' } });
      try { await deletePrivateMedia(media.storageKey); } catch { /* Não expor detalhe do storage. */ }
      return fail('upload_size_mismatch', 'O tamanho enviado não corresponde ao informado no início do upload.', 422);
    }
    const detected = detectMediaType(bytes);
    if (!detected) {
      await prisma.museMedia.update({ where: { id }, data: { status: 'failed' } });
      try { await deletePrivateMedia(media.storageKey); } catch { /* Não expor detalhe do storage. */ }
      return fail('unsupported_media_type', 'Formato real do arquivo não aceito. Envie JPG, PNG, WebP, MP4, OGG/Opus, MP3, M4A ou WAV.', 415);
    }
    let duration: number | null = null;
    try { const metadata = await parseBuffer(Buffer.from(bytes), detected.mimeType); if (typeof metadata.format.duration === 'number' && Number.isFinite(metadata.format.duration)) duration = metadata.format.duration; } catch { /* Duração é metadado opcional. */ }
    const ready = await prisma.museMedia.update({ where: { id }, data: { mediaType: detected.mediaType, mimeType: detected.mimeType, durationSeconds: duration, status: 'ready', uploadExpiresAt: null } });
    return NextResponse.json({ media_id: ready.id, media_type: ready.mediaType, mimetype: ready.mimeType, size: Number(ready.byteSize), original_name: ready.originalName, duration_seconds: ready.durationSeconds, created_at: ready.createdAt, status: ready.status });
  } catch (error) {
    const message = error instanceof Error && error.name === 'MediaStorageError' ? error.message : 'Não foi possível finalizar o upload.';
    return fail('media_storage_unavailable', message, 503);
  }
}
