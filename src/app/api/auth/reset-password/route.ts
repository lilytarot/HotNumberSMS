import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = String(body.token || '');
    const password = String(body.password || '');
    if (!token || token.length > 200) return NextResponse.json({ error: 'Este link de recuperação é inválido ou expirou.' }, { status: 400 });
    if (password.length < 8 || password.length > 72) return NextResponse.json({ error: 'A senha precisa ter entre 8 e 72 caracteres.' }, { status: 400 });

    const tokenHash = createHash('sha256').update(token).digest('hex');
    const passwordHash = await bcrypt.hash(password, 12);
    const updated = await prisma.$transaction(async (tx) => {
      const reset = await tx.passwordResetToken.findFirst({
        where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, userId: true },
      });
      if (!reset) return false;
      const marked = await tx.passwordResetToken.updateMany({ where: { id: reset.id, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (marked.count !== 1) return false;
      await tx.appUser.update({ where: { id: reset.userId }, data: { passwordHash } });
      await tx.passwordResetToken.deleteMany({ where: { userId: reset.userId, id: { not: reset.id } } });
      return true;
    });
    if (!updated) return NextResponse.json({ error: 'Este link de recuperação é inválido ou expirou.' }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Não foi possível redefinir a senha agora.' }, { status: 503 });
  }
}
