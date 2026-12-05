import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Fillings Cafe · POS & Operations',
  description: 'Single-owner local cafe POS, counter billing, and operations workspace in INR.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
