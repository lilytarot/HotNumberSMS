import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const rawToken = req.nextUrl.searchParams.get('token');
  const loginUrl = new URL('/', req.nextUrl.origin);
  if (!rawToken || rawToken.length > 200) {
    loginUrl.searchParams.set('emailConfirmation', 'invalid');
    return NextResponse.redirect(loginUrl);
  }
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  try {
    const result = await prisma.$transaction(async (tx) => {
      const token = await tx.emailVerificationToken.findUnique({ where: { tokenHash }, select: { id: true, userId: true, expiresAt: true, usedAt: true } });
      if (!token || token.usedAt || token.expiresAt <= new Date()) return false;
      const marked = await tx.emailVerificationToken.updateMany({ where: { id: token.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (marked.count !== 1) return false;
      await tx.appUser.update({ where: { id: token.userId }, data: { emailVerifiedAt: new Date() } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: token.userId } });
      return true;
    });
    loginUrl.searchParams.set('emailConfirmation', result ? 'success' : 'invalid');
  } catch {
    loginUrl.searchParams.set('emailConfirmation', 'error');
  }
  return NextResponse.redirect(loginUrl);
}
