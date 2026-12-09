import type { Metadata } from 'next';
import { DM_Sans, Inter } from 'next/font/google';
import './globals.css';

const dmSans = DM_Sans({
  subsets: ['latin'],
  variable: '--font-dm-sans',
  weight: ['500', '600', '700'],
});

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  weight: ['400', '500', '600'],
});

export const metadata: Metadata = {
  title: 'Fetchly — Lost. Found. Reconnected.',
  description:
    'Privacy-first Lost and Found platform combining deterministic matching with zero-leak cryptographic ownership verification.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${dmSans.variable} ${inter.variable}`}>
      <body className="min-h-screen bg-[#F5F1E8] font-sans text-[#20201D] antialiased selection:bg-[#F06436]/20 selection:text-[#20201D]">
        {children}
      </body>
    </html>
  );
}
