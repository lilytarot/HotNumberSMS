import { NextRequest, NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET() {
  const { response } = await adminDenied();
  if (response) return response;
  try {
    const mailboxes = await prisma.outlookMailbox.findMany({ orderBy: { createdAt: 'desc' }, include: { links: { orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, productLabel: true, expectedSender: true, createdAt: true, expiresAt: true, codeReceivedAt: true, consumedAt: true } } } });
    return NextResponse.json({ data: mailboxes.map(item => ({ id: item.id, email: item.email, display_name: item.displayName, status: item.status, last_synced_at: item.lastSyncedAt, created_at: item.createdAt, links: item.links.map(link => ({ id: link.id, product_label: link.productLabel, expected_sender: link.expectedSender, created_at: link.createdAt, expires_at: link.expiresAt, code_received_at: link.codeReceivedAt, consumed: Boolean(link.consumedAt) })) })) });
  } catch {
    return NextResponse.json({ error: 'Não foi possível carregar as caixas Outlook. Confira se a migration foi aplicada.' }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest) {
  const { response } = await adminDenied();
  if (response) return response;
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Caixa não informada.' }, { status: 400 });
  try {
    await prisma.outlookMailbox.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Não foi possível remover a caixa.' }, { status: 404 });
  }
}
