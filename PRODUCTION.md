# Production build

Release audit ucapan: ikuti `integrations/comment-audit/RELEASE.md` untuk konfigurasi
dan cutover terbaru. Catatan di bawah berasal dari build statis lama dan telah
digantikan oleh panduan tersebut untuk daftar halaman, API, dan uji rilis.

Run `node scripts/build-production.cjs`, then `node --test scripts/test-production.cjs`.
Vercel uses `vercel.json` to serve only `dist-production`. No package installation is required.
The sources remain in the repository; this build only replaces the exact generated output directory.

## Public pages

`production-pages.json` lists the homepage, three showcase demos and three active customer invitations.
To publish another invitation, add its index.html to that list and run both commands again.
Draft Rexy is intentionally not included. Existing customer and showcase URLs are unchanged.

The build recursively includes HTML references, CSS URLs/imports and literal JS media paths.
Missing files and references to unapproved HTML pages fail the build before output is replaced.
For a new dynamically assembled asset path, list the full source-relative file path in extraAssets.
Never add secrets, source documents or drafts to extraAssets. Dynamic paths require manual review.

There is currently no local API handler: active RSVP scripts call their existing remote endpoints.
They are copied unchanged. Adding a nonempty api directory fails the build until Vercel Functions
are deliberately configured and tested. Do not publish API code as static assets.

## Release checks

1. Review the source diff and ensure every required dependency is committed to GitHub.
2. Run the build and tests. Verify the output size.
3. Test a Vercel preview: all seven pages, photo loading, music after opening, gallery lightbox,
   and reading existing RSVP messages. Do not create test guest messages without authorization.
4. Confirm final production URLs and output directory before promotion.

This local build does not deploy, alter dashboard settings or delete existing deployments.
Deployment Storage usage already recorded by Vercel is not guaranteed to decrease immediately.
