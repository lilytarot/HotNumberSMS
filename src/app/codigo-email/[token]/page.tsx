import EmailCodeClient from './screen';

export const metadata = { robots: { index: false, follow: false, referrer: 'no-referrer' as const } };

export default async function EmailCodePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <EmailCodeClient token={token} />;
}
