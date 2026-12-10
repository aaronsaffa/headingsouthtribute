# Heading South website

## Scope and repository

- Work only in `C:\Users\Admin\GitHub\headingsouthtribute` and its repository, `https://github.com/aaronsaffa/headingsouthtribute.git`.
- This project is separate from Agoura Accounting. Do not read, reuse, or modify that project's files, configuration, credentials, or hosting.
- Use plain HTML, CSS, and JavaScript with minimal dependencies unless requirements justify more.
- Make useful Git commits. Do not overwrite unrelated user changes.
- Keep credentials, tokens, local environment files, and private client information out of source control.

## Content and design

- Band: Heading South. Tribute artist: Zach Bryan.
- Historical placeholder brief (superseded by the approved concept): the supplied photograph and the copy "Heading South: A Tribute to Zach Bryan" and "COMING IN 2027". Do not restore retired copy or assets without a new request.
- Source image: `HeadingSouth_Background.jpg`, supplied by the client as public domain. Original source and public-domain statement are recorded in `docs/IMAGE-SOURCE.md`.
- Supplied Instagram: https://www.instagram.com/headingsouthtribute/
- The original first-page scope was a coming-soon page, Instagram link, and Long Beach, CA debut on February 20, 2027. Subsequent approved content and manager publications supersede that placeholder. Never invent a venue, tickets, show time, or booking contact.
- The eventual site's goals are bookings and show promotion. Confirm actual needs for shows, videos, biography, photos, and contact details before adding those sections.
- Never invent business claims, testimonials, show dates, venues, ticket links, booking contacts, media, or artist endorsements.
- Approved direction: cinematic, understated modern Americana. Preserve the approved logo and background; do not recreate, reinterpret, replace, or edit either without explicit approval.
- Build responsive layouts with readable contrast, semantic HTML, keyboard access, visible focus states, and reduced-motion support where applicable.

## Enduring design and implementation standards

- Follow [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md). Reuse `public/assets/design-tokens.css` and existing shared components; extend them rather than adding competing page-specific styles or unnecessary dependencies.
- Use serif display headings and readable sans-serif body text, navigation, labels, and controls. Keep consistent colors, type hierarchy, spacing, borders, radii, and interaction states.
- Prioritize content, usability, contrast, and keyboard/touch access over decorative background visibility. All public interior panels share the gallery's centered, responsive 1280px maximum width (`--container-wide`); keep the homepage card's separate layout. Never constrain content to the left just to expose the roadside sign.
- All public pages share the same `.header-inner` layout: a centered 1360px maximum-width navigation rail inside the full-width bar, consistent 80px desktop height, logo column, alignment and link spacing. On desktop hide the homepage navigation logo with `visibility: hidden`, preserving its allocated space so links never recenter. Keep `scrollbar-gutter: stable` to prevent shifts between short and scrolling pages. Preserve the approved mobile header and animated reveal.
- Current approved assets are `public/assets/heading-south-logo.svg`, its existing cream version, and `public/assets/road-golden-orange.webp`. Preserve exact logo geometry/proportions and the background. Any separately approved future background edit must keep the sun out of frame and illumination coming from the right (west).
- Public surfaces use the shared warm espresso panel token at 76% opacity, 12px backdrop blur, a thin bronze border, 24px panel corners and a restrained shadow. Keep text readable over the brightest possible composite. Interior headings use the shared serif/icon treatment in `page-heading.js`; do not introduce competing icon styles. Static interface icons must be inline in the initial HTML, render alongside their labels without extra requests or client-side initialization, reserve their final dimensions, and mark decorative artwork `aria-hidden="true"`. Synchronize heading markup with `node scripts/sync-page-headings.mjs`; assemble dynamic icons before inserting their associated content.
- Gallery thumbnails use responsive, capped-width 3:2 crops with 18px corners. On pointer hover enlarge the entire thumbnail to 1.04 using a transform, increase image brightness to 1.05, and show the shared amber border and noticeable soft outer glow. Keep the grid item unscaled and its overflow visible; raise hovered/focused figures above their neighbors. Use 220 ms ease-out, pointer cursors, visible keyboard focus, and reduced-motion support. Preserve original proportions in the existing fullscreen viewer, stationary arrows, keyboard controls and touch swipes. Do not add public categories, filters, albums or layout toggles without a new request.
- Categories are optional, admin-only metadata. Keep version-1 gallery records backward compatible. Removing a category leaves its images intact and uncategorized; public responses omit category metadata.
- Keep show/content/gallery functionality, private notes, exports, publication revisions, authentication, D1 and R2 integrations intact. Never seed invented public content or persist credentials in browser drafts/source control.
- Permanent gallery deletion requires explicit confirmation, stored canonical object keys, server-side authentication, and reference checks. Preserve hidden/referenced files. Commit replacement uploads and metadata before deleting old objects. Use the shared lease and durable cleanup queue; surface failures for retry. Orphan scans never delete; only recognized `gallery/<64 hex>.webp` objects may be selected for confirmed cleanup. Never delete unrecognized paths or other features' files.
- Review all public pages and manager workflows at desktop, tablet and mobile sizes. Check gallery hover/viewer, keyboard focus, reduced motion and existing data preservation; run `node scripts/check.mjs` and `node --test`. Report actual-phone, authenticated-hosted and caching verification limits honestly.

## Preview and launch

- Provide a remotely accessible review preview. The user is configuring Cloudflare Pages for this repository: branch `main`, framework None, build command `exit 0`, output directory `public`.
- Preview publication is separate from production launch. Clearly identify the review URL and its access requirements.
- Do not change DNS, connect the production domain, or launch the public site without explicit user approval.
- Do not add analytics, tracking, newsletter subscriptions, or a contact-form service without an agreed requirement.
- Validate the implementation at mobile and desktop sizes and check links and assets before handing off. Report any verification limitations.
