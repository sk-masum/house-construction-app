# SiteLedger database: ID-based schema and migration 001

This folder holds the target schema, the SQL package that migrates the **currently inspected live
schema** to it, and the tools that generated and rehearsed that package.

| Path | What it is |
| --- | --- |
| [schema.sql](schema.sql) | Complete target schema (tables, columns, keys, checks, indexes, seeds). Reference / fresh-database definition. **Never paste it over the live database.** |
| [INVENTORY.md](INVENTORY.md) | Every legacy table/column/index/trigger → replacement, readers/writers, decision. |
| [migrations/001_id_based_schema/](migrations/001_id_based_schema) | Dashboard-ready SQL, run in order (below). Generated, do not hand-edit. |
| [migrations/002_dashboard_summary_view.sql](migrations/002_dashboard_summary_view.sql) | Adds the `dashboard_summary` view (schema version 2) so the dashboard reads a few rows instead of scanning tables. Apply after 001; hand-written, not generated. |
| [tools/reviewed-inputs.json](tools/reviewed-inputs.json) | Reviewed identity inputs (provider parties, archived identities, per-unit delivery materials). |
| [tools/build-migration-package.mjs](tools/build-migration-package.mjs) | Regenerates the SQL from `schema.sql`, `legacy-schema.json` and the reviewed inputs. |
| [tools/rehearse.mjs](tools/rehearse.mjs) | Rehearsal harness (see "Rehearsal evidence"). |

Nothing in this folder is permission to change production. The migration changes the schema in a way
**old app builds cannot read**, so it must be run with writes stopped and the matching app release
ready to deploy.

## Data model in one paragraph

Everything is linked by integer IDs. `parties` is the common identity for anybody who pays or is paid;
`retailers` and `contractors` are directory roles that point at a party and keep their existing public
IDs (so `/retailers/:id` and `/service-providers/:id` URLs keep working). `material_catalog` replaces
`material_defaults` and is shared by purchases and estimations. A contractor can serve many projects
(one per project). Transactions reference a provider party and a receiver party. Lookup tables hold
retailer categories, service-provider categories, units and service types. Deleting a directory entry
archives it, so history stays linked; recreating a same-named entry creates a **new** identity.

### Money and quantity rules (INR only)

* Money and monetary rates are integer **paise** (`*_paise`). Amounts: 0 … 1,000,000,000,000 paise.
  Rates: 0 … 1,000,000,000 paise per unit.
* Quantities are exact decimals stored as integer **thousandths** (`quantity_milli`, `service_qty_milli`),
  0 … 1,000,000,000 (three decimal places, up to 1,000,000 units). `rate × quantity ≤ 1e18 < 2^63`, so
  integer arithmetic cannot overflow; the app uses `BigInt` and never floating point for money.
* New calculated totals = `round_half_up(rate_paise × quantity_milli / 1000)`. Negatives and out-of-range
  values are rejected, not clamped. **Recorded totals are stored as they were entered and are never
  recalculated**, including during migration.
* Legacy `REAL` values convert only when exactly representable (floating-point noise below 0.001 paisa is
  accepted, real extra precision is a gate failure that needs a manual decision).
* Timestamps are UTC ISO-8601 with milliseconds (`2026-12-17T09:09:13.636Z`).

### Delivery rule

`material_catalog.delivery_mode` is `flat` (the retailer's default delivery charge applies once) or
`per_unit` (it applies per unit, e.g. Sand and Stone). The migration reproduces the old behaviour from
the reviewed `perUnitMaterials` list; the gate `catalog:delivery_rule_reviewed` makes sure that list
matches the old name rule. Each purchase keeps the delivery amount that was recorded.

## Before you start

1. **Stop all writers.** Tell everyone, and make sure no stale browser tab or installed PWA can write
   (the old bundle keeps running until its service worker updates). Schema changes before the release is
   live break old clients. Writes stay stopped until the new release is deployed and verified.
2. **Take a full backup and verify it.** The project JSON export is *not* a backup.

   ```sh
   turso db export <db-name> --output-file backup-before-001.db --with-metadata
   sqlite3 backup-before-001.db "select count(*) from materials; select count(*) from transactions;"
   ```

   Keep `backup-before-001.db` and its `-wal` file together (they are one backup). Treat them as
   secrets: they contain all business data. Do not commit them. Compare the counts with the live database.
3. **Make a scratch copy** and use it for the canary and a complete dry run:
   `turso db create scratch-001 --from-db <db-name>` (delete it afterwards).
4. Check you are on the right database. The dashboard console or `turso db shell` must show the database
   you intend to change.

## Run order

Run each file **whole**, in the console, in this order. "Scratch" means the scratch copy, "Prod" the live
database. Stop at the first thing that does not match.

| # | File | Where | Writes? | Expect |
| --- | --- | --- | --- | --- |
| 0 | `00_canary.sql` | Scratch only | scratch only | Run the four numbered blocks one at a time: block 1 `foreign_keys_on = 1`; block 2 check `must_be_zero = 0`; block 3: the `COMMIT` **errors** with `FOREIGN KEY constraint failed` and its check returns `0`. Anything else means this console cannot run the migration safely → **STOP** and ask for an alternative execution method. Do not improvise. |
| 1 | `01_inventory_report.sql` | Prod (read only) | no | No row with `STOP`. Rows `REVIEW` list identities to confirm against `tools/reviewed-inputs.json`. Note the `info:count:*` rows. |
| 2 | `02_reviewed_inputs.sql` | Prod | additive `_mig_in_*` tables | After editing the two operator lines (`backup_reference`, `writes_stopped = 1`). Output `inputs recorded`. |
| 3 | `03_gate_report.sql` | Prod (read only) | no | **Every** row `OK`. Any `STOP` names the failing gate: fix the data or the reviewed inputs, regenerate, rerun 2–3. |
| 4 | `04_migrate.sql` | Prod | **the migration** | Runs as one transaction; last output `COMMIT was reached…`. Any error: run `ROLLBACK`, confirm with step 5 that nothing changed, stop. |
| 5 | `05_verify_report.sql` | Prod, **new console session** | no | Every row `OK`; `schema_version = 1`; legacy and new counts and paise sums equal. Save the output with the backup. |

Do steps 1–5 on the scratch copy first (with the same `02` edits) as a full dry run. Then repeat on
production. Deploy the new app release only after production step 5 is all `OK`, and reopen writes only
after you have checked the app against the migrated data.

### What a failed gate does

`04_migrate.sql` re-evaluates every gate inside its own transaction. A failed gate stores a row that
violates a deferred foreign key, so `COMMIT` fails and the whole migration is discarded. Data-copy
statements are additionally conditional on "no failed gate", and the schema version row is written only
when every gate passed. Safe in all three execution styles that were rehearsed (see below). The only
residual assumption is that foreign keys and the transaction are honoured by your console, which is
exactly what `00_canary.sql` proves.

### Abandoning before step 4

Run `09_abort_drop_inputs.sql`. It only removes the additive `_mig_in_*` tables.

## Failure handling and restore

* **Error or failed `COMMIT` in step 4:** run `ROLLBACK`, then run step 5 in a new session. A rolled-back
  migration leaves no `schema_migrations` table and an unchanged legacy schema. Fix the cause and rerun
  from step 3. Running 04 again after success changes nothing (the gates fail on "already applied").
* **Problems after a successful migration, before any new writes:** restore the backup into a *new*
  database and repoint the app:

  ```sh
  turso db create <db-name>-restored --from-file backup-before-001.db
  # or, within the database's point-in-time window:
  turso db create <db-name>-restored --from-db <db-name> --timestamp <RFC3339 time before step 4>
  ```

  then update `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` for that database and redeploy the **old** release.
* **After new writes have been made:** do **not** restore the pre-cutover backup blindly: it would lose
  those writes. Export the new rows first (they use paise and IDs), decide how to re-apply them, and
  only then restore.

## Cleanup (separate approval)

`06_cleanup.sql` removes the legacy objects and the migration working tables. It is **separately
authorised**: run it only after the new release has been live and verified, step 5 is all `OK`, a fresh
backup was taken afterwards, and you were explicitly approved. To approve, set the token to
`CLEANUP-001-APPROVED` and the backup reference in the first `INSERT`. Its gates re-check that every
legacy ID exists in the new tables, no foreign key is violated, and `builders` is still empty; a failed
gate fails the `COMMIT` and nothing is dropped. Removes: `legacy_*` tables, `retailer_ids`,
`contractor_ids` (and their six triggers), `material_defaults`, `app_migrations`, `builders`, `_mig_in_*`
and the other `_mig_*` working tables. Keeps `migration_identity_map`, `_mig_gate` and `_mig_ok`.

## Reviewed identity inputs (for the inspected data)

* **Providers.** Every distinct transaction provider text becomes its own party, with the same label.
  Nothing is merged automatically (a typo such as `Phoneme` would stay a separate party; to merge two
  texts give them the same `label`).
* **Receivers.** Linked only when the text matches exactly one retailer or contractor name. Zero or two
  matches (for example a retailer and a contractor with the same name) stop the migration; resolve with
  `receiverOverrides` (`{"text","role","legacyId"}`) or `archived` entries of kind `receiver`.
* **Missing historical names** (purchases for a deleted retailer, estimations for an unknown material, …)
  stop the migration. Add `archived` entries (`kind`: `retailer`, `contractor`, `receiver`, `material`) to
  create *archived* identities, then regenerate.
* **Same-name parties across roles are never merged.** A party can hold both roles only by an explicit,
  reviewed change after migration.

After editing the JSON run `node database/tools/build-migration-package.mjs` and review the diff.

## Rehearsal evidence

`node database/tools/rehearse.mjs --base <copy-of-legacy.db>` restores the legacy copy into fresh
targets and runs the package three ways: `cli` (a sqlite3 script that keeps going after errors),
`sequence` (sqld, the libSQL server that Turso Cloud is built on, via `executeMultiple`) and `stream`
(sqld, one statement at a time on a single Hrana stream that keeps going after errors, with a naive
split on `;`). It covers: the happy path (all gates, `05` all `OK`, migrated objects identical to
`schema.sql`, query plans, project deletion semantics), a rerun, 18 blocked scenarios (schema drift,
populated `builders`, inexact/negative amounts, quantity precision, orphan links, missing
retailer/material/contractor, unreviewed provider, ambiguous and unknown receivers, case-variant
categories, null category, unknown marker, stale input, no operator attestation, and a failure only the
post-copy gates can see), extra data shapes (contractor bills, custom category, three-decimal quantity,
archived identities) and the cleanup gate. Every blocked scenario must leave the database byte-for-byte
unchanged in every mode.

Limit of that evidence: the **Turso web dashboard itself was not driven** (it needs an authenticated
browser session). `00_canary.sql` is the check that proves the dashboard on the scratch copy; if its
expectations are not met, stop and obtain approval for another execution path rather than trying
variations.
