-- Migration 002: dashboard_summary view (read-only; no table or data changes).
-- One row per project, plus one row with project_id IS NULL holding the all-projects totals.
-- Paid amounts keep the dashboard's rule: all transactions received by the project's contractor
-- count as contractor payments, every other transaction as material payments.
-- Apply once, with the matching app release (REQUIRED_SCHEMA_VERSION = 2).

BEGIN;

CREATE VIEW dashboard_summary AS
SELECT
  p.id AS project_id,
  p.total_service_charge_paise AS service_charge_paise,
  COALESCE((SELECT SUM(e.total_cost_paise) FROM project_estimations e WHERE e.project_id = p.id), 0) AS estimated_material_paise,
  (SELECT COALESCE(SUM(t.amount_paise), 0) FROM transactions t
     WHERE t.receiver_party_id = (SELECT c.party_id FROM contractors c WHERE c.id = p.contractor_id)) AS contractor_paid_paise,
  (SELECT COALESCE(SUM(t.amount_paise), 0) FROM transactions t)
    - (SELECT COALESCE(SUM(t.amount_paise), 0) FROM transactions t
         WHERE t.receiver_party_id = (SELECT c.party_id FROM contractors c WHERE c.id = p.contractor_id)) AS material_paid_paise,
  (SELECT COALESCE(SUM(total_price_paise), 0) FROM material_purchases) AS total_material_cost_paise,
  (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions) AS total_transactions_paise
FROM projects p
UNION ALL
SELECT
  NULL,
  (SELECT COALESCE(SUM(total_service_charge_paise), 0) FROM projects),
  0,
  0,
  0,
  (SELECT COALESCE(SUM(total_price_paise), 0) FROM material_purchases),
  (SELECT COALESCE(SUM(amount_paise), 0) FROM transactions);

INSERT INTO schema_migrations (version, name) VALUES (2, 'dashboard-summary-view');

COMMIT;
