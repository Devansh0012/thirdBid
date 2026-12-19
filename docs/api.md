# Proposed API

All routes are relative to `/api`. JSON amounts use integer INR paise, dates use YYYY-MM-DD, and timestamps use UTC. Separate buyer access from the invitation-scoped supplier session. The server derives the supplier from the session.

| Method and route | Caller | Contract |
| --- | --- | --- |
| POST /requests/parse | Buyer | Text in, candidate fields and missing fields out. No automatic publication. |
| POST /rfqs | Buyer | Save confirmed requirements and policy as a draft. Return ID. |
| GET /rfqs/:id/candidates | Buyer | Return suggested names, source, domain and match reasons. |
| POST /rfqs/:id/open | Buyer | Accept confirmed supplier list and deadline. Freeze rules and create private invitations. |
| POST /invites/redeem | Supplier | Exchange invitation token for a scoped session. |
| GET /supplier/rfq | Supplier | Return common requirements, deadline, own latest version and own order if awarded. |
| POST /supplier/bids | Supplier | Accept a complete version with expected prior revision. Return receipt, findings and eligibility. |
| GET /rfqs/:id | Buyer | While open return request metadata and aggregate counts only. After close include versions, findings, totals and recommendation or hold reason. |
| POST /rfqs/:id/approve | Buyer | Accept recommended bid version ID. Re-evaluate, persist and return a sandbox receipt. Retry returns the same PO. |

## Example supplier submission

```json
{
  "expectedRevision": 0,
  "matchesSpecAndQuantity": true,
  "unitPricePaise": 10400000,
  "arrivalDate": "2026-12-26",
  "advancePercent": 100,
  "manufacturerWarranty": true,
  "gstInvoice": true
}
```

## Example receipt

```json
{
  "revision": 1,
  "totalPaise": 520000000,
  "eligibility": "INELIGIBLE",
  "findings": [
    {
      "rule": "ADVANCE",
      "status": "FAIL",
      "field": "advancePercent",
      "actual": 100,
      "maximum": 30,
      "message": "Advance exceeds the 30% limit. Revise before close."
    }
  ]
}
```

The example shows only failed checks. Persist all rule results. To correct, resend all fields with expectedRevision 1 and advancePercent 30. Keep both versions. A policy failure is a successful submission.

Use 403 for access outside the session, 409 for closed bidding, stale revisions or blocked approval, and 422 for malformed fields. Return an error code and actionable message without revealing other bids. Never accept client-calculated totals or eligibility.
