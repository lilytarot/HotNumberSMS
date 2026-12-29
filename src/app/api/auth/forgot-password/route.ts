import { createHash, randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isMailerConfigured, sendPasswordResetEmail } from '@/lib/mailer';

export const runtime = 'nodejs';

const responseMessage = 'Se existir uma conta com esse e-mail, enviaremos um link para redefinir a senha.';

export async function POST(req: NextRequest) {
  try {
    if (!isMailerConfigured()) return NextResponse.json({ error: 'O envio de e-mail ainda não está configurado.' }, { status: 503 });
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Digite um e-mail válido.' }, { status: 400 });
    }
    const user = await prisma.appUser.findUnique({ where: { email }, select: { id: true, email: true } });
    if (!user) return NextResponse.json({ message: responseMessage });

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } });
    await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt } });
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.hotnumbersms.shop';
    const resetUrl = new URL(`/redefinir-senha?token=${encodeURIComponent(rawToken)}`, baseUrl).toString();
    try {
      await sendPasswordResetEmail(user.email, resetUrl);
    } catch (error) {
      await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
      console.error('Password reset email delivery failed:', error instanceof Error ? error.message : 'Unknown mail error');
      return NextResponse.json({ message: responseMessage });
    }
    return NextResponse.json({ message: responseMessage });
  } catch {
    return NextResponse.json({ error: 'Não foi possível processar o pedido agora.' }, { status: 503 });
  }
}
