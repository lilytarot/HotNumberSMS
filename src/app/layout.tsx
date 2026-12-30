import type { Metadata } from 'next';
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
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-BR"><body>{children}</body></html>; }
