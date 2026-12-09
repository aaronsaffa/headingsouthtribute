# Heading South design system

The visual direction is cinematic, modern Americana: restrained dark surfaces, warm cream text, muted amber controls and the approved serif wordmark. Content takes priority over keeping the background sign visible. Approved logo files and `road-golden-orange.webp` are unchanged.

## Shared tokens

`public/assets/design-tokens.css` is imported by the public and manager stylesheets. Use its custom properties rather than duplicating palette or spacing values.

| Role | Token / value |
| --- | --- |
| Charcoal background | `--color-bg: #1c1714` |
| Espresso surface | `--color-surface: #2b211b` |
| Readable translucent panel | `--color-panel: rgb(28 23 20 / .94)` |
| Primary / secondary text | `--color-text: #f5e8d5`, `--color-muted: #c9b8a4` |
| Amber accent | `--color-accent: #e8aa68` |
| Bronze borders | `--color-border`, `--color-border-strong` |
| Destructive control | `--color-danger: #ffb3a6` |
| Type | `--font-display` Georgia; `--font-body` Arial/Helvetica/system sans |
| Spacing | `--space-*`: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px |
| Corners | `--radius-control` 10px; `--radius-card` 12px; `--radius-panel` 16px |
| Layout | Responsive `--page-gutter` / `--panel-padding`; 1120px reading panel, 1280px wide panel |
| Controls / motion | Minimum 46px height; `--motion-fast: 220ms ease-out` |

Legacy `--cream`, `--ink` and `--amber` aliases resolve to these tokens for the existing viewer and shared code. Headings use serif type; body text and controls use sans-serif. Keep body copy at readable sizes and line lengths. Panels may stretch across the background; paragraphs can retain a readable 72-character measure inside them.

## Components and layout

- `assets/style.css`: shared page shell, logo/navigation, panels, typography, event cards, primary/secondary actions, social links and footers. Interior pages show the compact cream logo at upper left. The homepage retains its prominent wordmark and separate composition; its approved mobile header is retained.
- `assets/site-content.css`: common managed text/music rendering and responsive photo grid. Do not duplicate these styles in individual pages.
- `assets/gallery-viewer.css` / `.js`: contained 4:3 thumbnail crops, overflow-hidden pointer hover (1.04 scale, 1.05 brightness, amber border), visible focus and original-proportion modal images. The viewer retains its fixed side controls, count, captions, Escape/arrows/Home/End, focus restoration, scroll lock and swipes. No public photo categories or filtering UI.
- `admin/style.css`: the same tokens applied to editor panels, forms, category controls, storage scans and native confirmation dialogs. `admin/confirm.js` centralizes new confirmations; permanent deletion requires the exact text `DELETE`.
- Existing inline SVG icons remain local and dependency-free. Reuse their shapes/style rather than introducing an external icon/font service.

Mobile navigation continues to reveal links already in their final positions. Keep the stable `100lvh` photographic backdrop and approved navigation view transitions. Controls have visible keyboard focus and usable touch targets. Disable motion when `prefers-reduced-motion` is set; mobile usability must not depend on hover.

## Gallery data and storage contracts

Categories are stored in the existing version-1 gallery JSON as optional `categories: [{id, name}]` and `photo.categoryId`. Missing fields normalize to an empty list / uncategorized. An older manager that omits category fields preserves existing assignments. Public gallery responses omit categories and internal object keys. Category deletion does not remove photos.

Each saved photo has a canonical `objectKey` (`gallery/<content hash>.webp`); legacy records derive the same key from the existing ID. The current pipeline creates one optimized WebP, used by both grid and viewer; it does not create separate thumbnail or size variants. Future variants must have explicit stored keys and reference accounting before deletion support is added. Never guess variant paths or expand the deletion allowlist to unknown files.

Publishing validates/uploads before committing gallery metadata. Confirmed removal records deletion intent in the same D1 batch as the manifest. Only then does R2 deletion run. `gallery_cleanup` preserves failed or interrupted deletion requests; storage maintenance retries them. `gallery_storage_lock` serializes gallery writes and cleanup, with a renewable two-minute lease. Show/content commits use the same short lease to keep reference checks consistent. Hidden gallery images and references in schedule data, content drafts, published and previous versions are protected.

Maintenance scans only list recognized, unreferenced gallery keys, with stored filename, size and upload date where available. Paginated scans must finish before Delete all is enabled. Selected/all deletion needs a typed confirmation; the server rechecks gallery revision and references under the lease. Unknown paths and other features' objects are excluded. The UI blocks maintenance while the current gallery draft differs from saved data. Other devices' unsaved browser drafts cannot be inspected by the server.

Gallery media URLs carry a cache-policy version so refreshed pages bypass legacy immutable browser entries. New media responses require HTTP revalidation, and matching Cache API entries are removed when applicable. Already-downloaded files and browser copies cached under the older year-long policy cannot be remotely recalled. Deleting R2 objects prevents fresh retrieval once existing caches expire/revalidate.

## Validation and delivery

Run `node scripts/check.mjs` (production JavaScript syntax and asset/import references), `node --test`, and `git diff --check`. Cloudflare serves `public` with build command `exit 0`; there is no generated build output. Review all public routes and manager interactions at desktop, tablet and mobile widths; test hover/focus, fullscreen viewing, reduced motion and keyboard controls. Use isolated local D1/R2 fixtures for destructive tests. Compare approved asset hashes and public data before/after deployment. Do not perform live data deletion as a verification step.

Keep Preview separate from production launch, DNS and domain changes. Existing environment-specific `EVENTS_DB`, `GALLERY_BUCKET` and `ADMIN_TOKEN` bindings remain in use. Authenticated access initializes the auxiliary cleanup/lease tables; a manual reference schema is available in `db/gallery-storage-schema.sql`.
