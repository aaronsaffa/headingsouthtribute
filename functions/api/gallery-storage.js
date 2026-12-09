import { authorized } from '../lib/auth.js';
import { GALLERY_SCHEMA, galleryConfigured, GalleryError } from '../lib/gallery-store.js';
import { ensureStorage, galleryReferences, isGalleryKey, pendingCleanup, cleanupCount, withGalleryLock, cleanQueuedObjects } from '../lib/gallery-storage.js';
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });

export async function onRequest({ request, env }) {
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405);
  if (!await authorized(request, env.ADMIN_TOKEN)) return json({ error: 'Sign in with the manager key.' }, 401);
  if (!galleryConfigured(env)) return json({ error: 'Gallery storage is not connected.' }, 503);
  try {
    await env.EVENTS_DB.prepare(GALLERY_SCHEMA).run(); await ensureStorage(env.EVENTS_DB);
    const url = new URL(request.url);
    if (request.method === 'GET') {
      const cursor = url.searchParams.get('cursor') || undefined;
      if (cursor?.length > 2048) throw new GalleryError('Scan gallery storage again.');
      const references = await galleryReferences(env.EVENTS_DB), pending = await pendingCleanup(env.EVENTS_DB);
      const listed = await env.GALLERY_BUCKET.list({ prefix: 'gallery/', limit: 100, ...(cursor ? { cursor } : {}) });
      const files = listed.objects.filter(object => isGalleryKey(object.key) && !references.keys.has(object.key)).map(object => ({
        key: object.key, filename: object.key.slice('gallery/'.length), size: object.size,
        uploaded: object.uploaded?.toISOString() || null,
        error: pending.find(item => item.key === object.key)?.error || null
      }));
      return json({ revision: references.revision, files, cursor: listed.truncated ? listed.cursor : null, pending, pendingTotal: await cleanupCount(env.EVENTS_DB) });
    }
    if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) throw new GalleryError('Origin not allowed.', 403);
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new GalleryError('Send a confirmed storage action.', 415);
    if (Number(request.headers.get('Content-Length')) > 16384) throw new GalleryError('Select up to 10 files at a time.', 413);
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > 16384) throw new GalleryError('Select up to 10 files at a time.', 413);
    let body; try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new GalleryError('The storage action is invalid.'); }
    if (body.confirmation !== 'DELETE') throw new GalleryError('Type DELETE to confirm permanent deletion.');
    if (!['delete', 'retry'].includes(body.action)) throw new GalleryError('Choose a supported storage action.');
    if (!Number.isSafeInteger(body.revision) || body.revision < 0) throw new GalleryError('Scan storage before deleting files.');
    if (body.action === 'delete' && (!Array.isArray(body.keys) || !body.keys.length || body.keys.length > 10 || new Set(body.keys).size !== body.keys.length || !body.keys.every(isGalleryKey))) throw new GalleryError('Select up to 10 recognized gallery files.');
    const result = await withGalleryLock(env.EVENTS_DB, async lease => {
      const references = await galleryReferences(env.EVENTS_DB);
      if (references.revision !== body.revision) throw new GalleryError('The gallery changed after this scan. Scan again before deleting files.', 409);
      const protectedKeys = [], keys = [];
      if (body.action === 'delete') for (const key of body.keys) (references.keys.has(key) ? protectedKeys : keys).push(key);
      if (keys.length) await env.EVENTS_DB.prepare('INSERT OR IGNORE INTO gallery_cleanup (object_key, requested_at) SELECT value, ? FROM json_each(?)').bind(new Date().toISOString(), JSON.stringify(keys)).run();
      const cleanup = await cleanQueuedObjects({ db: env.EVENTS_DB, bucket: env.GALLERY_BUCKET, lease, origin: url.origin, ...(body.action === 'delete' ? { onlyKeys: keys } : {}) });
      cleanup.protected.push(...protectedKeys); return cleanup;
    });
    return json(result);
  } catch (error) {
    if (error instanceof GalleryError) return json({ error: error.message }, error.status);
    return json({ error: 'Storage maintenance could not finish. Scan again to check remaining files; confirmed deletions can be retried.' }, 503);
  }
}
