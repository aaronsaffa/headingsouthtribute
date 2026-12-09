# Heading South gallery storage

Gallery photos are stored in Cloudflare R2. Gallery metadata, captions, order, and visibility are stored in a separate `gallery_state` table in the existing environment-specific Heading South D1 database. Authenticated manager access initializes this table without changing schedule data. `db/gallery-schema.sql` is a manual reference.

## Cloudflare setup

Use only the Heading South account/project and dedicated storage. Create two **private** R2 buckets:

| Pages environment | Bucket | Binding name |
| --- | --- | --- |
| Preview | `heading-south-gallery-preview` | `GALLERY_BUCKET` |
| Production | `heading-south-gallery-production` | `GALLERY_BUCKET` |

In **Workers & Pages > headingsouthtribute > Settings > Bindings**, select each environment and add an **R2 bucket** binding named `GALLERY_BUCKET` pointing to its bucket. Keep the existing `EVENTS_DB` and encrypted `ADMIN_TOKEN` for that environment. Preview and production must have separate databases, manager keys, and media buckets. If R2 has not been enabled, the account owner may need to complete its billing setup.

Redeploy after adding bindings. Pages settings remain framework None, build `exit 0`, output `public`. No public bucket URL, S3 API key, GitHub token, or DNS change is required. If settings from the abandoned GitHub prototype were added, `GALLERY_GITHUB_TOKEN` and `GALLERY_BRANCH` are unused and can be removed.

## Client workflow

Sign in at `/admin/`, choose Gallery, and select photos. Captions and image descriptions are optional. Reorder and hide photos as needed. Save browser draft retains edits on this device; Preview shows the draft without publishing. Publish gallery also attempts to retain a browser draft before uploading, then saves the photo batch and updates the gallery for visitors on their next page load, without rebuilding the site. The manager checks the public response before showing that the gallery is live. If publishing fails, the error appears beside the gallery buttons; keep the draft instead of reloading the saved gallery, which replaces it.

Source files may be JPG, PNG, or WebP up to 12 MB. The browser converts them to WebP at most 1920 pixels wide/tall. Upload limits are 2 MB per optimized photo, 10 new photos and 12 MB total per batch, and 100 photos per gallery. Keep originals separately. Original filenames, EXIF/XMP metadata and application-specific chunks are not stored. Embedded color profiles are accepted and retained so still photos render correctly. The server strips descriptive metadata before hashing and storing each image, without recompressing its pixels; animation is rejected.

## Public photo viewer

Published gallery photos open in a native modal viewer with a dimmed backdrop, fixed side arrows, a photo count and optional captions. Photos fit the viewport without cropping. Visitors can use the arrow controls, Left/Right keys, Home/End, or horizontal touch swipes; navigation wraps between the first and last photos. Escape, the close button or the surrounding backdrop closes the viewer and restores focus to the selected thumbnail. Background scrolling is locked while open, and reduced-motion preferences are respected. A single-photo gallery hides the side arrows.

## Integrity and recovery

The server validates the whole batch before writing photos, including the still-WebP container and dimensions. Photos have content-hash IDs and use immutable R2 object paths. After successful uploads, a conditional D1 batch publishes metadata and confirmed deletion intent together; a competing edit is rejected rather than overwritten. Failed/conflicting batches can leave unused R2 objects, but do not replace the current gallery. Reload saved gallery before retrying if a response cannot be confirmed.

Removing a saved photo from the draft does not immediately delete its file. Publish requires a styled confirmation and the exact text DELETE before permanent removal. Replace photo retains the caption, description, category and visibility; its upload and the manifest save complete before the previous object is deleted. Failed R2 deletions remain in gallery_cleanup for explicit retry. Hidden photos stay stored and referenced; hiding is not private storage. Browser drafts are separate and can be lost when browser data is cleared.

Gallery storage maintenance previews recognized, unreferenced gallery/<64 hex>.webp objects with filenames, sizes and upload dates. Administrators can select files or finish the paginated scan and delete all confirmed orphans. Every destructive action is authenticated, confirmed and rechecked against the saved gallery, schedule links, and all content versions under the shared renewable lease. Unknown objects and other storage paths are never eligible. Existing files are not deleted just by deploying this feature or running a scan. The current pipeline has one optimized file per photo, with no separate thumbnail variants.

Optional categories live in the version-1 gallery JSON. Legacy records default to uncategorized; older clients preserve saved assignments. Category metadata and internal object keys are omitted from public responses. Category removal keeps images intact.

Gallery media URLs are versioned to bypass older immutable cache entries on refreshed pages. New media responses require HTTP revalidation, and matching Cache API entries are deleted where applicable. Copies already downloaded or cached under the earlier year-long policy cannot be remotely recalled. See ../DESIGN_SYSTEM.md for the complete storage and UI contracts.

## Final environment verification

Test an approved photo upload in the preview environment, reload, reorder, hide, and remove it; check the public Gallery page and image response. Verify missing bindings disable publishing clearly. Do not seed invented band imagery. Production deployment is authorized in the chat, but live upload verification still needs correctly configured Cloudflare bindings. No changes to another project or DNS are part of this integration.
