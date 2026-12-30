import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE, createSessionToken, sessionCookieOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password || email.length > 254 || password.length > 72) {
      return NextResponse.json({ error: 'Confira o e-mail e a senha informados.' }, { status: 400 });
    }
    const user = await prisma.appUser.findUnique({ where: { email }, select: { id: true, email: true, passwordHash: true, emailVerifiedAt: true, profile: { select: { isActive: true, suspendedUntil: true } } } });
    if (!user || !await bcrypt.compare(password, user.passwordHash)) {
      return NextResponse.json({ error: 'E-mail ou senha incorretos.' }, { status: 401 });
    }
    if (!user.emailVerifiedAt) return NextResponse.json({ error: 'Confirme seu e-mail pelo link enviado antes de entrar.' }, { status: 403 });
    if (!user.profile?.isActive) return NextResponse.json({ error: 'Esta conta está inativa. Entre em contato com o suporte.' }, { status: 403 });
    if (user.profile.suspendedUntil && user.profile.suspendedUntil > new Date()) return NextResponse.json({ error: `Esta conta está suspensa até ${user.profile.suspendedUntil.toLocaleString('pt-BR')}.` }, { status: 403 });
    const token = await createSessionToken({ id: user.id, email: user.email });
    const response = NextResponse.json({ user: { id: user.id, email: user.email } });
    response.cookies.set(AUTH_COOKIE, token, sessionCookieOptions);
    return response;
  } catch {
    return NextResponse.json({ error: 'Não foi possível entrar agora. Confira a configuração do servidor e tente novamente.' }, { status: 503 });
  }
}
