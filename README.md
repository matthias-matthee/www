# Matthias Matthee | Studio website

The catalogue, commissions, guides, workshops, community pages and private intake for the Matthias Matthee atelier.

## Develop

Use Node 24 and npm.

```sh
npm ci
npm run dev
```

Build and verify before publishing.

```sh
npm run build
npm test
```

The production address is https://www.matthiasmatthee.com/. Review builds use PUBLIC_REVIEW=true. The full private review mounts www at the root, brand under /brand and design under /design.

## Content and assets

Edit the page records in src/data and the interactive routes in src/pages. The image provenance and rights notes are in ASSETS.md. The code licence is in LICENSE. Historical project credits link to the original publishers.

## Brand dependency

The bundled archive vendor/atelier-ui-1.0.0.tgz is the version 1.0.0 release from matthias-matthee/brand, packages/atelier-ui. The SHA-256 is `e094abdd1be8103b4e5dd50e6e449f46c7b2770e4eea7be1c459c7b0088da06a`. npm ci verifies the npm lockfile integrity before installing it.

## Enquiry API and integration checks

See DEPLOYMENT.md for the production, staging and owner-private review environments. The server is disabled by default. Install dependencies and run npm test inside api to check validation, deduplication and notification recovery. With the three frontend builds available, run node scripts/verify-platform.mjs ./dist ../brand/dist ../design/dist. See review/README.md for the browser and synthetic inbox tests.
