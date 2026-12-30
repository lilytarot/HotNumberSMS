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
    images: [{ url: '/favicon.png', width: 1254, height: 1254, alt: 'HotNumber' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HotNumber | Números Aquecidos',
    description: 'Números de WhatsApp e Telegram Aquecidos',
    images: ['/favicon.png'],
  },
  icons: {
    icon: '/favicon.png',
    shortcut: '/favicon.png',
    apple: '/favicon.png',
  },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-BR"><body>{children}</body></html>; }
