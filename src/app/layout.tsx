import type { Metadata } from 'next';
import Script from 'next/script';
import { MetaPixelTracker } from './meta-pixel';
import './style.css';
export const metadata: Metadata = {
  metadataBase: new URL('https://www.hotnumbersms.shop'),
  title: 'HotNumber | Números Aquecidos',
  description: 'Números de WhatsApp e Telegram Aquecidos',
  openGraph: {
    title: 'HotNumber | Números Aquecidos',
    description: 'Números de WhatsApp e Telegram Aquecidos',
    url: '/',
    siteName: 'HotNumber',
    locale: 'pt_BR',
    type: 'website',
    images: [{ url: '/logonovo.png', width: 1671, height: 941, alt: 'HotNumber — Números Aquecidos' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HotNumber | Números Aquecidos',
    description: 'Números de WhatsApp e Telegram Aquecidos',
    images: ['/logonovo.png'],
  },
  icons: {
    icon: '/favino.png',
    shortcut: '/favino.png',
    apple: '/favino.png',
  },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>
    <Script id="meta-pixel-base" strategy="beforeInteractive">{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','1741544734269030');`}</Script>
    <MetaPixelTracker />
    {children}
  </body></html>;
}
