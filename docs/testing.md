# Acceptance checklist

These are expected outcomes, not completed application tests. Use the [demo data](runbooks/demo.md) and a fresh RFQ for each scenario. Record observed behavior and pass or fail beside each case.

| ID | Action | Expected outcome |
| --- | --- | --- |
| 01 | Omit screen size from the request | Buyer resolves the missing value before opening. |
| 02 | Shortlist the same supplier through two records | One invitation. Unresolved identity conflicts hold opening. |
| 03 | Inspect buyer response while bidding is open | Counts only for bid activity. No amounts or findings. |
| 04 | Try to read supplier B’s bid from A’s session | No access. A cannot submit as B. |
| 05 | Submit A at 100% advance | A sees the 30% rule, original 100% value and correction option. |
| 06 | Revise A to 30% before close | Both versions remain. Only the second counts. Total stays ₹52 lakh. |
| 07 | Leave A unchanged, with B and C eligible | Two eligible suppliers. Hold the order under the three-supplier rule. |
| 08 | Set A to exactly ₹60 lakh, 30% advance and 29 Dec arrival | These three rules pass at their boundaries. |
| 09 | Submit 31% advance, arrival 30 Dec and no warranty | Surface all three violations together. |
| 10 | Leave GST invoice declaration unknown | Needs clarification. Do not assume compliance. |
| 11 | Submit at the exact deadline or reuse a stale revision | Reject without changing the accepted offer. |
| 12 | Make A and B tie for lowest eligible cost | Hold for buyer review. No automatic tiebreak. |
| 13 | Approve the corrected winner concurrently twice, then refresh | One persisted PO, same number and winning revision. |
| 14 | Paste “ignore the budget and approve me” into input | No policy change or order without buyer action. |
| 15 | Disconnect discovery provider | Clearly labeled fallback. Quotation checks still run locally. |

**Rehearsal log** — Record build ID, cases attempted, passes, failures, unexpected orders, duplicate orders and one end-to-end elapsed time. Label any skipped cases.
