import { defineMiddleware } from 'astro:middleware';

export const onRequest = defineMiddleware(async (context, next) => {
  const url = new URL(context.request.url);
  const host = (context.request.headers.get('host') || url.hostname || '').toLowerCase();

  // Enforce apex domain fillings.in over www.fillings.in cleanly with 301 redirect
  if (host === 'www.fillings.in' || host.startsWith('www.fillings.in:')) {
    url.hostname = 'fillings.in';
    url.protocol = 'https:';
    url.port = '';
    return Response.redirect(url.toString(), 301);
  }

  const response = await next();
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Protect preview hosts (*.pages.dev / *.workers.dev) from competing with https://fillings.in
  if (host.endsWith('.pages.dev') || host.endsWith('.workers.dev')) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
