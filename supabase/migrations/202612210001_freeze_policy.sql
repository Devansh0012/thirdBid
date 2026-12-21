-- No backfill. Run locally only pending human review of existing workflows.
CREATE FUNCTION public.guard_published_request() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.state <> 'DRAFT' AND NEW.state = 'DRAFT'
     OR ((OLD.state <> 'DRAFT' OR NEW.state <> 'DRAFT')
         AND NEW.policy_snapshot IS DISTINCT FROM OLD.policy_snapshot) THEN
    RAISE EXCEPTION 'Published policy is frozen' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER freeze_policy BEFORE UPDATE OF state, policy_snapshot ON public.procurement_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_published_request();

CREATE FUNCTION public.guard_published_item() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  target uuid;
  current_state text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.request_id IS DISTINCT FROM OLD.request_id THEN
    RAISE EXCEPTION 'Cannot move an item between requests' USING ERRCODE = '23514';
  END IF;
  target := CASE WHEN TG_OP = 'DELETE' THEN OLD.request_id ELSE NEW.request_id END;
  -- Serialize changes with opening the request.
  SELECT state INTO current_state FROM public.procurement_requests WHERE id = target FOR UPDATE;
  IF current_state IS DISTINCT FROM 'DRAFT' THEN
    RAISE EXCEPTION 'Published item is frozen' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER freeze_item BEFORE INSERT OR UPDATE OR DELETE ON public.procurement_items
  FOR EACH ROW EXECUTE FUNCTION public.guard_published_item();
