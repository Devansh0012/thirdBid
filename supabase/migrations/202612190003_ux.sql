-- Clarification ends this approval attempt. A new recommendation gets a new row.
-- Keep the independent decision metadata and no-self-approval checks intact.
ALTER TABLE approvals
  DROP CONSTRAINT approvals_status_check,
  ADD CONSTRAINT approvals_status_check
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CLARIFICATION_REQUESTED')),
  ADD CONSTRAINT approvals_clarification_comment_check
    CHECK (status <> 'CLARIFICATION_REQUESTED' OR (comment IS NOT NULL AND comment ~ '[^[:space:]]'));
