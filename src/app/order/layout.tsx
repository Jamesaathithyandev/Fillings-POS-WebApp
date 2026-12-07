import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Fillings Cafe · Mobile Menu Preview',
  description: 'Interactive QR mobile menu preview for Fillings Cafe.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#961F39',
};

export default function OrderLayout({ children }: { children: React.ReactNode }) {
  return children;
}
