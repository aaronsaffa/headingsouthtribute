// Ignore taps and mostly vertical movements; leave scrolling and pinch zoom alone.
export function swipeStep(dx, dy) {
  return Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.25 ? (dx < 0 ? 1 : -1) : 0;
}

export function enhanceGallery(grid) {
  const figures = [...grid.querySelectorAll('figure')];
  if (!figures.length) return;

  const el = (tag, className, text) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text) item.textContent = text;
    return item;
  };
  const control = (label, icon, className) => {
    const button = el('button', `photo-viewer-control ${className}`);
    button.type = 'button'; button.setAttribute('aria-label', label);
    const symbol = el('span', '', icon); symbol.setAttribute('aria-hidden', 'true'); button.append(symbol);
    return button;
  };
  const photos = figures.map(figure => ({
    src: figure.querySelector('img').src,
    alt: figure.querySelector('img').alt,
    caption: figure.querySelector('figcaption')?.textContent || ''
  }));
  const dialog = el('dialog', 'photo-viewer');
  dialog.setAttribute('aria-label', 'Gallery photo viewer');
  const toolbar = el('div', 'photo-viewer-toolbar');
  const title = el('p', 'photo-viewer-title', 'Gallery');
  const count = el('p', 'photo-viewer-count');
  count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite');
  const close = control('Close photo viewer', '×', 'photo-viewer-close');
  close.autofocus = true;
  toolbar.append(title, count, close);
  const stage = el('div', 'photo-viewer-stage');
  const figure = el('figure', 'photo-viewer-figure');
  const frame = el('div', 'photo-viewer-frame');
  const image = el('img', 'photo-viewer-image'); image.draggable = false;
  const notice = el('p', 'photo-viewer-notice'); notice.setAttribute('role', 'status');
  const caption = el('figcaption', 'photo-viewer-caption');
  frame.append(image, notice); figure.append(frame, caption); stage.append(figure);
  const previous = control('Previous photo', '‹', 'photo-viewer-previous');
  const next = control('Next photo', '›', 'photo-viewer-next');
  previous.hidden = next.hidden = photos.length < 2;
  dialog.append(toolbar, stage, previous, next);
  document.body.append(dialog);
  let index = 0, opener, gesture, lastSwipe = -Infinity;

  function show(position) {
    index = (position + photos.length) % photos.length;
    const photo = photos[index];
    notice.hidden = false; notice.textContent = 'Loading photo…';
    image.classList.remove('is-loaded');
    image.alt = photo.alt || photo.caption || `Gallery photo ${index + 1}`;
    image.src = photo.src;
    if (image.complete && image.naturalWidth) { image.classList.add('is-loaded'); notice.hidden = true; }
    caption.textContent = photo.caption; caption.hidden = !photo.caption;
    count.textContent = `${index + 1} / ${photos.length}`;
    count.setAttribute('aria-label', `Photo ${index + 1} of ${photos.length}`);
    // Warm the adjacent images without downloading the entire gallery at once.
    if (photos.length > 1) for (const offset of [-1, 1]) {
      const adjacent = new Image(); adjacent.src = photos[(index + offset + photos.length) % photos.length].src;
    }
  }
  image.addEventListener('load', () => { image.classList.add('is-loaded'); notice.hidden = true; });
  image.addEventListener('error', () => { notice.hidden = false; notice.textContent = 'This photo could not load. Try another photo or close the viewer.'; });
  previous.addEventListener('click', () => show(index - 1));
  next.addEventListener('click', () => show(index + 1));
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('photo-viewer-open');
    gesture = undefined;
    opener?.focus({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    if ([dialog, stage, frame].includes(event.target) && performance.now() - lastSwipe > 400) dialog.close();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Tab') {
      const controls = [close, previous, next].filter(button => !button.hidden);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const positions = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: photos.length - 1 };
    if (Object.hasOwn(positions, event.key)) { event.preventDefault(); show(positions[event.key]); }
    // Escape and the inert background are provided by the native modal dialog.
  });
  frame.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || !event.isPrimary) { gesture = undefined; return; }
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  frame.addEventListener('pointercancel', () => { gesture = undefined; });
  frame.addEventListener('pointerup', event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    gesture = undefined;
    const step = swipeStep(dx, dy);
    if (photos.length > 1 && step) {
      lastSwipe = performance.now(); show(index + step);
    }
  });

  figures.forEach((figure, position) => {
    const thumbnail = figure.querySelector('img');
    thumbnail.loading = 'lazy'; thumbnail.decoding = 'async';
    const button = el('button', 'gallery-photo-link'); button.type = 'button';
    button.setAttribute('aria-label', `View photo ${position + 1}${photos[position].caption || photos[position].alt ? `: ${photos[position].caption || photos[position].alt}` : ''}`);
    button.setAttribute('aria-haspopup', 'dialog');
    thumbnail.before(button); button.append(thumbnail);
    button.addEventListener('click', () => {
      opener = button; show(position); dialog.showModal();
      document.documentElement.classList.add('photo-viewer-open');
    });
  });
}
