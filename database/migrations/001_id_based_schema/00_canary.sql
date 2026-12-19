-- 00_canary.sql  RUN ONLY ON A SCRATCH COPY OF THE DATABASE, NEVER ON PRODUCTION.
-- Proves that the console you will use keeps a transaction open across statements, that
-- ROLLBACK discards DDL, and that a failed gate makes COMMIT fail. Run each numbered block
-- separately, in order, and compare the output with the expectation printed above it.
-- If any expectation is not met STOP: do not run the migration with this console.

-- BLOCK 1 expect foreign_keys = 1
PRAGMA foreign_keys = ON
;
SELECT foreign_keys AS foreign_keys_on, sqlite_version() AS sqlite_version FROM pragma_foreign_keys
;

-- BLOCK 2 transaction must hold across statements. Run these four statements in this order.
BEGIN IMMEDIATE
;
CREATE TABLE canary_rolled_back (id INTEGER PRIMARY KEY)
;
INSERT INTO canary_rolled_back (id) VALUES (1)
;
ROLLBACK
;
-- BLOCK 2 check: expect 0
SELECT COUNT(*) AS must_be_zero FROM sqlite_master WHERE name = 'canary_rolled_back'
;

-- BLOCK 3 a failed gate must make COMMIT fail. The COMMIT below is EXPECTED TO ERROR with
-- FOREIGN KEY constraint failed. If it succeeds, STOP.
CREATE TABLE canary_ok (v INTEGER PRIMARY KEY)
;
INSERT INTO canary_ok (v) VALUES (1)
;
CREATE TABLE canary_gate (ok INTEGER NOT NULL REFERENCES canary_ok (v) DEFERRABLE INITIALLY DEFERRED)
;
BEGIN IMMEDIATE
;
CREATE TABLE canary_must_not_exist (id INTEGER PRIMARY KEY)
;
INSERT INTO canary_gate (ok) VALUES (0)
;
COMMIT
;
-- If the console reports that no transaction is active the next statement is harmless.
ROLLBACK
;
-- BLOCK 3 check: expect 0
SELECT COUNT(*) AS must_be_zero FROM sqlite_master WHERE name = 'canary_must_not_exist'
;

-- BLOCK 4 tidy the scratch database
DROP TABLE canary_gate
;
DROP TABLE canary_ok
;
