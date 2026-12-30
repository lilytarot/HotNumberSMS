import { NextRequest, NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function DELETE(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { user, response } = await adminDenied();
  if (response) return response;
  const { id } = await context.params;
  try {
    await prisma.emailCodeLink.delete({ where: { id } });
    await prisma.heatingAuditLog.create({ data: { actorUserId: user!.id, action: 'outlook_email_code_link_revoked', entityType: 'email_code_link', entityId: id, metadata: {} } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Link não encontrado ou já revogado.' }, { status: 404 });
  }
}
