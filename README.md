# HouseConstruction

This project was generated with [Angular CLI](https://github.com/angular/angular-cli) version 18.2.21.

The interface uses IBM Plex Sans, loaded from Google Fonts, including form controls, drawers, and dashboard charts.

## Development server

Run `ng serve` for a dev server. Navigate to `http://localhost:4200/`. The application will automatically reload if you change any of the source files.

## Menu managers

The header menu provides project import/export and links to the dashboard, master prices, retailers and service providers pages.
Its animated, typography-led sidebar uses a transparent, blurred green background, large manager links, and a divided import/export footer. It supports reduced-motion and reduced-transparency preferences and uses an opaque fallback when backdrop blur is unavailable.
The `/master-prices` page lets you edit default material prices and add a material. New materials are saved from the Add drawer; use **Save Global Prices** for edits to existing prices. Defaults apply to new material purchases and project estimates; existing records are not changed.
Retailers store a type and default delivery charge; service providers store a category and default rate per square foot. Choose a predefined retailer type or **Other** for a custom type; entries without a type default to General. Both can have an optional phone number. On either directory page, use **Add** to open the form or select a card to view its history. Each entry has **Edit** and **Delete** actions. **Save Changes** applies edits. Deletion requires confirmation and leaves historical purchases, projects, and payments intact.

Retailer and service-provider data are handled by their respective services; `DirectoryService` shares directory persistence, change notifications and payment matching.

These lists persist in the configured database. Existing retailer names and service providers are added once during database initialization without overwriting saved defaults. Deleted entries are not recreated on restart. Service provider defaults are initially taken from their latest square-foot project when available, otherwise zero.

Selecting a retailer fills the delivery charge on a material purchase. Selecting a service provider fills the service rate only for **Sq Ft** projects. The transaction receiver dropdown separates **Retailers** and **Contractors** into groups and refreshes when the form opens. A name belonging to both lists appears in both groups; saved receiver values remain names. Historical names no longer in either directory appear under **Previous Receivers**. Changing defaults does not rewrite existing purchases or projects.

For Sand and Stone, delivery is a per-unit rate multiplied by quantity. For other materials, delivery is an editable flat charge. Existing purchases retain their saved totals until edited and saved, when the current rule is applied.

Renaming updates the matching purchase/project/contractor-bill names and ledger receiver/provider names in one transaction, without changing historical amounts. Duplicate names and renames that would merge existing histories are rejected. Names shared between retailer and service provider histories cannot be renamed because the ledger cannot distinguish those identities; their default amounts remain editable.

Select a service provider to open `/service-providers/details/:id` and switch between projects, name-matched payments and historical bills across all projects. The project balance subtracts only payments linked to that provider's projects from their project service charges. Unassigned payments, payments on other projects and historical bills are shown but excluded. A warning appears when the same name is also used by a retailer, because those payments cannot be distinguished reliably. Provider IDs remain unchanged when names are edited.

Select a retailer card to open its `/details/:id` page and switch between purchases and name-matched payments across projects. Its balance subtracts payments linked to projects with purchases from that retailer from the linked purchase totals. Unassigned purchases and payments, purchases with unavailable projects, and payments on other projects are displayed but excluded. A shared service-provider name triggers a warning because matching payments may include service-provider payments. Retailer IDs remain unchanged when names are edited.

On startup, existing retailers and service providers receive persistent IDs through a database migration. Back up the database before deploying this change.

The database upgrade renames the builders table and material purchase column to retailers. Back up the database before deploying and update all app clients together: older versions cannot use the renamed schema. Project backup imports accept the older `builderName` field; new exports use `retailerName`. Project backups do not include directory entries or phone numbers.

If an empty legacy builders table exists alongside retailers, initialization leaves it untouched and continues. If builders contains entries, initialization stops for manual reconciliation to avoid merging or losing directory data.

## Local data storage

Materials and ledger entries are stored locally in SQLite. OPFS is used when available; the current main-thread implementation uses SQLite's persistent `localStorage` backend otherwise. It does not fall back to temporary memory storage.

Data survives page refreshes on the same origin (scheme, hostname, and port). Clearing site data removes the database; private browsing and browser storage quotas can restrict persistence. Use the dashboard CSV exports for backups. Data already lost from the previous temporary-memory backend cannot be recovered by this change.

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

Run `node --test src/app/core/services/*migration.test.mjs src/app/core/services/retailer-integration.test.mjs` for the isolated local database migration and retailer workflow tests.

## Running end-to-end tests

Run `ng e2e` to execute the end-to-end tests via a platform of your choice. To use this command, you need to first add a package that implements end-to-end testing capabilities.

## Further help

To get more help on the Angular CLI use `ng help` or go check out the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.
