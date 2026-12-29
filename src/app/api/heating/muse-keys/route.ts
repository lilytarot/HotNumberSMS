import { createHash, randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET() {
  const { response } = await adminDenied();
  if (response) return response;
  const data = await prisma.museApiKey.findMany({ where: { revokedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true, label: true, keyPrefix: true, createdAt: true, lastUsedAt: true } });
  return NextResponse.json({ data: data.map((key) => ({ id: key.id, label: key.label, prefix: key.keyPrefix, created_at: key.createdAt, last_used_at: key.lastUsedAt })) });
}

export async function POST(req: NextRequest) {
  const { user, response } = await adminDenied();
  if (response) return response;
  try {
    const body = await req.json().catch(() => ({}));
    const label = String(body.label || 'Muse').trim().slice(0, 60) || 'Muse';
    const key = `hnm_${randomBytes(32).toString('base64url')}`;
    const keyHash = createHash('sha256').update(key).digest('hex');
    const saved = await prisma.museApiKey.create({ data: { label, keyPrefix: key.slice(0, 12), keyHash, createdById: user!.id } });
    await prisma.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'muse_api_key_created', entityType: 'api_key', entityId: saved.id, metadata: { label } } });
    return NextResponse.json({ data: { id: saved.id, label: saved.label, prefix: saved.keyPrefix, created_at: saved.createdAt }, api_key: key, warning: 'Copie a chave agora. Ela não poderá ser exibida novamente.' }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Não foi possível criar a chave.' }, { status: 503 });
  }
}
