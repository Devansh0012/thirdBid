CREATE TABLE profiles (
 id uuid PRIMARY KEY REFERENCES auth.users(id), email text NOT NULL, full_name text
);
CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK(length(trim(name)) >= 2),
 slug text NOT NULL UNIQUE
);
CREATE TYPE org_role AS ENUM ('ORGANIZATION_ADMIN','PROCUREMENT_MANAGER','FINANCE_APPROVER');
CREATE TABLE organization_members (
 org_id uuid REFERENCES organizations NOT NULL, user_id uuid REFERENCES profiles NOT NULL,
 role org_role NOT NULL, joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,user_id)
);
CREATE INDEX member_user ON organization_members(user_id);
CREATE TABLE member_invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid REFERENCES organizations NOT NULL,
 email text NOT NULL, role org_role NOT NULL, token_digest text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL, accepted_at timestamptz
);
CREATE UNIQUE INDEX one_member_invite ON member_invites(org_id,lower(email)) WHERE accepted_at IS NULL;
CREATE TABLE procurement_policies (
 org_id uuid PRIMARY KEY REFERENCES organizations, defaults jsonb NOT NULL DEFAULT '{}',
 finance_approval_required boolean NOT NULL DEFAULT true
);
CREATE TABLE procurement_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations,
 created_by uuid NOT NULL REFERENCES profiles, title text NOT NULL, policy_snapshot jsonb NOT NULL,
 state text NOT NULL DEFAULT 'DRAFT' CHECK(state IN ('DRAFT','OPEN','CLOSED','ORDERED')),
 opens_at timestamptz, closes_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(org_id,id), CHECK (closes_at > opens_at)
);
CREATE INDEX request_owner ON procurement_requests(created_by);
CREATE INDEX request_state ON procurement_requests(org_id,state,created_at DESC);
CREATE TABLE procurement_items (
 request_id uuid PRIMARY KEY REFERENCES procurement_requests, description text NOT NULL,
 quantity integer NOT NULL CHECK(quantity>0), spec jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE suppliers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations,
 name text NOT NULL, domain text, norm_key text NOT NULL, crustdata_id text, source text NOT NULL,
 UNIQUE(org_id,norm_key), UNIQUE(org_id,id)
);
CREATE TABLE supplier_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, request_id uuid NOT NULL, supplier_id uuid NOT NULL,
 token_digest text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, redeemed_at timestamptz,
 session_digest text UNIQUE, session_expires_at timestamptz,
 FOREIGN KEY(org_id,request_id) REFERENCES procurement_requests(org_id,id),
 FOREIGN KEY(org_id,supplier_id) REFERENCES suppliers(org_id,id),
 UNIQUE(request_id,supplier_id), UNIQUE(request_id,id)
);
CREATE INDEX invitation_supplier ON supplier_invitations(org_id,supplier_id);
CREATE TABLE quotations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL, invitation_id uuid NOT NULL UNIQUE,
 latest_revision integer NOT NULL DEFAULT 0 CHECK(latest_revision>=0),
 FOREIGN KEY(request_id,invitation_id) REFERENCES supplier_invitations(request_id,id), UNIQUE(request_id,id)
);
CREATE TABLE quotation_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL, quotation_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), fields jsonb NOT NULL,
 unit_price_paise bigint NOT NULL CHECK(unit_price_paise>0), total_paise bigint NOT NULL CHECK(total_paise>0),
 advance_percent integer NOT NULL CHECK(advance_percent BETWEEN 0 AND 100),
 advance_paise bigint NOT NULL CHECK(advance_paise BETWEEN 0 AND total_paise),
 eligibility text NOT NULL CHECK(eligibility IN ('ELIGIBLE','INELIGIBLE','NEEDS_CLARIFICATION')),
 findings jsonb NOT NULL, submitted_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(request_id,quotation_id) REFERENCES quotations(request_id,id),
 UNIQUE(quotation_id,revision), UNIQUE(request_id,id)
);
CREATE TABLE approvals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES procurement_requests,
 revision_id uuid NOT NULL, requested_by uuid NOT NULL REFERENCES profiles, requested_at timestamptz NOT NULL DEFAULT now(),
 note text, status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
 decided_by uuid REFERENCES profiles, decided_at timestamptz, comment text,
 CHECK(decided_by <> requested_by),
 CHECK((status='PENDING' AND decided_by IS NULL AND decided_at IS NULL) OR
       (status<>'PENDING' AND decided_by IS NOT NULL AND decided_at IS NOT NULL)),
 FOREIGN KEY(request_id,revision_id) REFERENCES quotation_revisions(request_id,id),
 UNIQUE(request_id,id,revision_id)
);
CREATE UNIQUE INDEX pending_approval ON approvals(request_id) WHERE status='PENDING';
CREATE INDEX approval_revision ON approvals(revision_id);
CREATE INDEX approval_requester ON approvals(requested_by);
CREATE INDEX approval_decider ON approvals(decided_by);
CREATE TABLE purchase_orders (
 po_number text PRIMARY KEY, request_id uuid NOT NULL UNIQUE, approval_id uuid NOT NULL UNIQUE, revision_id uuid NOT NULL,
 total_paise bigint NOT NULL CHECK(total_paise>0), advance_paise bigint NOT NULL CHECK(advance_paise BETWEEN 0 AND total_paise),
 status text NOT NULL DEFAULT 'ISSUED' CHECK(status IN ('ISSUED','ACKNOWLEDGED')),
 acknowledged_at timestamptz, CHECK((status='ACKNOWLEDGED')=(acknowledged_at IS NOT NULL)),
 FOREIGN KEY(request_id,approval_id,revision_id) REFERENCES approvals(request_id,id,revision_id)
);
CREATE INDEX order_revision ON purchase_orders(revision_id);
CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, user_id uuid NOT NULL,
 kind text NOT NULL, title text NOT NULL, body text NOT NULL, href text, read_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(org_id,user_id) REFERENCES organization_members(org_id,user_id)
);
CREATE INDEX notification_member ON notifications(org_id,user_id,created_at DESC);
CREATE INDEX notification_read ON notifications(user_id,read_at);
CREATE TABLE audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES organizations,
 actor_type text NOT NULL DEFAULT 'MEMBER', actor_id uuid NOT NULL, action text NOT NULL, entity text NOT NULL,
 entity_id uuid NOT NULL, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_org ON audit_logs(org_id,entity_id,created_at DESC);

-- Supabase grants public-schema privileges by default. Revoke table privileges
-- as well as enabling RLS, including TRUNCATE, which does not check policies.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['profiles','organizations','organization_members','member_invites','procurement_policies',
 'procurement_requests','procurement_items','suppliers','supplier_invitations','quotations','quotation_revisions',
 'approvals','purchase_orders','notifications','audit_logs'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',t);
   IF EXISTS(SELECT FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename=t) THEN
     EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I',t);
   END IF;
 END LOOP;
END $$;
GRANT SELECT ON profiles, organization_members, notifications TO authenticated;
CREATE POLICY self_profile ON profiles FOR SELECT TO authenticated USING (id=(SELECT auth.uid()));
CREATE POLICY own_memberships ON organization_members FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()));
CREATE POLICY own_notifications ON notifications FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()));
