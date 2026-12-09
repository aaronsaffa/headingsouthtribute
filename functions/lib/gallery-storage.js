import { validateGallery, photoSource } from '../../public/assets/gallery-core.js';
import { GalleryError } from './gallery-error.js';

export const isGalleryKey = key => typeof key === 'string' && /^gallery\/[a-f0-9]{64}\.webp$/.test(key);
export async function ensureStorage(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS gallery_storage_lock (id INTEGER PRIMARY KEY CHECK (id = 1), token TEXT NOT NULL, expires_at INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS gallery_cleanup (object_key TEXT PRIMARY KEY, requested_at TEXT NOT NULL, last_error TEXT)').run();
}
export async function withGalleryLock(db, work) {
  await ensureStorage(db);
  const token = crypto.randomUUID(), now = Date.now();
  const result = await db.prepare('INSERT INTO gallery_storage_lock (id, token, expires_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at WHERE gallery_storage_lock.expires_at <= ?').bind(token, now + 120000, now).run();
  if (!result.meta.changes) throw new GalleryError('Another gallery operation is running. Keep your draft and try again shortly.', 409);
  const lease = async () => {
    const renewed = await db.prepare('UPDATE gallery_storage_lock SET expires_at = ? WHERE id = 1 AND token = ? AND expires_at > ?').bind(Date.now() + 120000, token, Date.now()).run();
    if (!renewed.meta.changes) throw new GalleryError('The gallery operation timed out. Reload its saved state before retrying.', 409);
  };
  try { return await work(lease); }
  finally { await db.prepare('DELETE FROM gallery_storage_lock WHERE id = 1 AND token = ?').bind(token).run().catch(() => {}); }
}
export async function galleryReferences(db) {
  const row = await db.prepare('SELECT gallery, revision FROM gallery_state WHERE id = 1').first();
  const gallery = row ? validateGallery(JSON.parse(row.gallery)) : null;
  const keys = new Set(gallery?.photos.map(photo => photo.objectKey) || []);
  // Protect links in saved schedule records and all content states, including
  // drafts and the restorable previous publication. Never expose their contents.
  const tables = (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('schedule', 'site_content')").all()).results.map(table => table.name);
  const documents = [];
  if (tables.includes('schedule')) documents.push(...(await db.prepare('SELECT events FROM schedule').all()).results.map(record => record.events));
  if (tables.includes('site_content')) for (const record of (await db.prepare('SELECT draft, published, previous FROM site_content').all()).results) documents.push(record.draft, record.published, record.previous);
  for (const document of documents) for (const match of (document || '').replaceAll('\\/', '/').matchAll(/gallery\/([a-f0-9]{64})\.webp\b/g)) keys.add(`gallery/${match[1]}.webp`);
  return { revision: row?.revision || 0, keys };
}
export async function pendingCleanup(db) {
  return (await db.prepare('SELECT object_key AS key, requested_at AS requestedAt, last_error AS error FROM gallery_cleanup ORDER BY last_error IS NOT NULL, requested_at, object_key LIMIT 100').all()).results;
}
export async function cleanupCount(db) {
  return (await db.prepare('SELECT COUNT(*) AS count FROM gallery_cleanup').first()).count;
}
export async function cleanQueuedObjects({ db, bucket, lease, origin, onlyKeys }) {
  const pending = onlyKeys ? (await db.prepare('SELECT object_key AS key FROM gallery_cleanup WHERE object_key IN (SELECT value FROM json_each(?)) LIMIT 10').bind(JSON.stringify(onlyKeys)).all()).results : (await pendingCleanup(db)).slice(0, 10);
  const references = await galleryReferences(db);
  const result = { deleted: [], protected: [], failed: [] };
  for (const item of pending) {
    await lease();
    if (!isGalleryKey(item.key) || references.keys.has(item.key)) {
      result.protected.push(item.key);
      await db.prepare('DELETE FROM gallery_cleanup WHERE object_key = ?').bind(item.key).run(); continue;
    }
    try {
      await bucket.delete(item.key);
      if (await bucket.head(item.key)) throw new Error('Object still exists');
      await db.prepare('DELETE FROM gallery_cleanup WHERE object_key = ?').bind(item.key).run();
      result.deleted.push(item.key);
      // This site does not populate Cache API entries, but purge a matching one
      // if it exists. New media responses require revalidation on every use.
      if (origin && typeof caches !== 'undefined') {
        try {
          const id = item.key.slice('gallery/'.length).replace(/\.webp$/, '');
          for (const path of [`/media/${item.key}`, photoSource(id)]) await caches.default.delete(new Request(origin + path));
        }
        catch { /* R2 is deleted; HTTP revalidation still prevents reuse by new clients. */ }
      }
    } catch {
      const error = 'Photo storage could not confirm deletion. Retry storage cleanup.';
      await db.prepare('UPDATE gallery_cleanup SET last_error = ? WHERE object_key = ?').bind(error, item.key).run();
      result.failed.push({ key: item.key, error });
    }
  }
  result.pending = await cleanupCount(db);
  return result;
}
