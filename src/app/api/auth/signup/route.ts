import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isMailerConfigured, sendAccountVerificationEmail } from '@/lib/mailer';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Digite um e-mail válido.' }, { status: 400 });
    }
    if (password.length < 8 || password.length > 72) {
      return NextResponse.json({ error: 'A senha precisa ter entre 8 e 72 caracteres.' }, { status: 400 });
    }
    if (!isMailerConfigured()) return NextResponse.json({ error: 'O envio de e-mail ainda não está configurado.' }, { status: 503 });

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.appUser.create({ data: { email, passwordHash, profile: { create: { email } } }, select: { id: true, email: true } });
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await prisma.emailVerificationToken.create({ data: { userId: user.id, tokenHash, expiresAt } });
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.hotnumbersms.shop';
    const verificationUrl = new URL(`/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`, baseUrl).toString();
    try {
      await sendAccountVerificationEmail(user.email, verificationUrl);
    } catch (error) {
      await prisma.appUser.delete({ where: { id: user.id } });
      console.error('Account verification email delivery failed:', error instanceof Error ? error.message : 'Unknown mail error');
      return NextResponse.json({ error: 'Não foi possível enviar o e-mail de confirmação. Confira a configuração de SMTP e tente novamente.' }, { status: 503 });
    }
    return NextResponse.json({ message: 'Conta criada. Confira seu e-mail para confirmar o cadastro e liberar o acesso.' }, { status: 201 });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      return NextResponse.json({ error: 'Este e-mail já possui uma conta. Entre ou use outro e-mail.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Não foi possível criar sua conta agora. Confira a configuração do servidor e tente novamente.' }, { status: 503 });
  }
}
