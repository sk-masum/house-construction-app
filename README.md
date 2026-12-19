# HouseConstruction

This project was generated with [Angular CLI](https://github.com/angular/angular-cli) version 18.2.21.

The interface uses IBM Plex Sans, loaded from Google Fonts, including form controls, drawers, and dashboard charts.

## Development server

Run `ng serve` for a dev server. Navigate to `http://localhost:4200/`. The application will automatically reload if you change any of the source files.

## Data model and migration

All records are linked by integer IDs (parties, retailers, service providers, a shared material catalog, projects, purchases, payments). Money is stored as integer paise and quantities as thousandths; totals use exact integer arithmetic, rounded half-up to the paisa. See [database/README.md](database/README.md) for the schema, money rules, dashboard migration runbook, backup/restore and gated cleanup, and [database/INVENTORY.md](database/INVENTORY.md) for the legacy-object inventory.

The app no longer creates or alters tables. At startup it checks `schema_migrations`/`database_meta` and shows a "Database not ready" screen if the database was not migrated to the version it needs. Deploy this release only after migration 001 has been applied and verified, with writes stopped and old cached clients refreshed.

## Menu managers

The header menu provides project import/export and links to the dashboard, master prices, retailers and service providers pages.
`/master-prices` edits the shared material catalog by ID (name, default price, per-unit delivery). Defaults apply to new purchases and estimates; existing records are not changed.
Retailers and service providers have a category, a default amount (delivery charge / rate) and an optional phone. **Delete** archives the entry: it leaves the lists, history stays linked and its detail page still opens. Recreating a same-named entry creates a new identity. Renaming only changes the displayed name; history follows the ID.

Transaction providers and receivers are parties chosen by ID (providers such as banks, wallets or cash can be added inline). Same-name parties are never merged automatically.

Delivery follows each catalog material's delivery mode: per-unit (rate x quantity, e.g. Sand, Stone) or flat. Recorded totals are kept until a purchase is edited and saved.

Project JSON backups use format version 3 (portable, INR paise, no database IDs). Import asks what to do with every item that already exists (link or create separately) and writes the project atomically. Format 1/2 files are still accepted when their amounts are exactly representable in paise. Project backups are not full database backups: use `turso db export` (see database/README.md).

## Credentials

The app connects to Turso directly from the browser, so the token in the production bundle is visible to every visitor and cannot enforce an access boundary. This is an accepted risk. Use a token with the narrowest permissions available, keep `.env` and `src/environments/environment.development.ts` untracked (copy the `*.example` files), and rotate the token if it was ever shared. A token and a database export were previously committed and remain in git history: rotate and revoke the old token when you are ready (not done automatically).

## Code scaffolding

Run `ng generate component component-name` to generate a new component. You can also use `ng generate directive|pipe|service|class|guard|interface|enum|module`.

## Build

Run `ng build` to build the project. The build artifacts will be stored in the `dist/` directory.

## Progressive web app

The production build includes Angular's service worker and the web app manifest. Deploy the contents of `dist/house-construction/browser` over HTTPS to enable installation and offline loading. The development server does not register the service worker.

On iPhone or iPad, open the deployed site in Safari, tap **Share**, then **Add to Home Screen**. Launch the installed app from its Home Screen icon for standalone display.

The floating navigation uses Safari-compatible backdrop blur with an opaque fallback when blur is unavailable or reduced transparency is requested. Its position includes the Home indicator and landscape safe-area insets. After deploying UI changes, verify the installed app in portrait and landscape: the dock should stay above the Home indicator, all three tabs should remain tappable, and the final content should scroll clear of the dock.

Safe-area variables are defined globally in `src/styles.scss` so routed pages and overlay drawers share the same insets. Full-screen History drawers protect all four edges; bottom drawers omit the top inset. Keep safe-area padding on these shared containers rather than adding it to individual buttons or pages.

All device PNG icons and the favicon use the artwork from `public/icons/apple-touch-icon.png`; the SVG icon uses the same design. Icon assets are precached with the app. Existing iOS Home Screen icons may require removing and re-adding the app after deployment to pick up artwork changes.

## Vercel deployment

The root `vercel.json` configures `npm ci`, the production build, and the Angular browser output directory. It also rewrites app routes to `index.html` and prevents stale app-shell and service-worker metadata from delaying PWA updates. Import the repository into Vercel and deploy; no additional build settings are needed.

## Running unit tests

Run `ng test` to execute the unit tests via [Karma](https://karma-runner.github.io).

Run `node database/tools/rehearse.mjs --base <copy-of-legacy.db>` to rehearse the database migration on isolated copies (needs `sqlite3` and `sqld`).

## Running end-to-end tests

Run `ng e2e` to execute the end-to-end tests via a platform of your choice. To use this command, you need to first add a package that implements end-to-end testing capabilities.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
