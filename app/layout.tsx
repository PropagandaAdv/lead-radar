import type { ReactNode } from 'react';
import { brand } from '../brand.config';
import './globals.css';

export const metadata = { title: `${brand.name}: risultati`, robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="it">
      <body>
        <header className="top">
          <span className="logo" aria-hidden="true">{brand.logoText}</span>
          <strong>{brand.name}</strong>
        </header>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
