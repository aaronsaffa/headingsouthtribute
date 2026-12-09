import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { onRequest } from '../functions/api/gallery.js';
import { onRequest as mediaRequest } from '../functions/media/gallery/[id].js';
import { onRequest as storageRequest } from '../functions/api/gallery-storage.js';
import { GALLERY_SCHEMA, publishGallery, readGallery } from '../functions/lib/gallery-store.js';
import { validateWebp } from '../functions/lib/image-validation.js';
import { photoSource, emptyGallery } from '../public/assets/gallery-core.js';

// Container fixture for testing upload boundaries; never written to a real bucket.
function webp(width = 1, height = 1) {
  const bytes = Buffer.alloc(30); bytes.write('RIFF'); bytes.writeUInt32LE(22, 4); bytes.write('WEBP', 8); bytes.write('VP8 ', 12); bytes.writeUInt32LE(10, 16);
  bytes.set([0, 0, 0, 0x9d, 1, 0x2a], 20); bytes.writeUInt16LE(width, 26); bytes.writeUInt16LE(height, 28); return bytes;
}
function chunk(type, payload) {
  const result = Buffer.alloc(8 + payload.length + payload.length % 2);
  result.write(type); result.writeUInt32LE(payload.length, 4); result.set(payload, 8); return result;
}
function extendedWebp({ flags = 0x20, before = [], after = [], base = webp() } = {}) {
  const header = Buffer.alloc(10); header[0] = flags;
  header.writeUIntLE((base.readUInt16LE(26) & 0x3fff) - 1, 4, 3);
  header.writeUIntLE((base.readUInt16LE(28) & 0x3fff) - 1, 7, 3);
  const result = Buffer.concat([base.subarray(0, 12), chunk('VP8X', header), ...before, base.subarray(12), ...after]);
  result.writeUInt32LE(result.length - 8, 4); return result;
}
function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  const objects = new Map();
  const db = { prepare(sql) {
    let args = []; return {
      bind(...values) { args = values; return this; },
      async first() { return sqlite.prepare(sql).get(...args) || null; },
      async all() { return { results: sqlite.prepare(sql).all(...args) }; },
      async run() { return { meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }; }
    };
  }, async batch(statements) {
    sqlite.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec('COMMIT'); return results; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  } };
  const bucket = {
    async put(key, bytes, options) { objects.set(key, { bytes: new Uint8Array(bytes), options }); return { key }; },
    async head(key) { const obj = objects.get(key); return obj ? { httpEtag: '"fixture"', size: obj.bytes.length } : null; },
    async get(key) { const obj = objects.get(key); return obj ? { httpEtag: '"fixture"', body: new Blob([obj.bytes]).stream() } : null; }
    ,async delete(key) { objects.delete(key); }
    ,async list({ prefix, cursor = '0', limit = 100 }) {
      const entries = [...objects].filter(([key]) => key.startsWith(prefix)).sort(([a], [b]) => a.localeCompare(b));
      const offset = Number(cursor), end = offset + limit;
      return { objects: entries.slice(offset, end).map(([key, item]) => ({ key, size: item.bytes.length, uploaded: new Date('2026-12-09T12:00:00Z') })), truncated: end < entries.length, cursor: String(end) };
    }
  };
  const env = { EVENTS_DB: db, GALLERY_BUCKET: bucket, ADMIN_TOKEN: 'gallery-fixture-only-'.repeat(3) };
  const request = async ({ method = 'GET', admin = false, token = env.ADMIN_TOKEN, body, origin, headers = {} } = {}) => {
    if (token) headers.Authorization = `Bearer ${token}`; if (origin) headers.Origin = origin;
    const response = await onRequest({ env, request: new Request(`https://test.local/api/gallery${admin ? '?admin=1' : ''}`, { method, headers, body }) });
    return { status: response.status, data: await response.json() };
  };
  return { sqlite, db, bucket, objects, env, request };
}
function batch(revision = 0, { visible = true, bytes = webp(), alt = 'Fixture image', caption = 'Fixture caption', id = '', file = 'photo-0' } = {}) {
  const form = new FormData(); form.set('revision', String(revision));
  form.set('metadata', JSON.stringify({ version: 1, publication: '', photos: [{ id, file, visible, alt, caption }] }));
  if (file) form.set(file, new Blob([bytes], { type: 'image/webp' }), 'fixture.webp');
  return form;
}
function categorize(form, categories, categoryId) {
  const metadata = JSON.parse(form.get('metadata'));
  metadata.categories = categories; metadata.photos[0].categoryId = categoryId;
  form.set('metadata', JSON.stringify(metadata)); return form;
}
function removeBatch(revision, confirmed = true) {
  const form = new FormData(); form.set('revision', String(revision)); form.set('metadata', JSON.stringify(emptyGallery()));
  form.set('deleteRemoved', '1'); if (confirmed) form.set('deletionConfirmation', 'DELETE'); return form;
}
async function storage(f, body, { token = f.env.ADMIN_TOKEN, origin, cursor } = {}) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) };
  const response = await storageRequest({ env: f.env, request: new Request(`https://test.local/api/gallery-storage${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) }) });
  return { status: response.status, data: await response.json() };
}

test('permanent removal requires confirmation and deletes storage only after the saved gallery changes', async () => {
  const f = fixture();
  try {
    const saved = await f.request({ method: 'POST', body: batch() });
    const photo = saved.data.gallery.photos[0];
    assert.equal((await f.request({ method: 'POST', body: removeBatch(1, false) })).status, 400);
    assert.equal(f.objects.size, 1); assert.equal((await readGallery(f.db)).gallery.photos.length, 1);
    const originalDelete = f.bucket.delete;
    f.bucket.delete = async key => {
      assert.equal((await readGallery(f.db)).gallery.photos.length, 0, 'Remove public reference before R2 deletion');
      return originalDelete(key);
    };
    const removed = await f.request({ method: 'POST', body: removeBatch(1) });
    assert.equal(removed.status, 200); assert.equal(removed.data.cleanup.deleted.length, 1);
    assert.equal(f.objects.size, 0); assert.equal((await readGallery(f.db)).revision, 2);
    assert.equal((await mediaRequest({ env: f.env, params: { id: photo.id + '.webp' }, request: new Request('https://test.local' + photo.src) })).status, 404);
  } finally { f.sqlite.close(); }
});

test('replacement uploads and database saves must succeed before the previous object is removed', async () => {
  const f = fixture();
  try {
    const saved = await f.request({ method: 'POST', body: batch() });
    const previous = saved.data.gallery.photos[0];
    const replace = () => { const form = batch(1, { bytes: webp(2, 1) }); form.set('deleteRemoved', '1'); form.set('deletionConfirmation', 'DELETE'); return form; };
    const put = f.bucket.put;
    f.bucket.put = async () => { throw new Error('fixture upload failure'); };
    assert.equal((await f.request({ method: 'POST', body: replace() })).status, 503);
    assert.ok(f.objects.has(previous.objectKey)); assert.equal((await readGallery(f.db)).revision, 1);
    f.bucket.put = put;
    const dbBatch = f.db.batch; f.db.batch = async () => { throw new Error('fixture database failure'); };
    assert.equal((await f.request({ method: 'POST', body: replace() })).status, 503);
    assert.ok(f.objects.has(previous.objectKey)); assert.equal((await readGallery(f.db)).revision, 1);
    f.db.batch = dbBatch;
    const remove = f.bucket.delete;
    f.bucket.delete = async key => {
      const current = await readGallery(f.db);
      assert.notEqual(current.gallery.photos[0].id, previous.id);
      assert.ok(f.objects.has(current.gallery.photos[0].objectKey));
      return remove(key);
    };
    const result = await f.request({ method: 'POST', body: replace() });
    assert.equal(result.status, 200); assert.ok(!f.objects.has(previous.objectKey));
    assert.equal(result.data.cleanup.deleted.length, 1);
  } finally { f.sqlite.close(); }
});

test('R2 deletion failures persist as retries without rolling back a successfully published gallery', async () => {
  const f = fixture();
  try {
    await f.request({ method: 'POST', body: batch() });
    const remove = f.bucket.delete; f.bucket.delete = async () => { throw new Error('fixture R2 failure'); };
    const result = await f.request({ method: 'POST', body: removeBatch(1) });
    assert.equal(result.status, 200); assert.equal(result.data.gallery.photos.length, 0);
    assert.equal(result.data.cleanup.failed.length, 1); assert.equal(result.data.cleanup.pending, 1); assert.equal(f.objects.size, 1);
    assert.equal((await f.request({ admin: true })).data.pendingCleanup.length, 1);
    f.bucket.delete = remove;
    const retried = await storage(f, { action: 'retry', revision: 2, confirmation: 'DELETE' });
    assert.equal(retried.status, 200); assert.equal(retried.data.deleted.length, 1); assert.equal(retried.data.pending, 0); assert.equal(f.objects.size, 0);
    assert.equal((await readGallery(f.db)).gallery.photos.length, 0);
  } finally { f.sqlite.close(); }
});

test('maintenance protects referenced, hidden, foreign and unrecognized files; previews only confirmed orphans', async () => {
  const f = fixture();
  try {
    const saved = await f.request({ method: 'POST', body: batch(0, { visible: false }) });
    const protectedKey = saved.data.gallery.photos[0].objectKey;
    const orphan = `gallery/${'b'.repeat(64)}.webp`;
    await f.bucket.put(orphan, webp());
    await f.bucket.put('gallery/unknown.jpg', webp()); await f.bucket.put(`music/${'c'.repeat(64)}.webp`, webp());
    const scan = await storage(f);
    assert.equal(scan.status, 200); assert.deepEqual(scan.data.files.map(file => file.key), [orphan]);
    assert.equal(scan.data.files[0].size, 30); assert.ok(scan.data.files[0].uploaded); assert.ok(scan.data.files[0].filename.endsWith('.webp'));
    assert.equal((await storage(f, undefined, { token: '' })).status, 401);
    assert.equal((await storage(f, { action: 'delete', keys: [orphan], revision: 1, confirmation: 'DELETE' }, { origin: 'https://evil.test' })).status, 403);
    for (const body of [
      { action: 'delete', keys: [orphan], revision: 1 },
      { action: 'delete', keys: ['gallery/unknown.jpg'], revision: 1, confirmation: 'DELETE' },
      { action: 'delete', keys: ['../private'], revision: 1, confirmation: 'DELETE' },
      { action: 'delete', keys: [orphan], revision: 0, confirmation: 'DELETE' }
    ]) assert.notEqual((await storage(f, body)).status, 200);
    const result = await storage(f, { action: 'delete', keys: [protectedKey, orphan], revision: 1, confirmation: 'DELETE' });
    assert.equal(result.status, 200); assert.deepEqual(result.data.protected, [protectedKey]);
    assert.deepEqual(result.data.deleted, [orphan]); assert.ok(f.objects.has(protectedKey));
    assert.ok(f.objects.has('gallery/unknown.jpg')); assert.equal(f.objects.size, 3);
  } finally { f.sqlite.close(); }
});

test('saved content drafts, previous publications and schedule links protect gallery objects', async () => {
  const f = fixture();
  try {
    await f.request({ admin: true });
    f.sqlite.exec(readFileSync(new URL('../db/content-schema.sql', import.meta.url), 'utf8'));
    f.sqlite.exec(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
    const keys = ['a', 'b', 'c'].map(char => `gallery/${char.repeat(64)}.webp`);
    for (const key of keys) await f.bucket.put(key, webp());
    f.sqlite.prepare('INSERT INTO site_content (section, draft, previous) VALUES (?, ?, ?)').run('about', JSON.stringify({ text: `/media/${keys[0]}` }), JSON.stringify({ text: `https://test.local/media/${keys[1]}` }));
    f.sqlite.prepare('INSERT INTO schedule (id, events) VALUES (1, ?)').run(JSON.stringify({ events: [{ tickets_url: `https://test.local/media/${keys[2]}` }] }));
    assert.equal((await storage(f)).data.files.length, 0);
    const result = await storage(f, { action: 'delete', keys, revision: 0, confirmation: 'DELETE' });
    assert.equal(result.data.deleted.length, 0); assert.equal(result.data.protected.length, 3); assert.equal(f.objects.size, 3);
  } finally { f.sqlite.close(); }
});

test('a gallery lease prevents racing publication or maintenance deletions', async () => {
  const f = fixture();
  try {
    await f.request({ admin: true });
    const orphan = `gallery/${'b'.repeat(64)}.webp`; await f.bucket.put(orphan, webp());
    f.sqlite.prepare('INSERT INTO gallery_storage_lock (id, token, expires_at) VALUES (1, ?, ?)').run('fixture competing operation', Date.now() + 60000);
    assert.equal((await f.request({ method: 'POST', body: batch() })).status, 409);
    assert.equal((await storage(f, { action: 'delete', keys: [orphan], revision: 0, confirmation: 'DELETE' })).status, 409);
    assert.ok(f.objects.has(orphan)); assert.equal((await readGallery(f.db)).revision, 0);
  } finally { f.sqlite.close(); }
});

test('orphan scans paginate and selected deletions are not blocked by an older retry backlog', async () => {
  const f = fixture();
  try {
    await f.request({ admin: true });
    for (let index = 0; index < 105; index++) await f.bucket.put(`gallery/${index.toString(16).padStart(64, '0')}.webp`, webp());
    const first = await storage(f);
    assert.equal(first.data.files.length, 100); assert.ok(first.data.cursor);
    const second = await storage(f, undefined, { cursor: first.data.cursor });
    assert.equal(second.data.files.length, 5); assert.equal(second.data.cursor, null);
    assert.equal(new Set([...first.data.files, ...second.data.files].map(file => file.key)).size, 105);
    for (const file of first.data.files) f.sqlite.prepare('INSERT INTO gallery_cleanup (object_key, requested_at, last_error) VALUES (?, ?, ?)').run(file.key, '2026-01-01', 'fixture prior failure');
    const selected = second.data.files[0].key;
    const result = await storage(f, { action: 'delete', keys: [selected], revision: 0, confirmation: 'DELETE' });
    assert.deepEqual(result.data.deleted, [selected]); assert.equal(result.data.pending, 100); assert.ok(!f.objects.has(selected));
    assert.equal((await storage(f)).data.pendingTotal, 100);
  } finally { f.sqlite.close(); }
});

test('gallery save and deletion intent roll back together when the queue statement fails', async () => {
  const f = fixture();
  try {
    const saved = await f.request({ method: 'POST', body: batch() });
    const prepare = f.db.prepare;
    f.db.prepare = sql => {
      const statement = prepare(sql);
      if (sql.startsWith('INSERT OR IGNORE INTO gallery_cleanup')) statement.run = async () => { throw new Error('fixture second-statement failure'); };
      return statement;
    };
    const result = await f.request({ method: 'POST', body: removeBatch(1) });
    assert.equal(result.status, 503);
    assert.equal((await readGallery(f.db)).revision, 1);
    assert.equal((await readGallery(f.db)).gallery.photos[0].id, saved.data.gallery.photos[0].id);
    assert.equal(f.objects.size, 1); assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM gallery_cleanup').get().count, 0);
  } finally { f.sqlite.close(); }
});

test('admin categories can be created, renamed and removed without changing photos or public metadata', async () => {
  const f = fixture();
  try {
    const categories = [{ id: 'stage', name: 'Stage' }, { id: 'backstage', name: 'Backstage' }];
    const first = await f.request({ method: 'POST', body: categorize(batch(), categories, 'stage') });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    const photo = first.data.gallery.photos[0];
    assert.equal(photo.categoryId, 'stage');
    const publicGallery = (await f.request({ token: '' })).data.gallery;
    assert.ok(!('categories' in publicGallery)); assert.ok(!('categoryId' in publicGallery.photos[0]));
    const renamed = categories.map(category => ({ ...category, name: category.id === 'stage' ? 'Live shows' : category.name }));
    const save = await f.request({ method: 'POST', body: categorize(batch(1, { id: photo.id, file: null }), renamed, 'stage') });
    assert.equal(save.status, 200); assert.equal(save.data.gallery.categories[0].name, 'Live shows');
    // Older managers omit both category fields. They must not erase assignments.
    const legacy = await f.request({ method: 'POST', body: batch(2, { id: photo.id, file: null }) });
    assert.equal(legacy.status, 200); assert.equal(legacy.data.gallery.photos[0].categoryId, 'stage');
    assert.deepEqual(legacy.data.gallery.categories, renamed);
    const deleted = await f.request({ method: 'POST', body: categorize(batch(3, { id: photo.id, file: null }), [renamed[1]], '') });
    assert.equal(deleted.status, 200); assert.equal(deleted.data.gallery.photos[0].categoryId, '');
    assert.equal(deleted.data.gallery.photos[0].src, photo.src);
    assert.equal(f.objects.size, 1);
    assert.equal((await f.request({ admin: true })).data.gallery.photos.length, 1);
  } finally { f.sqlite.close(); }
});

test('legacy records load as uncategorized; invalid category edits never write images or metadata', async () => {
  const f = fixture();
  try {
    const first = await f.request({ method: 'POST', body: batch() });
    const photo = first.data.gallery.photos[0];
    f.sqlite.prepare('UPDATE gallery_state SET gallery = ? WHERE id = 1').run(JSON.stringify({ version: 1, publication: 'legacy', photos: [{ id: photo.id, caption: 'Original caption', alt: '', visible: true }] }));
    const legacy = await f.request({ admin: true });
    assert.deepEqual(legacy.data.gallery.categories, []); assert.equal(legacy.data.gallery.photos[0].categoryId, '');
    for (const [categories, categoryId] of [
      [[{ id: 'a', name: 'Live' }, { id: 'b', name: ' live ' }], ''],
      [[{ id: 'a', name: ' ' }], ''],
      [[{ id: 'a', name: 'Live' }], 'missing'],
      [Array.from({ length: 31 }, (_, index) => ({ id: `c-${index}`, name: `Category ${index}` })), '']
    ]) {
      assert.equal((await f.request({ method: 'POST', body: categorize(batch(1, { id: photo.id, file: null }), categories, categoryId) })).status, 400);
      assert.equal((await readGallery(f.db)).gallery.publication, 'legacy'); assert.equal(f.objects.size, 1);
    }
  } finally { f.sqlite.close(); }
});

test('gallery requires auth for private reads and writes; authenticated login initializes its own table', async () => {
  const f = fixture();
  try {
    assert.equal((await f.request({ admin: true, token: '' })).status, 401);
    assert.equal((await f.request({ method: 'POST', token: '', body: batch() })).status, 401);
    assert.equal((await f.request({ method: 'DELETE' })).status, 405);
    const loaded = await f.request({ admin: true });
    assert.equal(loaded.status, 200); assert.equal(loaded.data.revision, 0); assert.equal(loaded.data.configured, true);
    assert.deepEqual(loaded.data.gallery, emptyGallery());
    const publicResult = await f.request({ token: '' });
    assert.equal(publicResult.status, 200); assert.ok(!('revision' in publicResult.data));
    assert.equal((await f.request({ method: 'POST', body: batch(), origin: 'https://evil.test' })).status, 403);
    assert.equal(f.objects.size, 0);
  } finally { f.sqlite.close(); }
});

test('R2 publication is live after a single metadata commit; hidden metadata stays out of public responses', async () => {
  const f = fixture();
  try {
    const saved = await f.request({ method: 'POST', body: batch() });
    assert.equal(saved.status, 200); assert.equal(saved.data.revision, 1); assert.equal(saved.data.gallery.photos.length, 1);
    const photo = saved.data.gallery.photos[0]; assert.match(photo.id, /^[a-f0-9]{64}$/); assert.equal(photo.src, photoSource(photo.id));
    assert.equal(f.objects.size, 1); assert.equal([...f.objects.values()][0].options.httpMetadata.contentType, 'image/webp');
    const live = (await f.request({ token: '' })).data.gallery;
    assert.equal(live.publication, saved.data.gallery.publication);
    const hidden = await f.request({ method: 'POST', body: batch(1, { id: photo.id, file: null, visible: false }) });
    assert.equal(hidden.status, 200); assert.equal((await f.request({ token: '' })).data.gallery.photos.length, 0);
    assert.equal((await f.request({ admin: true })).data.gallery.photos.length, 1);
    assert.equal((await f.request({ method: 'POST', body: batch(1) })).status, 409);
    assert.equal(f.objects.size, 1);
    const empty = new FormData(); empty.set('revision', '2'); empty.set('metadata', JSON.stringify(emptyGallery()));
    assert.equal((await f.request({ method: 'POST', body: empty })).status, 200);
    assert.equal((await f.request()).data.gallery.photos.length, 0);
    assert.equal(f.objects.size, 1, 'Removing a photo does not permanently delete its stored object');
  } finally { f.sqlite.close(); }
});

test('invalid batches are rejected before storage writes', async () => {
  const f = fixture();
  try {
    for (const options of [{ bytes: Buffer.from('<svg onload="alert(1)">') }, { bytes: webp(3000, 1) }, { bytes: Buffer.alloc(2 * 1024 * 1024 + 1) }]) {
      assert.equal((await f.request({ method: 'POST', body: batch(0, options) })).status, 400);
      assert.equal(f.objects.size, 0);
    }
    const extra = batch(); extra.set('bad-path', new Blob(['unexpected']), 'extra.webp');
    assert.equal((await f.request({ method: 'POST', body: extra })).status, 400);
    const tooLarge = await f.request({ method: 'POST', body: batch(), headers: { 'Content-Length': String(14 * 1024 * 1024) } });
    assert.equal(tooLarge.status, 413);
    const malformed = batch(); malformed.set('revision', 'not-a-revision');
    assert.equal((await f.request({ method: 'POST', body: malformed })).status, 400);
    assert.equal(f.objects.size, 0);
  } finally { f.sqlite.close(); }
});

test('still photos with color profiles publish; descriptive metadata is stripped before hashing and storage', async () => {
  const f = fixture();
  try {
    const base = readFileSync(new URL('../public/assets/road-west-light.webp', import.meta.url));
    const profile = chunk('ICCP', Buffer.from('fixture color profile'));
    const expected = extendedWebp({ base, before: [profile] });
    const bytes = extendedWebp({ base, flags: 0x2c, before: [profile], after: [
      chunk('EXIF', Buffer.from('fixture private camera metadata')),
      chunk('XMP ', Buffer.from('fixture descriptive metadata')),
      chunk('TEST', Buffer.from('fixture application metadata'))
    ] });
    const saved = await f.request({ method: 'POST', body: batch(0, { bytes, alt: '', caption: '' }) });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const photo = saved.data.gallery.photos[0];
    const stored = f.objects.get(`gallery/${photo.id}.webp`).bytes;
    assert.deepEqual(Buffer.from(stored), expected, 'Keep the profile and encoded pixels; drop descriptive metadata');
    assert.deepEqual(validateWebp(stored), stored, 'Normalization is stable when a saved photo is reused');
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256', expected)).toString('hex');
    assert.equal(photo.id, hash);
    assert.equal((await f.request({ admin: true })).data.gallery.photos[0].id, hash);
    assert.equal((await f.request({ token: '' })).data.gallery.photos[0].id, hash);
  } finally { f.sqlite.close(); }
});

test('animation, incomplete chunks and oversized extended images remain blocked before storage writes', async () => {
  const f = fixture();
  try {
    const incomplete = extendedWebp({ flags: 0, after: [chunk('EXIF', Buffer.from('fixture'))] });
    incomplete.writeUInt32LE(1000, incomplete.length - 12);
    for (const bytes of [
      extendedWebp({ flags: 0x02 }),
      extendedWebp({ flags: 0, after: [chunk('ANIM', Buffer.alloc(6))] }),
      extendedWebp({ flags: 0, after: [chunk('ANMF', Buffer.alloc(16))] }),
      extendedWebp({ flags: 0, base: webp(3000, 1) }),
      extendedWebp({ flags: 0, after: [webp().subarray(12)] }),
      incomplete
    ]) {
      const result = await f.request({ method: 'POST', body: batch(0, { bytes }) });
      assert.equal(result.status, 400, JSON.stringify(result.data));
      assert.equal(f.objects.size, 0);
    }
  } finally { f.sqlite.close(); }
});

test('storage failures and racing saves preserve the live gallery', async () => {
  const f = fixture();
  try {
    await f.db.prepare(GALLERY_SCHEMA).run();
    const metadata = { ...emptyGallery(), photos: [{ id: '', file: 'photo-0', visible: true, alt: 'Fixture', caption: '' }] };
    const files = new Map([['photo-0', new Blob([webp()])]]);
    await assert.rejects(publishGallery({ db: f.db, bucket: { async put() { throw new Error('fixture failure'); } }, revision: 0, metadata, files }));
    assert.equal((await readGallery(f.db)).revision, 0);
    const competing = { ...emptyGallery(), publication: 'competing-publication' };
    const racingBucket = { ...f.bucket, async put(...args) {
      f.sqlite.prepare('INSERT INTO gallery_state (id, gallery, revision) VALUES (1, ?, 1)').run(JSON.stringify(competing));
      return f.bucket.put(...args);
    } };
    await assert.rejects(publishGallery({ db: f.db, bucket: racingBucket, revision: 0, metadata, files }), error => error.status === 409);
    assert.equal((await readGallery(f.db)).gallery.publication, 'competing-publication');
  } finally { f.sqlite.close(); }
});

test('media route restricts object paths and returns WebP headers, ETags, and HEAD responses', async () => {
  const f = fixture();
  const id = 'a'.repeat(64) + '.webp';
  const get = (name, options) => mediaRequest({ env: f.env, params: { id: name }, request: new Request(`https://test.local/media/gallery/${id}`, options) });
  try {
    await f.bucket.put(`gallery/${id}`, webp());
    const result = await get(id); assert.equal(result.status, 200); assert.equal(result.headers.get('Content-Type'), 'image/webp');
    assert.equal(result.headers.get('X-Content-Type-Options'), 'nosniff'); assert.deepEqual(new Uint8Array(await result.arrayBuffer()), new Uint8Array(webp()));
    assert.equal((await get(id, { headers: { 'If-None-Match': '"fixture"' } })).status, 304);
    assert.equal(await (await get(id, { method: 'HEAD' })).text(), '');
    assert.equal((await get('../private')).status, 404); assert.equal((await get('b'.repeat(64) + '.webp')).status, 404);
    assert.equal((await get(id, { method: 'POST' })).status, 405);
    assert.throws(() => validateWebp(Buffer.from('not a photo')));
  } finally { f.sqlite.close(); }
});


test('visible photos can publish without descriptions and survive an authenticated reload', async () => {
  const f = fixture();
  try {
    const bytes = readFileSync(new URL('../public/assets/road-west-light.webp', import.meta.url));
    const saved = await f.request({ method: 'POST', body: batch(0, { alt: '', caption: '', bytes }) });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const reloaded = await f.request({ admin: true });
    assert.equal(reloaded.data.gallery.photos.length, 1);
    assert.equal(reloaded.data.gallery.photos[0].alt, '');
    assert.equal(reloaded.data.gallery.photos[0].caption, '');
    assert.equal((await f.request({ token: '' })).data.gallery.photos.length, 1);
    const image = await mediaRequest({ env: f.env, params: { id: saved.data.gallery.photos[0].id + '.webp' }, request: new Request('https://test.local' + saved.data.gallery.photos[0].src) });
    assert.equal(image.status, 200);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
  } finally { f.sqlite.close(); }
});
