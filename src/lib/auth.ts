import { cookies } from 'next/headers';
import { jwtVerify, SignJWT } from 'jose';
import { prisma } from '@/lib/prisma';

export const AUTH_COOKIE = 'hotnumber_session';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;

function signingKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(user: { id: string; email: string }) {
  return new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
    .sign(signingKey());
}

export async function getSessionUser() {
  try {
    const token = (await cookies()).get(AUTH_COOKIE)?.value;
    if (!token) return null;
    const { payload } = await jwtVerify(token, signingKey(), { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.email !== 'string') return null;
    const profile = await prisma.profile.findUnique({ where: { id: payload.sub }, select: { isActive: true, suspendedUntil: true } });
    if (!profile?.isActive || (profile.suspendedUntil && profile.suspendedUntil > new Date())) return null;
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: TOKEN_TTL_SECONDS,
};
