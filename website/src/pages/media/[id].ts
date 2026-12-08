import type { APIRoute } from 'astro';
import { fetchStoragePhotoFromSupabase } from '../../lib/supabaseMenu';

export const GET: APIRoute = async ({ params }) => {
  const storageId = params.id;
  if (!storageId) {
    return new Response('Not found', { status: 404 });
  }

  const file = await fetchStoragePhotoFromSupabase(storageId);
  if (!file) {
    return new Response('Photo not found', { status: 404 });
  }

  return new Response(file.body, {
    status: 200,
    headers: {
      'Content-Type': file.contentType,
      'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
};
