// One outline icon style for all interior headings. Approved branding stays separate.
const shapes = {
  about: [['circle', { cx: 9, cy: 8, r: 3 }], ['path', { d: 'M3 21v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 4v2' }]],
  events: [['rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }], ['path', { d: 'M7 3v4M17 3v4M3 11h18M7 15h2M12 15h2M7 18h2' }]],
  music: [['path', { d: 'M9 18V5l12-2v13M9 9l12-2' }], ['ellipse', { cx: 6, cy: 18, rx: 3, ry: 3 }], ['ellipse', { cx: 18, cy: 16, rx: 3, ry: 3 }]],
  gallery: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], ['circle', { cx: 8, cy: 8, r: 1.5 }], ['path', { d: 'm3 17 5-5 4 4 3-3 6 6' }]],
  contact: [['rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }], ['path', { d: 'm3 6 9 7 9-7' }]],
  follow: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'm16 8-3 5-5 3 3-5Z' }]]
};

export function decoratePageHeading(heading, section) {
  if (!heading || !Object.hasOwn(shapes, section) || heading.classList.contains('page-heading')) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', width: 48, height: 48, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', focusable: 'false' })) svg.setAttribute(name, value);
  for (const [tag, attributes] of shapes[section]) {
    const shape = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  const icon = document.createElement('span'); icon.className = 'page-heading-icon'; icon.setAttribute('aria-hidden', 'true'); icon.append(svg);
  const title = document.createElement('span'); title.className = 'page-heading-title'; title.append(...heading.childNodes);
  heading.classList.add('page-heading'); heading.append(icon, title);
}
