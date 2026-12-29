import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { adminDenied } from '@/lib/heating-auth';
import { createPrivatePreviewUrl, deletePrivateMedia } from '@/lib/media-storage';

export const runtime = 'nodejs';

export async function GET() {
  const { user, response } = await adminDenied();
  if (!user) return response;
  try {
    const rows = await prisma.museMedia.findMany({ where: { status: 'ready', deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 500 });
    const data = await Promise.all(rows.map(async media => ({ id: media.id, media_type: media.mediaType, mimetype: media.mimeType, size: Number(media.byteSize), original_name: media.originalName, duration_seconds: media.durationSeconds, created_at: media.createdAt, preview_url: media.storageKey ? await createPrivatePreviewUrl(media.storageKey).catch(() => null) : null })));
    return NextResponse.json({ data });
  } catch { return NextResponse.json({ error: 'Não foi possível carregar a biblioteca privada de mídias.' }, { status: 503 }); }
}

export async function DELETE(req: NextRequest) {
  const { user, response } = await adminDenied();
  if (!user) return response;
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Informe o id da mídia.' }, { status: 400 });
    const media = await prisma.museMedia.findUnique({ where: { id } });
    if (!media || media.deletedAt) return NextResponse.json({ error: 'Mídia não encontrada.' }, { status: 404 });
    const activeMessage = await prisma.heatingMessage.findFirst({ where: { mediaId: id, status: { in: ['queued', 'sending'] } }, select: { id: true } });
    if (!activeMessage && media.storageKey) {
      await deletePrivateMedia(media.storageKey);
      await prisma.museMedia.update({ where: { id }, data: { status: 'deleted', deletedAt: new Date(), storageKey: null } });
    } else {
      await prisma.museMedia.update({ where: { id }, data: { status: 'deleted', deletedAt: new Date() } });
    }
    await prisma.heatingAuditLog.create({ data: { actorUserId: user.id, action: 'muse_media_deleted', entityType: 'media', entityId: id, metadata: {} } });
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: 'Não foi possível apagar a mídia.' }, { status: 503 }); }
}
