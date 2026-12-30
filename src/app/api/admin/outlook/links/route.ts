import { NextRequest, NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { createEmailCodeToken, hashEmailCodeToken } from '@/lib/outlook-mail';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const { response } = await adminDenied();
  if (response) return response;
  try {
    const body = await req.json();
    const mailboxId = typeof body.mailbox_id === 'string' ? body.mailbox_id : '';
    const productLabel = typeof body.product_label === 'string' ? body.product_label.trim().slice(0, 100) : '';
    const expectedSender = typeof body.expected_sender === 'string' ? body.expected_sender.trim().toLowerCase().slice(0, 200) : '';
    if (!mailboxId || !productLabel || !expectedSender || !expectedSender.includes('@')) return NextResponse.json({ error: 'Informe a caixa, o produto/ativação e o remetente esperado do e-mail.' }, { status: 400 });
    const mailbox = await prisma.outlookMailbox.findUnique({ where: { id: mailboxId }, select: { id: true, status: true } });
    if (!mailbox || mailbox.status !== 'connected') return NextResponse.json({ error: 'A caixa Outlook não está conectada.' }, { status: 400 });
    const token = createEmailCodeToken();
    const link = await prisma.emailCodeLink.create({ data: { mailboxId, tokenHash: hashEmailCodeToken(token), productLabel, expectedSender, expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) }, select: { expiresAt: true } });
    await prisma.heatingAuditLog.create({ data: { action: 'outlook_email_code_link_created', entityType: 'email_code_link', metadata: { mailboxId, productLabel, expectedSender } } });
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin;
    return NextResponse.json({ ok: true, data: { url: `${baseUrl.replace(/\/$/, '')}/codigo-email/${token}`, expires_at: link.expiresAt } });
  } catch {
    return NextResponse.json({ error: 'Não foi possível criar o link. Confira as variáveis de ambiente e a migration.' }, { status: 503 });
  }
}
