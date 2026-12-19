-- SiteLedger target schema, version 1 ("id-based-schema").
--
-- REFERENCE / FRESH-DATABASE DEFINITION ONLY.
-- Never paste this over the populated live database. The live database is moved to this
-- schema by database/migrations/001_id_based_schema/ (see database/README.md).
--
-- Conventions
--   * Every relationship is an integer foreign key. Names are attributes, never join keys.
--   * Currency is INR only. Money and monetary rates are integer paise (*_paise).
--       amounts : 0 .. 1,000,000,000,000 paise   (INR 10 billion)
--       rates   : 0 .. 1,000,000,000 paise       (INR 10 million per unit)
--   * Quantities are exact decimals stored as integer thousandths (*_qty_milli / quantity_milli):
--       0 .. 1,000,000,000 thousandths           (1,000,000.000 units, 3 decimal places)
--     rate_paise * quantity_milli <= 1e18 < 2^63, so SQLite integer arithmetic cannot overflow.
--     Calculated totals: round_half_up(rate_paise * quantity_milli / 1000) -- computed in the
--     application with BigInt, never with floating point. Recorded totals are stored as-is.
--   * Timestamps are UTC ISO-8601 text with milliseconds: YYYY-MM-DDTHH:MM:SS.mmmZ.
--   * Foreign keys must be enforced on every connection: PRAGMA foreign_keys = ON.

PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------------------
-- Metadata
-- ---------------------------------------------------------------------------------------

CREATE TABLE database_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE schema_migrations (
  version    INTEGER PRIMARY KEY CHECK (version > 0),
  name       TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One-time seed/migration markers. A marker means "this default set was already applied", so
-- defaults the user deleted are never recreated.
CREATE TABLE seed_markers (
  name        TEXT PRIMARY KEY,
  recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Audit trail of every identity the migration assigned (source -> target). Written once by the
-- live migration; empty in a fresh database.
CREATE TABLE migration_identity_map (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  migration    INTEGER NOT NULL,
  source_table TEXT NOT NULL,
  source_key   TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id    INTEGER NOT NULL,
  basis        TEXT NOT NULL CHECK (basis IN (
                 'preserved_id', 'exact_name_match', 'reviewed_mapping', 'derived_lookup', 'catalog_seed',
                 'new_identity')),
  UNIQUE (migration, source_table, source_key, target_table)
);

-- ---------------------------------------------------------------------------------------
-- Lookup tables (ID-based categories, units, service types)
-- ---------------------------------------------------------------------------------------

CREATE TABLE retailer_categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  archived_at TEXT
);

CREATE TABLE service_provider_categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  archived_at TEXT
);

CREATE TABLE units (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  archived_at TEXT
);

-- applies_contractor_default_rate = 1: the contractor's default rate pre-fills the project rate
-- (this replaces the old hard-coded 'Sq Ft' name check).
CREATE TABLE service_types (
  id                              INTEGER PRIMARY KEY AUTOINCREMENT,
  name                            TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(name) > 0 AND name = trim(name)),
  applies_contractor_default_rate INTEGER NOT NULL DEFAULT 0 CHECK (applies_contractor_default_rate IN (0, 1)),
  archived_at                     TEXT
);

-- ---------------------------------------------------------------------------------------
-- Parties and directory roles
-- ---------------------------------------------------------------------------------------

-- Common identity for anybody who pays or is paid. Two different people with the same name are
-- two parties. Renaming updates display_name; original_name never changes.
CREATE TABLE parties (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  display_name  TEXT NOT NULL CHECK (length(display_name) > 0 AND display_name = trim(display_name)),
  original_name TEXT NOT NULL,
  origin        TEXT NOT NULL DEFAULT 'user' CHECK (origin IN (
                  'user', 'legacy_retailer', 'legacy_contractor', 'legacy_provider', 'legacy_historical')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  archived_at   TEXT
);
CREATE INDEX idx_parties_display_name ON parties (display_name COLLATE NOCASE) WHERE archived_at IS NULL;

CREATE TABLE retailers (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  party_id               INTEGER NOT NULL UNIQUE REFERENCES parties (id),
  category_id            INTEGER NOT NULL REFERENCES retailer_categories (id),
  default_delivery_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_delivery_paise BETWEEN 0 AND 1000000000),
  phone                  TEXT,
  archived_at            TEXT
);
CREATE INDEX idx_retailers_category ON retailers (category_id);

CREATE TABLE contractors (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  party_id           INTEGER NOT NULL UNIQUE REFERENCES parties (id),
  category_id        INTEGER NOT NULL REFERENCES service_provider_categories (id),
  default_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_rate_paise BETWEEN 0 AND 1000000000),
  phone              TEXT,
  archived_at        TEXT
);
CREATE INDEX idx_contractors_category ON contractors (category_id);

-- ---------------------------------------------------------------------------------------
-- Materials
-- ---------------------------------------------------------------------------------------

-- Shared by any number of projects and purchases.
-- delivery_mode: 'flat'     = the retailer's default delivery charge applies once per purchase
--                'per_unit' = the charge applies per unit purchased (e.g. Sand, Stone)
CREATE TABLE material_catalog (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  name                TEXT NOT NULL CHECK (length(name) > 0 AND name = trim(name)),
  default_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_price_paise BETWEEN 0 AND 1000000000),
  delivery_mode       TEXT NOT NULL DEFAULT 'flat' CHECK (delivery_mode IN ('flat', 'per_unit')),
  archived_at         TEXT
);
CREATE UNIQUE INDEX uq_material_catalog_active_name ON material_catalog (name COLLATE NOCASE) WHERE archived_at IS NULL;

-- ---------------------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------------------

-- One contractor per project; a contractor may serve many projects. The service terms are the
-- project's own recorded terms, not recalculated from the contractor's defaults.
CREATE TABLE projects (
  id                             INTEGER PRIMARY KEY AUTOINCREMENT,
  name                           TEXT NOT NULL CHECK (length(trim(name)) > 0),
  contractor_id                  INTEGER NOT NULL REFERENCES contractors (id),
  contractor_name_snapshot       TEXT NOT NULL,
  service_type_id                INTEGER NOT NULL REFERENCES service_types (id),
  service_provider_category_id   INTEGER NOT NULL REFERENCES service_provider_categories (id),
  service_rate_paise             INTEGER NOT NULL CHECK (service_rate_paise BETWEEN 0 AND 1000000000),
  service_qty_milli              INTEGER NOT NULL CHECK (service_qty_milli BETWEEN 0 AND 1000000000),
  total_service_charge_paise     INTEGER NOT NULL CHECK (total_service_charge_paise BETWEEN 0 AND 1000000000000)
);
CREATE INDEX idx_projects_contractor ON projects (contractor_id);

CREATE TABLE project_estimations (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id        INTEGER NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  material_id       INTEGER NOT NULL REFERENCES material_catalog (id),
  unit_id           INTEGER NOT NULL REFERENCES units (id),
  quantity_milli    INTEGER NOT NULL CHECK (quantity_milli BETWEEN 0 AND 1000000000),
  unit_price_paise  INTEGER NOT NULL DEFAULT 0 CHECK (unit_price_paise BETWEEN 0 AND 1000000000),
  total_cost_paise  INTEGER NOT NULL DEFAULT 0 CHECK (total_cost_paise BETWEEN 0 AND 1000000000000)
);
CREATE INDEX idx_estimations_project ON project_estimations (project_id);
CREATE INDEX idx_estimations_material ON project_estimations (material_id);

-- ---------------------------------------------------------------------------------------
-- Purchases, payments, bills
-- ---------------------------------------------------------------------------------------

-- Many purchases may reference the same material and project (no uniqueness on the pair).
-- delivery_charge_paise is the delivery value as entered for this purchase: the flat charge, or the
-- per-unit rate when the material's delivery_mode is 'per_unit'. total_price_paise is the recorded total.
CREATE TABLE material_purchases (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  material_id             INTEGER NOT NULL REFERENCES material_catalog (id),
  retailer_id             INTEGER NOT NULL REFERENCES retailers (id),
  project_id              INTEGER REFERENCES projects (id) ON DELETE SET NULL,
  material_name_snapshot  TEXT NOT NULL,
  retailer_name_snapshot  TEXT NOT NULL,
  quantity_milli          INTEGER NOT NULL CHECK (quantity_milli BETWEEN 0 AND 1000000000),
  unit_price_paise        INTEGER NOT NULL CHECK (unit_price_paise BETWEEN 0 AND 1000000000),
  delivery_charge_paise   INTEGER NOT NULL DEFAULT 0 CHECK (delivery_charge_paise BETWEEN 0 AND 1000000000000),
  total_price_paise       INTEGER NOT NULL CHECK (total_price_paise BETWEEN 0 AND 1000000000000),
  delivery_date           TEXT NOT NULL CHECK (delivery_date GLOB
    '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
CREATE INDEX idx_purchases_project_date ON material_purchases (project_id, delivery_date);
CREATE INDEX idx_purchases_retailer ON material_purchases (retailer_id, delivery_date);
CREATE INDEX idx_purchases_material ON material_purchases (material_id);

CREATE TABLE transactions (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_party_id       INTEGER NOT NULL REFERENCES parties (id),
  receiver_party_id       INTEGER NOT NULL REFERENCES parties (id),
  project_id              INTEGER REFERENCES projects (id) ON DELETE SET NULL,
  provider_name_snapshot  TEXT NOT NULL,
  receiver_name_snapshot  TEXT NOT NULL,
  amount_paise            INTEGER NOT NULL CHECK (amount_paise BETWEEN 0 AND 1000000000000),
  date_time               TEXT NOT NULL CHECK (date_time GLOB
    '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
CREATE INDEX idx_transactions_project_date ON transactions (project_id, date_time);
CREATE INDEX idx_transactions_receiver ON transactions (receiver_party_id, date_time);
CREATE INDEX idx_transactions_provider ON transactions (provider_party_id);

-- Retained: the app reads it for service-provider history and project deletion.
CREATE TABLE contractor_bills (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  contractor_id            INTEGER NOT NULL REFERENCES contractors (id),
  project_id               INTEGER REFERENCES projects (id) ON DELETE SET NULL,
  contractor_name_snapshot TEXT NOT NULL,
  description              TEXT,
  quantity_milli           INTEGER NOT NULL CHECK (quantity_milli BETWEEN 0 AND 1000000000),
  rate_paise               INTEGER NOT NULL CHECK (rate_paise BETWEEN 0 AND 1000000000),
  amount_paise             INTEGER NOT NULL CHECK (amount_paise BETWEEN 0 AND 1000000000000),
  bill_date                TEXT NOT NULL CHECK (bill_date GLOB
    '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
CREATE INDEX idx_bills_contractor ON contractor_bills (contractor_id, bill_date);
CREATE INDEX idx_bills_project ON contractor_bills (project_id);

-- ---------------------------------------------------------------------------------------
-- Seed and lookup values
-- ---------------------------------------------------------------------------------------

INSERT INTO database_meta (key, value) VALUES
  ('currency', 'INR'),
  ('money_unit', 'paise'),
  ('quantity_scale', '1000');

-- 'General' keeps the lowest ID in each category table so it is the stable default.
INSERT INTO retailer_categories (name) VALUES
  ('General'), ('Builders'), ('Electric'), ('Hardware'), ('Marbles'), ('Paint'),
  ('Plumbing'), ('Sanitaryware'), ('Steel'), ('Tiles'), ('Timber');

INSERT INTO service_provider_categories (name) VALUES
  ('General'), ('Carpenter'), ('Electrician'), ('Mason'), ('Painter'), ('Plumber'), ('Tiler'), ('Welder');

INSERT INTO units (name) VALUES ('Bags'), ('Pcs'), ('VC'), ('Kg'), ('Ton');

INSERT INTO service_types (name, applies_contractor_default_rate) VALUES
  ('Sq Ft', 1), ('Lump Sum', 0), ('Daily Rate', 0);

INSERT INTO material_catalog (name, default_price_paise, delivery_mode) VALUES
  ('Cement', 37000, 'flat'),
  ('Bricks', 1250, 'flat'),
  ('Sand', 190000, 'per_unit'),
  ('Stone', 190000, 'per_unit'),
  ('8 Bar', 33600, 'flat'),
  ('10 Bar', 52000, 'flat'),
  ('12 Bar', 74200, 'flat'),
  ('7x7 Ring', 1250, 'flat');

INSERT INTO seed_markers (name) VALUES ('material-catalog-defaults-v1');

INSERT INTO schema_migrations (version, name) VALUES (1, 'id-based-schema');
