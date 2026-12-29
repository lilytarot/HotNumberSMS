import { NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { user, response } = await adminDenied();
  if (response) return response;
  const { id } = await context.params;
  const changed = await prisma.museApiKey.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (changed.count !== 1) return NextResponse.json({ error: 'Chave não encontrada ou já revogada.' }, { status: 404 });
  await prisma.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'muse_api_key_revoked', entityType: 'api_key', entityId: id, metadata: {} } });
  return NextResponse.json({ ok: true });
}
