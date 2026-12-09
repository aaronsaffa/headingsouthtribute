import { defaults, validateContent } from '../assets/content-core.js';
import { renderContent } from '../assets/content-render.js';
import { MAX_PHOTOS, photoSource, validateGallery, validateCategories } from '../assets/gallery-core.js?v=20261209-design2';
import { confirmAction } from './confirm.js';
import { initStorageManager } from './storage-manager.js';

const $ = id => document.getElementById(id);
const node = (tag, text, className) => { const item = document.createElement(tag); if (text) item.textContent = text; if (className) item.className = className; return item; };
const sections = ['music', 'about', 'contact', 'follow'];
const names = { music: 'Music', about: 'About', contact: 'Contact', follow: 'Follow', gallery: 'Gallery' };

// Files and browser-only drafts live outside localStorage. No manager credentials are persisted.
function browserDraft(key, value) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('heading-south-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onerror = () => reject(new Error('Browser draft storage is unavailable. Keep this tab open or enable site storage.'));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('drafts', value === undefined ? 'readonly' : 'readwrite');
      const op = value === undefined ? tx.objectStore('drafts').get(key) : tx.objectStore('drafts').put(value, key);
      tx.oncomplete = () => { db.close(); resolve(op.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(new Error('Could not save the browser draft. Storage may be full or disabled.')); };
    };
  });
}

export function initContentManager({ getKey }) {
  let preview = false, active = false, generation = 0, data = defaults(), photos = [], states = {}, dirty = new Set(), working = false;
  let galleryBusy = false, categories = [], cleanupWarning = '';
  let galleryState = { configured: false }, staleGallery = false;
  const storage = initStorageManager({ getKey, canOperate: () => {
    if (working || galleryBusy || !active) return false;
    if (galleryDiffers()) { $('storage-status').textContent = 'Publish or reload your gallery edits before running storage maintenance.'; return false; }
    return true;
  } });
  window.addEventListener('gallery-storage-idle', event => {
    setButtons();
    if (event.detail?.pending === 0) { cleanupWarning = ''; void checkPublication(); }
  });
  const say = text => { $('message').textContent = text; };
  const mark = section => { dirty.add(section); status(section, 'Unsaved changes'); };
  function status(section, text) { const out = document.querySelector(`[data-state="${section}"]`); if (out) out.textContent = text; }
  function releasePhotos() { for (const photo of photos) if (photo.blob && photo.src) URL.revokeObjectURL(photo.src); }
  function setButtons() {
    for (const button of document.querySelectorAll('[data-content-action]')) {
      const section = button.dataset.section, action = button.dataset.contentAction;
      button.disabled = working || (action !== 'preview' && !preview && states[section]?.revision === undefined) || (action === 'restore' && (preview || !states[section]?.canRestore));
    }
    for (const panel of ['gallery', 'music', 'details']) $(`${panel}-panel`).inert = working;
    $('gallery-editor').inert = working || galleryBusy || storage.isBusy();
    $('gallery-publish').disabled = working || galleryBusy || storage.isBusy() || preview || staleGallery || !galleryState.configured || !Number.isSafeInteger(galleryState.revision);
    $('gallery-publish').hidden = preview;
    $('gallery-reload').hidden = preview;
    $('gallery-reload').disabled = working || galleryBusy || !galleryState.configured;
  }
  async function api(method = 'GET', body) {
    const response = await fetch('/api/content?admin=1', { method, cache: 'no-store', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${getKey()}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json().catch(() => ({ error: 'Content storage is not available here. Use Explore preview to try the editors locally.' }));
    if (!response.ok) throw new Error(result.error || 'Could not connect to content storage.');
    return result;
  }
  async function galleryApi(body) {
    const response = await fetch('/api/gallery?admin=1', { method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(body ? 120000 : 30000), headers: { Authorization: `Bearer ${getKey()}` }, ...(body ? { body } : {}) });
    const result = await response.json().catch(() => ({ error: 'Gallery publishing is not available here. Browser drafts still work.' }));
    if (!response.ok || result.error) throw new Error(result.error || `Could not connect to the saved gallery (HTTP ${response.status}).`);
    return result;
  }
  function loadPhotos(items, groups = categories) {
    categories = groups.map(category => ({ ...category }));
    releasePhotos(); photos = items.map(photo => ({ ...photo, categoryId: photo.categoryId || '', src: photo.blob ? URL.createObjectURL(photo.blob) : photoSource(photo.id) })); renderGallery();
  }
  function galleryDiffers() {
    const comparable = items => items.map(({ id = '', caption, alt, visible, categoryId = '' }) => ({ id, caption, alt, visible, categoryId }));
    return JSON.stringify(comparable(photos)) !== JSON.stringify(comparable(galleryState.gallery?.photos || [])) || JSON.stringify(categories) !== JSON.stringify(galleryState.gallery?.categories || []);
  }
  async function checkPublication(publication = galleryState.gallery?.publication, attempts = 1) {
    if (!publication) return;
    const session = generation;
    $('gallery-check').hidden = false;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (!active || generation !== session || galleryState.gallery?.publication !== publication) return;
      try {
        const response = await fetch('/api/gallery', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
        if (response.ok && (await response.json()).gallery?.publication === publication) {
          if (generation !== session || galleryState.gallery?.publication !== publication) return;
          status('gallery', (galleryDiffers() ? 'Last publication is live · this browser draft has unpublished changes' : 'Gallery is live on the website') + cleanupWarning); $('gallery-check').hidden = true; return;
        }
      } catch { /* A failed check never marks a publication live. */ }
      if (attempt + 1 < attempts) await new Promise(resolve => setTimeout(resolve, 8000));
    }
    if (generation === session && galleryState.gallery?.publication === publication) status('gallery', 'Saved to photo storage · public view not confirmed yet. Select Check publication to check again.');
  }
  $('gallery-check').addEventListener('click', () => checkPublication());
  $('gallery-publish').addEventListener('click', async () => {
    if (working || galleryBusy || storage.isBusy() || preview || staleGallery || !galleryState.configured || !Number.isSafeInteger(galleryState.revision)) return;
    const form = new FormData();
    try {
      const items = photos.map((photo, index) => {
        const file = photo.blob && !photo.uploaded ? `photo-${index}` : null;
        if (file) form.append(file, photo.blob, `${file}.webp`);
        return { id: photo.id || '', caption: photo.caption, alt: photo.alt, visible: photo.visible, categoryId: photo.categoryId || '', file };
      });
      const metadata = validateGallery({ version: 1, publication: '', photos: items, categories }, { allowFiles: true });
      if (items.filter(item => item.file).length > 10) throw new Error('Publish up to 10 new photos at a time.');
      form.append('metadata', JSON.stringify(metadata));
      form.append('revision', galleryState.revision);
    } catch (error) {
      status('gallery', error.message);
      say(error.message);
      return;
    }

    const retained = new Set(photos.map(photo => photo.id));
    const removedCount = galleryState.gallery.photos.filter(photo => !retained.has(photo.id)).length;
    if (!await confirmAction({ title: removedCount ? 'Publish and permanently delete photos?' : 'Publish gallery?',
      message: removedCount ? `Publish this gallery and permanently delete ${removedCount} removed photo${removedCount === 1 ? '' : 's'} from storage? This cannot be undone. Replacement photos are saved first. Hidden photos remain in storage.` : 'Visitors will see this version when they next load the page. Your photos and gallery details will be saved together.',
      confirmLabel: removedCount ? 'Publish and delete permanently' : 'Publish gallery', danger: Boolean(removedCount), requiredText: removedCount ? 'DELETE' : '' })) return;
    form.append('deleteRemoved', removedCount ? '1' : '0');
    if (removedCount) form.append('deletionConfirmation', 'DELETE');
    const session = generation;
    working = true;
    setButtons();
    status('gallery', 'Saving your photo batch…');
    try {
      // Retain the selected files if the network fails or this page is refreshed.
      try { await browserDraft('manager-gallery', { baseRevision: galleryState.revision, categories, photos: photos.map(({ src, ...photo }) => photo) }); }
      catch { /* Browser storage is optional; it must not prevent publishing. */ }
      if (generation !== session) return;
      const result = await galleryApi(form); if (generation !== session) return;
      // Keep local previews while checking the public view of the saved publication.
      photos = result.gallery.photos.map((photo, index) => ({ ...photo, src: photos[index].src, ...(photos[index].blob ? { blob: photos[index].blob } : {}) }));
      galleryState = { configured: true, ...result }; dirty.delete('gallery');
      cleanupWarning = result.cleanup?.pending ? ' · Some permanent deletions are pending. Open storage maintenance to retry.' : result.cleanup?.protected?.length ? ' · Some files were kept because other saved content references them.' : '';
      categories = result.gallery.categories;
      // Uploaded blobs no longer need to be uploaded again in subsequent edits.
      for (const photo of photos) photo.uploaded = true;
      try { await browserDraft('manager-gallery', { baseRevision: result.revision, categories, photos: photos.map(({ src, ...photo }) => photo) }); }
      catch { say('Gallery published, but the browser draft could not be updated.'); }
      status('gallery', 'Gallery published · checking the public view'); renderGallery();
      void checkPublication(result.gallery.publication, 3);
    } catch (error) { if (generation === session) { status('gallery', error.message + ' Publication was not confirmed.'); say(error.message); } }
    finally { working = false; setButtons(); }
  });
  $('gallery-reload').addEventListener('click', async () => {
    if (working || galleryBusy || storage.isBusy() || preview) return;
    if (!await confirmAction({ title: 'Reload saved gallery?', message: 'This replaces your current gallery draft on this device with the published version.', confirmLabel: 'Reload gallery' })) return;
    working = true; setButtons(); const session = generation;
    try {
      const result = await galleryApi(); if (generation !== session) return;
      if (!result.configured) throw new Error(result.message);
      galleryState = result; staleGallery = false; loadPhotos(result.gallery.photos, result.gallery.categories || []); dirty.delete('gallery');
      cleanupWarning = result.pendingCleanup?.length ? ' · Some permanent deletions are pending. Open storage maintenance to retry.' : '';
      await browserDraft('manager-gallery', { baseRevision: result.revision, categories, photos: result.gallery.photos });
      status('gallery', 'Saved gallery loaded'); void checkPublication();
    } catch (error) { say(error.message); }
    finally { working = false; setButtons(); }
  });
  function field(label, value, change, { type = 'text', max = 500, placeholder = '' } = {}) {
    const wrap = node('label', label); const input = node('input'); input.type = type; input.value = value;
    input.maxLength = max; input.placeholder = placeholder;
    input.addEventListener('input', () => { input.setCustomValidity(''); change(input.value); }); wrap.append(input); return wrap;
  }
  function button(label, action, disabled = false) { const b = node('button', label, 'secondary'); b.type = 'button'; b.disabled = disabled; b.addEventListener('click', action); return b; }
  function orderActions(items, index, section, render) {
    const actions = node('div', null, 'card-actions');
    const move = offset => { [items[index], items[index + offset]] = [items[index + offset], items[index]]; mark(section); render(); const cards = section === 'gallery' ? $('gallery-list') : $('music-list'); cards.children[index + offset]?.querySelector('button')?.focus(); };
    actions.append(button('Move up', () => move(-1), index === 0), button('Move down', () => move(1), index === items.length - 1), button('Remove', async () => {
      if (!await confirmAction({ title: section === 'gallery' ? 'Remove photo from draft?' : 'Remove music entry?', message: section === 'gallery' ? 'The photo will leave this draft. When you publish, you will be asked to confirm permanent deletion of any removed saved photo.' : 'This removes the entry from your draft. Publish the music page when ready.', confirmLabel: 'Remove from draft' })) return;
      if (section === 'gallery' && items[index].blob) URL.revokeObjectURL(items[index].src);
      items.splice(index, 1); mark(section); render();
    })); return actions;
  }
  function visibleField(item, section) {
    const label = node('label', section === 'gallery' ? 'Show in gallery' : 'Show on music page', 'check');
    const input = node('input'); input.type = 'checkbox'; input.checked = item.visible;
    input.addEventListener('change', () => { item.visible = input.checked; mark(section); }); label.prepend(input); return label;
  }
  function renderMusic() {
    $('music-list').replaceChildren(); $('music-empty').hidden = data.music.tracks.length > 0;
    data.music.tracks.forEach((track, index) => {
      const card = node('article'); card.append(node('h3', `Music entry ${index + 1}`));
      const grid = node('div', null, 'grid');
      grid.append(field('Title', track.title, value => { track.title = value; mark('music'); }, { max: 160, placeholder: 'Track or playlist title' }), field('SoundCloud link', track.url, value => { track.url = value; mark('music'); }, { type: 'url', max: 1000, placeholder: 'https://soundcloud.com/…' }));
      card.append(grid, visibleField(track, 'music'), orderActions(data.music.tracks, index, 'music', renderMusic)); $('music-list').append(card);
    });
  }
  function renderGallery() {
    renderCategories();
    $('gallery-list').replaceChildren(); $('gallery-empty').hidden = photos.length > 0;
    $('gallery-count').textContent = `${photos.length} photo${photos.length === 1 ? '' : 's'}`;
    photos.forEach((photo, index) => {
      const card = node('article'); const image = node('img'); image.src = photo.src; image.alt = photo.alt || 'Selected photo preview';
      const description = field('Image description (optional)', photo.alt, value => { photo.alt = value; mark('gallery'); }, { placeholder: 'Describe what is shown in this photo' });
      description.querySelector('input').dataset.imageDescription = '';
      const category = node('label', 'Category (optional)');
      const select = node('select'); select.dataset.photoCategory = String(index);
      select.addEventListener('change', () => { photo.categoryId = select.value; mark('gallery'); }); category.append(select);
      const replacement = node('input'); replacement.type = 'file'; replacement.accept = 'image/jpeg,image/png,image/webp'; replacement.hidden = true;
      replacement.addEventListener('change', async () => {
        const file = replacement.files[0]; if (!file || working || galleryBusy || storage.isBusy()) return;
        galleryBusy = true; setButtons(); const session = generation;
        status('gallery', 'Preparing replacement photo…');
        try {
          const blob = await preparePhoto(file); if (generation !== session) return;
          if (photo.blob) URL.revokeObjectURL(photo.src);
          photos[index] = { ...photo, id: '', objectKey: undefined, uploaded: false, blob, src: URL.createObjectURL(blob) };
          mark('gallery'); renderGallery();
          status('gallery', 'Replacement ready in this draft. The previous file stays in storage until you confirm and publish.');
        } catch (error) { if (generation === session) status('gallery', error.message); }
        finally { galleryBusy = false; setButtons(); if (generation === session) $('gallery-list').children[index]?.querySelector('[data-replace-photo]')?.focus(); }
      });
      const replace = button('Replace photo', () => replacement.click()); replace.dataset.replacePhoto = '';
      card.append(image, replace, replacement, field('Caption (optional)', photo.caption, value => { photo.caption = value; mark('gallery'); }), description, category, visibleField(photo, 'gallery'), orderActions(photos, index, 'gallery', renderGallery)); $('gallery-list').append(card);
    });
    refreshCategoryChoices();
  }
  function refreshCategoryChoices() {
    for (const select of document.querySelectorAll('[data-photo-category]')) {
      const selected = photos[Number(select.dataset.photoCategory)].categoryId || '';
      select.replaceChildren(Object.assign(node('option', 'Uncategorized'), { value: '' }), ...categories.map(category => Object.assign(node('option', category.name), { value: category.id })));
      select.value = selected;
    }
  }
  function renderCategories() {
    $('category-count').textContent = `(${categories.length})`;
    $('category-list').replaceChildren();
    categories.forEach((category, index) => {
      const row = node('div', null, 'category-row');
      const remove = button('Remove', async () => {
        if (!await confirmAction({ title: 'Remove photo category?', message: `Remove “${category.name}”? Its photos remain in the gallery as uncategorized. Save the gallery to retain this change.`, confirmLabel: 'Remove category' })) return;
        categories.splice(index, 1);
        for (const photo of photos) if (photo.categoryId === category.id) photo.categoryId = '';
        mark('gallery'); renderCategories(); refreshCategoryChoices(); $('category-name').focus();
      });
      remove.setAttribute('aria-label', `Remove category ${category.name}`);
      const label = field(`Category ${index + 1} name`, category.name, value => {
        category.name = value; remove.setAttribute('aria-label', `Remove category ${value}`); refreshCategoryChoices(); mark('gallery');
      }, { max: 60 });
      row.append(label, remove); $('category-list').append(row);
    });
  }
  $('category-add').addEventListener('click', () => {
    const input = $('category-name');
    try {
      categories = validateCategories([...categories, { id: crypto.randomUUID(), name: input.value }]);
      input.value = ''; input.setCustomValidity(''); mark('gallery'); renderCategories(); refreshCategoryChoices(); input.focus();
    } catch (error) { input.setCustomValidity(error.message); input.reportValidity(); input.focus(); }
  });
  $('category-name').addEventListener('input', () => $('category-name').setCustomValidity(''));
  $('category-name').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); $('category-add').click(); } });
  function fillDetails() {
    for (const [id, section, key] of [['about-text', 'about', 'text'], ['contact-intro', 'contact', 'intro'], ['contact-email', 'contact', 'email'], ['contact-phone', 'contact', 'phone']]) $(id).value = data[section][key];
    for (const name of Object.keys(data.follow)) $(`follow-${name}`).value = data.follow[name];
  }
  function showPanel(name) {
    for (const panel of ['schedule', 'gallery', 'music', 'details']) $(`${panel}-panel`).hidden = name !== panel;
    for (const b of document.querySelectorAll('[data-panel]')) { if (b.dataset.panel === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  }
  function showPreview(section) {
    try {
      const content = section === 'gallery' ? { photos } : validateContent(section, data[section]);
      $('preview-title').textContent = `${names[section]} preview`;
      $('preview-body').className = '';
      renderContent($('preview-body'), section, content); $('content-preview').showModal();
    } catch (error) { say(error.message); }
  }
  async function action(section, actionName) {
    if (working || !active) return;
    if (actionName === 'preview') { showPreview(section); return; }
    if (actionName === 'reload' && dirty.has(section) && !confirm(`Discard unsaved ${names[section]} edits and reload the saved draft?`)) return;
    if (actionName === 'restore' && !confirm('Restore the previous published version? This immediately changes this page on the website and replaces its current draft.')) return;
    if (actionName === 'publish' && !confirm(`Publish ${names[section]}? Visitors will see this version when they load the page. Blank fields and hidden entries will not appear.`)) return;
    working = true; setButtons(); const session = generation;
    try {
      if (preview) {
        if (actionName === 'reload') data[section] = await browserDraft(`preview-${section}`) || defaults()[section];
        else {
          data[section] = validateContent(section, data[section]);
          await browserDraft(`preview-${section}`, data[section]);
        }
        if (generation !== session) return;
        status(section, actionName === 'reload' ? 'Browser draft reloaded' : 'Saved in this browser only · website unchanged');
      } else {
        if (actionName !== 'reload') await api('PUT', { section, action: actionName, content: actionName === 'restore' ? undefined : validateContent(section, data[section]), revision: states[section].revision });
        const result = await api(); if (generation !== session) return;
        states[section] = result.sections[section];
        data[section] = states[section].draft || defaults()[section];
        status(section, actionName === 'save' ? 'Draft saved · not published' : actionName === 'publish' ? 'Published on the website' : actionName === 'restore' ? 'Previous version restored on the website' : 'Saved draft reloaded');
      }
      dirty.delete(section); renderMusic(); fillDetails();
    } catch (error) { if (generation === session) say(error.message); }
    finally { working = false; setButtons(); }
  }
  for (const section of sections) {
    const area = document.querySelector(`[data-content-actions="${section}"]`);
    const state = node('p', 'Sign in or explore preview to begin.', 'content-state'); state.dataset.state = section; state.setAttribute('role', 'status');
    const actions = node('div', null, 'actions');
    for (const [actionName, label] of [['save', 'Save draft'], ['preview', 'Preview'], ['publish', 'Publish'], ['reload', 'Reload saved'], ['restore', 'Restore previous']]) {
      const b = button(label, () => action(section, actionName));
      b.dataset.section = section; b.dataset.contentAction = actionName;
      if (['save', 'publish'].includes(actionName)) b.className = ''; actions.append(b);
    }
    area.append(actions, state);
  }
  for (const [id, section, key] of [['about-text', 'about', 'text'], ['contact-intro', 'contact', 'intro'], ['contact-email', 'contact', 'email'], ['contact-phone', 'contact', 'phone']]) $(id).addEventListener('input', () => { data[section][key] = $(id).value; mark(section); });
  for (const name of Object.keys(data.follow)) {
    const label = field(name[0].toUpperCase() + name.slice(1), '', value => { data.follow[name] = value; mark('follow'); }, { type: 'url', max: 1000 });
    label.querySelector('input').id = `follow-${name}`; $('social-fields').append(label);
  }
  document.querySelectorAll('[data-panel]').forEach(b => b.addEventListener('click', () => showPanel(b.dataset.panel)));
  $('preview-close').addEventListener('click', () => $('content-preview').close());
  $('gallery-preview').addEventListener('click', () => showPreview('gallery'));
  $('music-add').addEventListener('click', () => {
    if (data.music.tracks.length >= 30) { say('Add up to 30 music entries.'); return; }
    data.music.tracks.push({ title: '', url: '', visible: true }); mark('music'); renderMusic(); $('music-list').lastElementChild.querySelector('input').focus();
  });
  async function preparePhoto(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) throw new Error('Use JPG, PNG, or WebP up to 12 MB.');
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    try { canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); }
    finally { bitmap.close(); }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .85));
    if (!blob) throw new Error('Image conversion failed.');
    if (blob.size > 2 * 1024 * 1024) throw new Error('The optimized image is too large.');
    return blob;
  }
  $('gallery-files').addEventListener('change', async () => {
    const files = [...$('gallery-files').files]; $('gallery-files').value = '';
    if (galleryBusy) return;
    galleryBusy = true; $('gallery-files').disabled = true; $('gallery-save').disabled = true;
    const session = generation, errors = [];
    say('Preparing photo previews…');
    try {
      for (const file of files) {
        if (photos.length >= MAX_PHOTOS) { errors.push(`The gallery supports up to ${MAX_PHOTOS} photos.`); break; }
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) { errors.push(`${file.name}: use JPG, PNG, or WebP up to 12 MB.`); continue; }
        try {
          const blob = await preparePhoto(file);
          if (generation !== session) return;
          photos.push({ blob, caption: '', alt: '', visible: true, categoryId: '', src: URL.createObjectURL(blob) }); mark('gallery');
        } catch { errors.push(`${file.name}: this image could not be opened.`); }
      }
      if (generation === session) { renderGallery(); say(errors.length ? errors.join(' ') : 'Photos added to the draft. Save the browser draft or publish the gallery.'); }
    } finally { galleryBusy = false; $('gallery-files').disabled = false; $('gallery-save').disabled = false; setButtons(); }
  });
  $('gallery-save').addEventListener('click', async () => {
    if (galleryBusy || working || !active) return;
    const session = generation;
    working = true; setButtons();
    try {
      validateCategories(categories);
      await browserDraft(preview ? 'preview-gallery' : 'manager-gallery', { baseRevision: galleryState.revision ?? null, categories, photos: photos.map(({ src, ...photo }) => photo) });
      if (generation !== session) return;
      dirty.delete('gallery'); status('gallery', 'Draft saved in this browser only · not published');
    } catch (error) { say(error.message); }
    finally { working = false; setButtons(); }
  });
  window.addEventListener('beforeunload', event => { if (dirty.size || working || galleryBusy || storage.isBusy()) { event.preventDefault(); event.returnValue = ''; } });
  async function open(isPreview) {
    const session = ++generation; active = true; preview = isPreview; data = defaults(); states = {}; dirty.clear(); releasePhotos(); photos = []; categories = []; cleanupWarning = ''; galleryState = { configured: false }; staleGallery = false;
    storage.reset(preview);
    $('gallery-check').hidden = true;
    $('gallery-notice').textContent = preview ? 'Browser preview · Try photos, captions, and ordering here. Nothing is uploaded or published.' : 'Publish a few photos at a time. Photos are optimized and saved together. Visitors see the updated gallery the next time they load the page.';
    $('workspace-mode').textContent = preview ? 'BROWSER PREVIEW · WEBSITE UNCHANGED' : 'MANAGER';
    $('logout').textContent = preview ? 'Exit preview' : 'Sign out';
    $('schedule-preview-note').hidden = !preview; $('schedule-editor').hidden = preview;
    document.querySelectorAll('[data-content-action="publish"]').forEach(b => { b.hidden = preview; });
    document.querySelectorAll('[data-content-action="restore"]').forEach(b => { b.hidden = preview; });
    document.querySelectorAll('[data-content-action="save"]').forEach(b => { b.textContent = preview ? 'Save browser draft' : 'Save draft'; });
    working = true;
    showPanel(preview ? 'gallery' : 'schedule'); renderMusic(); fillDetails(); renderGallery(); setButtons();
    try {
      if (preview) {
        const loaded = await Promise.all(sections.map(section => browserDraft(`preview-${section}`)));
        if (generation !== session) return;
        sections.forEach((section, index) => { if (loaded[index]) data[section] = loaded[index]; status(section, loaded[index] ? 'Browser draft loaded · website unchanged' : 'Browser preview · nothing published'); });
      } else {
        const result = await api(); if (generation !== session) return;
        states = result.sections;
        for (const section of sections) { data[section] = states[section].draft || defaults()[section]; status(section, states[section].revision ? 'Saved draft loaded' : 'No saved content yet'); }
      }
    } catch (error) { if (generation === session) { say(error.message); for (const section of sections) status(section, 'Storage unavailable · preview edits only'); } }
    try {
      if (!preview) {
        const result = await galleryApi(); if (generation !== session) return;
        galleryState = result;
        cleanupWarning = result.pendingCleanup?.length ? ' · Some permanent deletions are pending. Open storage maintenance to retry.' : '';
        if (result.configured) { loadPhotos(result.gallery.photos, result.gallery.categories || []); status('gallery', 'Saved gallery loaded'); }
        else status('gallery', result.message);
      } else status('gallery', 'Browser preview · nothing published');
      const saved = await browserDraft(preview ? 'preview-gallery' : 'manager-gallery'); if (generation !== session) return;
      if (saved) {
        const items = Array.isArray(saved) ? saved : saved.photos;
        if (preview || !galleryState.configured || saved.baseRevision === galleryState.revision || !saved.baseRevision && !galleryState.gallery.photos.length) { loadPhotos(items, saved.categories || categories); if (preview || galleryDiffers()) status('gallery', 'Browser draft restored · not published'); }
        else { staleGallery = true; status('gallery', 'A newer gallery was saved. Select Reload saved gallery before publishing. Your older browser draft is still stored on this device.'); }
      }
      if (!preview && galleryState.gallery?.publication && !staleGallery) void checkPublication();
    } catch (error) { if (generation === session) say(error.message); }
    if (generation !== session) return;
    working = false; fillDetails(); renderMusic(); renderGallery(); setButtons();
  }
  $('explore').addEventListener('click', async () => {
    $('login-panel').hidden = true; $('manager').hidden = false;
    say('Browser preview. Nothing you do here changes the website.'); await open(true);
  });
  return {
    open,
    refresh: setButtons,
    canLeave() { if (working || galleryBusy || storage.isBusy()) { say('Wait for the current operation to finish.'); return false; } return !dirty.size || confirm('Discard unsaved content edits and leave the manager? Saved browser drafts will remain on this device.'); },
    close() { ++generation; active = false; dirty.clear(); states = {}; data = defaults(); releasePhotos(); photos = []; categories = []; storage.reset(); $('content-preview').close(); renderMusic(); renderGallery(); fillDetails(); }
  };
}
