import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function getAdminUser() {
  const user = await getSessionUser();
  if (!user) return { user: null, isAdmin: false };
  const profile = await prisma.profile.findUnique({ where: { id: user.id }, select: { isAdmin: true } });
  return { user, isAdmin: profile?.isAdmin === true };
}

export async function adminDenied() {
  const { user, isAdmin } = await getAdminUser();
  if (!user) return { user: null, response: NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 }) };
  if (!isAdmin) return { user, response: NextResponse.json({ error: 'Acesso restrito.' }, { status: 403 }) };
  return { user, response: null };
}
