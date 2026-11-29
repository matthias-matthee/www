# Private studio review

Check out the `www`, `brand` and `design` repositories side by side. Use Node 24 and run the following commands from `www`. These builds use the fictional studio-review identity and do not send mail.

```sh
npm ci
npm ci --prefix ../brand
npm ci --prefix ../design
PUBLIC_REVIEW=true npm run build
PUBLIC_REVIEW=true ATELIER_MOUNT=/brand npm run build --prefix ../brand
PUBLIC_REVIEW=true ATELIER_MOUNT=/design npm run build --prefix ../design
node scripts/package-review.mjs dist ../brand/dist ../design/dist .review
npx playwright install chromium
node scripts/test-review.mjs .review/server/index.js
npm ci --prefix api
npm test --prefix api
```

The browser suite visits all three sites at phone and desktop widths, sends the sample Rowdy Street brief, checks the receipt, exercises the catalogue, gallery, colour controls and downloads, and runs axe on five pages at each width. The private Worker requires a D1 binding named `DB` with the migration in `migrations`. The stored sample includes the receipt, project, enquiry type, timestamps and a digest. Repeating the same brief with the same submission key returns the original receipt. The local browser tests use temporary SQLite. Production intake configuration is documented in [DEPLOYMENT.md](../DEPLOYMENT.md).
