import { validateGallery } from './gallery-core.js?v=20261209-design2';
import { renderContent } from './content-render.js?v=20261209-design2';
import { enhanceGallery } from './gallery-viewer.js';
import { decoratePageHeading } from './page-heading.js?v=20261209-reference';
const target = document.querySelector('main .content');
try {
  const response = await fetch('/api/gallery', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (response.ok) {
    const gallery = validateGallery((await response.json()).gallery);
    if (gallery.publication) {
      const heading = document.createElement('h1'); heading.textContent = 'Gallery';
      decoratePageHeading(heading, 'gallery');
      const body = document.createElement('div'); body.className = 'managed-content';
      renderContent(body, 'gallery', { ...gallery, emptyText: 'Photos coming soon.' }); target.replaceChildren(heading, body);
      target.classList.add('gallery-content'); enhanceGallery(body);
    }
  }
} catch { /* Keep the existing page if its gallery manifest cannot be loaded. */ }
