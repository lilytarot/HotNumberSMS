import type { Metadata } from 'next';
import './style.css';
export const metadata: Metadata = { title: 'HotNumber | Números Aquecidos', description: 'HotNumber — números virtuais para receber SMS de verificação' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="pt-BR"><body>{children}</body></html>; }
