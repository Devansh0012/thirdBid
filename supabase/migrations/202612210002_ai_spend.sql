CREATE SCHEMA IF NOT EXISTS thirdbid_private;
CREATE TABLE thirdbid_private.ai_spend_monthly (
  bucket text PRIMARY KEY,
  debited bigint NOT NULL CHECK (debited BETWEEN 0 AND 25000000000)
);
REVOKE ALL ON thirdbid_private.ai_spend_monthly FROM PUBLIC, anon, authenticated;
