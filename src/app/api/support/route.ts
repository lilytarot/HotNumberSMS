import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { createPrivatePreviewUrl, deletePrivateMedia, uploadPrivateMedia } from '@/lib/media-storage';
import { detectMediaType, safeOriginalName } from '@/lib/media-validation';

export const runtime = 'nodejs';

async function session() {
  const user = await getSessionUser();
  if (!user) return { user: null, isAdmin: false };
  const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { isAdmin: true } });
  return { user, isAdmin: profile?.isAdmin === true };
}

function normalizeProduct(value: string) {
  const product = value.trim().toUpperCase();
  return ['WHATSAPP', 'TELEGRAM', 'AQUECIMENTO', 'OUTROS'].includes(product) ? product : null;
}

export async function GET(req: NextRequest) {
  const { user, isAdmin } = await session();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  try {
    const id = req.nextUrl.searchParams.get('id');
    if (id) {
      const ticket = await prisma.supportTicket.findFirst({
        where: { id, ...(isAdmin ? {} : { userId: user.id }) },
        include: { user: { select: { email: true } }, messages: { orderBy: { createdAt: 'asc' }, include: { sender: { select: { email: true, isAdmin: true } } } } },
      });
      if (!ticket) return NextResponse.json({ error: 'Chamado não encontrado.' }, { status: 404 });
      const messages = await Promise.all(ticket.messages.map(async message => ({
        id: message.id, sender_email: message.sender.email, is_admin: message.sender.isAdmin, body: message.body, created_at: message.createdAt,
        attachments: await Promise.all((Array.isArray(message.attachments) ? message.attachments : []).map(async (item: unknown) => {
          const attachment = item && typeof item === 'object' ? item as Record<string, unknown> : {};
          const path = typeof attachment.path === 'string' ? attachment.path : '';
          return { name: String(attachment.name || 'Anexo'), mime_type: String(attachment.mime_type || ''), url: path ? await createPrivatePreviewUrl(path).catch(() => null) : null };
        })),
      })));
      return NextResponse.json({ data: { id: ticket.id, subject: ticket.subject, product: ticket.product, status: ticket.status, created_at: ticket.createdAt, updated_at: ticket.updatedAt, customer_email: isAdmin ? ticket.user.email : undefined, messages } });
    }
    const tickets = await prisma.supportTicket.findMany({
      where: isAdmin ? {} : { userId: user.id },
      include: { user: { select: { email: true } }, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { updatedAt: 'desc' }, take: 300,
    });
    return NextResponse.json({ data: tickets.map(ticket => ({ id: ticket.id, subject: ticket.subject, product: ticket.product, status: ticket.status, created_at: ticket.createdAt, updated_at: ticket.updatedAt, customer_email: isAdmin ? ticket.user.email : undefined, last_message: ticket.messages[0]?.body || '' })) });
  } catch {
    return NextResponse.json({ error: 'Não foi possível carregar os chamados.' }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const { user, isAdmin } = await session();
  if (!user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  const uploaded: string[] = [];
  try {
    const form = await req.formData();
    const action = String(form.get('action') || 'create');
    const ticketId = String(form.get('ticket_id') || '');
    if (action === 'close') {
      if (!isAdmin) return NextResponse.json({ error: 'Apenas o suporte pode encerrar chamados.' }, { status: 403 });
      const changed = await prisma.supportTicket.updateMany({ where: { id: ticketId, status: 'open' }, data: { status: 'closed', updatedAt: new Date() } });
      return changed.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Chamado não encontrado ou já encerrado.' }, { status: 404 });
    }

    const body = String(form.get('message') || '').trim();
    const files = form.getAll('files').filter((file): file is File => typeof File !== 'undefined' && file instanceof File && file.size > 0);
    if (body.length > 5000) return NextResponse.json({ error: 'A mensagem pode ter até 5.000 caracteres.' }, { status: 400 });
    if (files.length > 5) return NextResponse.json({ error: 'Envie no máximo 5 anexos por mensagem.' }, { status: 400 });

    let subject = '';
    let product: string | null = null;
    let effectiveTicketId = ticketId;
    if (action === 'create') {
      if (isAdmin) return NextResponse.json({ error: 'Use a aba Tickets para responder a um cliente.' }, { status: 400 });
      subject = String(form.get('subject') || '').trim();
      product = normalizeProduct(String(form.get('product') || ''));
      if (subject.length < 3 || subject.length > 160 || !product) return NextResponse.json({ error: 'Informe um assunto e selecione o produto.' }, { status: 400 });
      if (!body) return NextResponse.json({ error: 'Descreva o que aconteceu.' }, { status: 400 });
      if (['WHATSAPP', 'TELEGRAM'].includes(product) && files.length === 0) return NextResponse.json({ error: 'Anexe o print obrigatório da verificação em duas etapas.' }, { status: 400 });
      effectiveTicketId = randomUUID();
    } else if (action === 'reply') {
      if (!ticketId || (!body && !files.length)) return NextResponse.json({ error: 'Escreva uma mensagem ou anexe uma imagem.' }, { status: 400 });
      const ticket = await prisma.supportTicket.findFirst({ where: { id: ticketId, status: 'open', ...(isAdmin ? {} : { userId: user.id }) }, select: { id: true } });
      if (!ticket) return NextResponse.json({ error: 'Chamado não encontrado ou encerrado.' }, { status: 404 });
    } else {
      return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
    }

    const prepared: Array<{ file: File; bytes: Uint8Array; mediaType: string; mimeType: string; extension: string }> = [];
    for (const file of files) {
      if (file.size > 16 * 1024 * 1024) return NextResponse.json({ error: 'Cada anexo pode ter até 16 MB.' }, { status: 413 });
      const bytes = new Uint8Array(await file.arrayBuffer());
      const detected = detectMediaType(bytes);
      const pdf = bytes.length >= 5 && Buffer.from(bytes.subarray(0, 5)).toString('ascii') === '%PDF-';
      if (!detected && !pdf) return NextResponse.json({ error: 'Anexe imagem JPG/PNG/WebP, áudio, vídeo MP4 ou PDF.' }, { status: 400 });
      prepared.push({ file, bytes, mediaType: pdf ? 'document' : detected!.mediaType, mimeType: pdf ? 'application/pdf' : detected!.mimeType, extension: pdf ? 'pdf' : detected!.extension });
    }
    if (action === 'create' && ['WHATSAPP', 'TELEGRAM'].includes(product!) && !prepared.some(item => item.mediaType === 'image')) return NextResponse.json({ error: 'Anexe pelo menos uma imagem do print da verificação em duas etapas.' }, { status: 400 });

    const attachments: Array<{ name: string; mime_type: string; media_type: string; path: string }> = [];
    for (const item of prepared) {
      const path = `support/${effectiveTicketId}/${randomUUID()}.${item.extension}`;
      await uploadPrivateMedia(path, item.bytes, item.mimeType);
      uploaded.push(path);
      attachments.push({ name: safeOriginalName(item.file.name), mime_type: item.mimeType, media_type: item.mediaType, path });
    }

    if (action === 'create') {
      await prisma.supportTicket.create({ data: { id: effectiveTicketId, userId: user.id, subject, product: product!, messages: { create: { senderId: user.id, body, attachments } } } });
      return NextResponse.json({ ok: true, ticket_id: effectiveTicketId }, { status: 201 });
    }
    await prisma.$transaction([
      prisma.supportMessage.create({ data: { ticketId, senderId: user.id, body, attachments } }),
      prisma.supportTicket.update({ where: { id: ticketId }, data: { updatedAt: new Date() } }),
    ]);
    return NextResponse.json({ ok: true });
  } catch {
    await Promise.all(uploaded.map(path => deletePrivateMedia(path).catch(() => undefined)));
    return NextResponse.json({ error: 'Não foi possível salvar o chamado. Tente novamente.' }, { status: 503 });
  }
}
