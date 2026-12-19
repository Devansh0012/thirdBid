-- AI + data integrations (owner: nora). Server-only tables: RLS on, no anon/authenticated access.

-- Provider response cache (Crustdata). key = endpoint + sha256(request). No credentials stored.
CREATE TABLE provider_cache (
  key text PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('crustdata','openai')),
  endpoint text NOT NULL,
  payload jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX provider_cache_age ON provider_cache(provider, fetched_at);

-- Persisted supplier discovery runs per procurement request.
CREATE TABLE supplier_searches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES procurement_requests(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES profiles(id),
  data_status text NOT NULL CHECK (data_status IN ('LIVE','CACHED','DEMO')),
  query jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_search_request ON supplier_searches(org_id, request_id, created_at DESC);

-- AI-written artifacts (RFQ document, comparison/decision summaries, supplier assistance).
-- input_hash ties an artifact to the exact facts it was generated from.
CREATE TABLE ai_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES procurement_requests(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('RFQ_DOCUMENT','INSIGHTS','SUPPLIER_ASSIST')),
  subject text NOT NULL DEFAULT '',          -- e.g. bid revision id for SUPPLIER_ASSIST
  input_hash text NOT NULL,
  model text NOT NULL,
  content jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, kind, subject, input_hash)
);
CREATE INDEX ai_artifact_lookup ON ai_artifacts(org_id, request_id, kind, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['provider_cache','supplier_searches','ai_artifacts'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;
