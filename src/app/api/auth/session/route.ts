import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ user: null });
  try {
    const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { isAdmin: true } });
    if (!profile) return NextResponse.json({ user: null });
    return NextResponse.json({ user: { ...user, is_admin: profile.isAdmin } });
  } catch {
    return NextResponse.json({ error: 'Autenticação indisponível.' }, { status: 503 });
  }
}
