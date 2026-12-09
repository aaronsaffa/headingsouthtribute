import { readFile, writeFile } from 'node:fs/promises';
import { pageHeadingMarkup } from '../public/assets/page-heading.js';

// Keep initial HTML and managed headings on the same icon definitions.
const check = process.argv.includes('--check');
for (const section of ['about', 'events', 'music', 'gallery', 'contact', 'follow']) {
  const file = new URL(`../public/${section}.html`, import.meta.url);
  const source = await readFile(file, 'utf8');
  const title = section === 'follow' ? 'Stay in touch' : section[0].toUpperCase() + section.slice(1);
  const heading = pageHeadingMarkup(title, section);
  if (!/<h1\b[^>]*>.*?<\/h1>/s.test(source)) throw new Error(`Missing heading in ${section}`);
  const updated = source.replace(/<h1\b[^>]*>.*?<\/h1>/s, heading);
  if (check && source !== updated) throw new Error(`Run node scripts/sync-page-headings.mjs to update ${section}'s initial heading`);
  if (!check && source !== updated) await writeFile(file, updated);
}
console.log(check ? 'Initial heading icons match the shared definitions.' : 'Updated initial heading icons.');
