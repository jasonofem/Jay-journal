import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Jay Journal — Personal Trading Journal',
  description:
    'A private trading journal for testing one strategy per named trading account, with MT4/MT5 import, zero-export MT5 auto-sync, account-scoped analytics and exports.',
  icons: {
    icon: '/jay-journal-mark.svg',
  },
  applicationName: 'Jay Journal',
};

export const viewport: Viewport = {
  themeColor: '#07090b',
  colorScheme: 'dark',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[var(--jj-bg)] text-[var(--jj-text)] antialiased">
        {children}
      </body>
    </html>
  );
}
