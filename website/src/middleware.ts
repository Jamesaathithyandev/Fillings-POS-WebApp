import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async (context, next) => {
  const url = new URL(context.request.url);
  const host = (context.request.headers.get('host') || url.hostname || '').toLowerCase();

  // Enforce canonical https://www.fillingscafe.in over apex fillingscafe.in with 301 redirect
  if (host === 'fillingscafe.in' || host.startsWith('fillingscafe.in:')) {
    url.hostname = 'www.fillingscafe.in';
    url.protocol = 'https:';
    url.port = '';
    return Response.redirect(url.toString(), 301);
  }

  const response = await next();
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Protect preview hosts (*.vercel.app) from competing with https://www.fillingscafe.in
  if (host.endsWith('.vercel.app') || host.endsWith('.pages.dev') || host.endsWith('.workers.dev')) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
