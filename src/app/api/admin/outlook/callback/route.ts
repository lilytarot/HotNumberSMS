import { NextRequest, NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { encryptMailboxSecret, exchangeOutlookCode, getOutlookMailboxProfile } from '@/lib/outlook-mail';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const { user, response } = await adminDenied();
  const state = req.nextUrl.searchParams.get('state');
  const expectedState = req.cookies.get('outlook_oauth_state')?.value;
  const redirect = (result: string) => {
    const res = NextResponse.redirect(new URL(`/?adminEmail=${result}`, process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin));
    res.cookies.delete('outlook_oauth_state');
    return res;
  };
  if (response || !user) return response || redirect('access_denied');
  if (!state || !expectedState || state !== expectedState) return redirect('invalid_state');
  const code = req.nextUrl.searchParams.get('code');
  if (!code) return redirect('consent_cancelled');
  try {
    const tokens = await exchangeOutlookCode(code);
    if (!tokens.refresh_token) return redirect('refresh_token_missing');
    const profile = await getOutlookMailboxProfile(tokens.access_token);
    if (!profile.email.includes('@')) return redirect('mailbox_address_missing');
    await prisma.outlookMailbox.upsert({
      where: { email: profile.email },
      create: { createdByUserId: user.id, email: profile.email, displayName: profile.displayName, refreshTokenEncrypted: encryptMailboxSecret(tokens.refresh_token) },
      update: { createdByUserId: user.id, displayName: profile.displayName, refreshTokenEncrypted: encryptMailboxSecret(tokens.refresh_token), status: 'connected' },
    });
    return redirect('connected');
  } catch (error) {
    console.error('outlook_mailbox_connect_failed', { reason: error instanceof Error ? error.message : 'unknown' });
    return redirect('connect_failed');
  }
}
