import { confirmAction } from './confirm.js';

export function initStorageManager({ getKey, canOperate }) {
  const $ = id => document.getElementById(id);
  let files = [], cursor, revision, pendingTotal = 0, busy = false, preview = true;
  const status = message => { $('storage-status').textContent = message; };
  async function api(body, page) {
    const response = await fetch(`/api/gallery-storage${page ? `?cursor=${encodeURIComponent(page)}` : ''}`, {
      method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(60000),
      headers: { Authorization: `Bearer ${getKey()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const result = await response.json().catch(() => ({ error: 'Storage maintenance is unavailable.' }));
    if (!response.ok || result.error) throw new Error(result.error || 'Could not connect to photo storage.');
    return result;
  }
  function buttons() {
    $('storage-scan').disabled = preview || busy;
    $('storage-more').hidden = !cursor; $('storage-more').disabled = busy;
    $('storage-delete-selected').disabled = preview || busy || !files.length;
    $('storage-delete-all').disabled = preview || busy || !files.length || Boolean(cursor);
    $('storage-retry').hidden = !pendingTotal; $('storage-retry').disabled = busy;
    $('gallery-publish').disabled ||= busy;
  }
  function render() {
    $('storage-files').replaceChildren();
    for (const file of files) {
      const label = document.createElement('label'); label.className = 'storage-file';
      const check = document.createElement('input'); check.type = 'checkbox'; check.value = file.key; check.setAttribute('aria-label', `Select ${file.filename}`);
      const thumbnail = document.createElement('img'); thumbnail.className = 'storage-thumbnail'; thumbnail.alt = ''; thumbnail.loading = 'lazy'; thumbnail.src = `/media/${file.key}`;
      thumbnail.addEventListener('error', () => { thumbnail.hidden = true; });
      const text = document.createElement('span'); text.textContent = file.filename;
      const detail = document.createElement('small');
      detail.textContent = `${(file.size / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} KB · ${file.uploaded ? new Date(file.uploaded).toLocaleString() : 'Upload date unavailable'}`;
      text.append(detail);
      if (file.error) { const error = document.createElement('small'); error.className = 'file-error'; error.textContent = file.error; text.append(error); }
      label.append(check, thumbnail, text); $('storage-files').append(label);
    }
    buttons();
  }
  async function scan(append = false) {
    const result = await api(undefined, append ? cursor : undefined);
    if (append && result.revision !== revision) throw new Error('The gallery changed during the scan. Start a new scan.');
    files = append ? [...files, ...result.files] : result.files;
    cursor = result.cursor; revision = result.revision; pendingTotal = result.pendingTotal;
    render(); status(`${files.length} orphaned gallery file${files.length === 1 ? '' : 's'} found${cursor ? ' so far. Load the remaining results before deleting all.' : '.'}${pendingTotal ? ` ${pendingTotal} confirmed deletion${pendingTotal === 1 ? '' : 's'} pending; use Retry confirmed deletions.` : ''}`);
  }
  async function run(task) {
    if (preview || busy || !canOperate()) return;
    busy = true; buttons();
    // Lock all gallery edits while a confirmed storage operation is in flight.
    $('gallery-editor').inert = true;
    try { await task(); }
    catch (error) { status(error.message); }
    finally { busy = false; $('gallery-editor').inert = false; buttons(); window.dispatchEvent(new CustomEvent('gallery-storage-idle', { detail: { pending: Number.isSafeInteger(revision) ? pendingTotal : null } })); }
  }
  async function remove(all = false, retry = false) {
    const keys = all ? files.map(file => file.key) : [...$('storage-files').querySelectorAll('input:checked')].map(input => input.value);
    if (!retry && !keys.length) { status('Select the orphaned files you want to permanently delete.'); return; }
    if (!await confirmAction({ title: retry ? 'Retry confirmed deletions?' : 'Permanently delete orphaned files?',
      message: retry ? 'Retry files whose earlier confirmed deletion could not finish. Referenced photos will be protected.' : `Permanently delete ${keys.length} confirmed orphaned gallery file${keys.length === 1 ? '' : 's'}? This cannot be undone. Every file will be checked again against the saved gallery before deletion.`,
      confirmLabel: retry ? 'Retry deletions' : 'Delete permanently', danger: true, requiredText: 'DELETE' })) return;
    await run(async () => {
      let deleted = 0, failed = 0, protectedCount = 0;
      const batches = retry ? [null] : Array.from({ length: Math.ceil(keys.length / 10) }, (_, index) => keys.slice(index * 10, index * 10 + 10));
      for (const batch of batches) {
        status('Deleting confirmed gallery files…');
        const result = await api({ action: retry ? 'retry' : 'delete', keys: batch, revision, confirmation: 'DELETE' });
        deleted += result.deleted.length; failed += result.failed.length; protectedCount += result.protected.length;
      }
      await scan();
      status(`${deleted} file${deleted === 1 ? '' : 's'} deleted permanently. ${protectedCount ? `${protectedCount} referenced file(s) protected. ` : ''}${failed || pendingTotal ? 'Some deletions remain pending. Review the errors and retry confirmed deletions.' : 'Storage scan is up to date.'}`);
    });
  }
  $('storage-scan').addEventListener('click', () => run(() => scan()));
  $('storage-more').addEventListener('click', () => run(() => scan(true)));
  $('storage-delete-selected').addEventListener('click', () => remove());
  $('storage-delete-all').addEventListener('click', () => remove(true));
  $('storage-retry').addEventListener('click', () => remove(false, true));
  return {
    isBusy: () => busy,
    reset(isPreview = true) { preview = isPreview; files = []; cursor = null; revision = undefined; pendingTotal = 0; render(); status(preview ? 'Sign in to inspect gallery storage.' : 'Scan storage to preview orphaned gallery files. No files are deleted by a scan.'); }
  };
}
