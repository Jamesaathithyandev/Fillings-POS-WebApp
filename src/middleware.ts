import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/backend/auth/session';

const ORDER_HOST = 'order.fillingscafe.in';
const POS_HOST = 'pos.fillingscafe.in';

function normalizeHostname(request: NextRequest): string {
  const raw =
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    request.nextUrl.hostname ||
    '';
  return raw.split(',')[0].trim().toLowerCase().split(':')[0];
}

function attachNoIndexIfInternalHost(response: NextResponse, host: string): NextResponse {
  if (host === ORDER_HOST || host === POS_HOST || host.endsWith('.vercel.app')) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const host = normalizeHostname(request);

  if (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/design/') ||
    pathname === '/icon.png' ||
    pathname === '/icon.svg' ||
    pathname === '/apple-icon.png' ||
    pathname === '/favicon.ico'
  ) {
    return attachNoIndexIfInternalHost(NextResponse.next(), host);
  }

  // Dedicated host routing for QR Ordering: https://order.fillingscafe.in
  if (host === ORDER_HOST) {
    if (pathname === '/') {
      const target = request.nextUrl.clone();
      target.pathname = '/order';
      return attachNoIndexIfInternalHost(NextResponse.rewrite(target), host);
    }
    if (pathname.startsWith('/t/') || pathname.startsWith('/c/')) {
      const target = request.nextUrl.clone();
      target.pathname = `/order${pathname}`;
      return attachNoIndexIfInternalHost(NextResponse.rewrite(target), host);
    }
    if (pathname === '/order' || pathname.startsWith('/order/')) {
      return attachNoIndexIfInternalHost(NextResponse.next(), host);
    }
    return NextResponse.redirect(`https://${POS_HOST}${pathname}${search}`, 307);
  }

  if (pathname === '/order' || pathname.startsWith('/order/') || pathname === '/login') {
    return attachNoIndexIfInternalHost(NextResponse.next(), host);
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  return attachNoIndexIfInternalHost(NextResponse.next(), host);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
