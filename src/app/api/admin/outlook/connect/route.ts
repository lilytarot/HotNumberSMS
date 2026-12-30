import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { adminDenied } from '@/lib/heating-auth';
import { outlookAuthorizationUrl } from '@/lib/outlook-mail';

export const runtime = 'nodejs';

export async function GET() {
  const { response } = await adminDenied();
  if (response) return response;
  try {
    const state = randomBytes(32).toString('base64url');
    const redirect = NextResponse.redirect(outlookAuthorizationUrl(state));
    redirect.cookies.set('outlook_oauth_state', state, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 600 });
    return redirect;
  } catch {
    return NextResponse.redirect(new URL('/?adminEmail=oauth_not_configured', process.env.NEXT_PUBLIC_SITE_URL || 'https://www.hotnumbersms.shop'));
  }
}
