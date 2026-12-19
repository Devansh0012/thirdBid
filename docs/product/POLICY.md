# Quotation policy

**One question** — Does this offer meet the terms the buyer confirmed before bidding opened?

The following laptop policy is a fictional buyer configuration. Freeze it when the RFQ opens. Show every supplier the same constraints and deadline. A change requires a new RFQ.

| Code | Demo requirement | If it fails |
| --- | --- | --- |
| SPEC | Confirm 50 matching 15-inch M5 MacBook Air units, 24 GB RAM and 512 GB SSD | Flag the scope mismatch |
| TOTAL | Unit price includes tax and delivery. Total at most ₹60,00,000 | Show the excess amount |
| DELIVERY | Arrival in Bengaluru by 29 Dec 2026 inclusive | Show promised and required dates |
| ADVANCE | Advance at most 30% | Suggest 30% or lower |
| WARRANTY | Supplier declares manufacturer warranty included | Request a corrected declaration if appropriate |
| INVOICE | Supplier agrees to provide a GST invoice | Request confirmation |

## Apply the rules

1. Reject malformed input, negative percentages, zero prices and invalid dates before saving. A valid offer can still violate policy.
2. For each rule return PASS, FAIL or UNKNOWN, the source field, actual value, expected condition and a plain-language reason. Missing declarations produce UNKNOWN. A declaration is self-reported.
3. Any FAIL makes the offer **Ineligible**. Otherwise any UNKNOWN makes it **Needs clarification**. Only all PASS yields **Eligible**. Show every finding.
4. Let each supplier revise on equal terms before the deadline. The latest accepted version replaces the prior offer in the comparison. Never merge the best fields across versions.
5. After close, require at least three distinct eligible suppliers for this example. Hold if identity duplicates are unresolved, participation falls short or the lowest total ties. Open a fresh round for more bids. Never silently lower the threshold.
6. Rank by all-inclusive unit price in paise multiplied by quantity. Recommend the unique lowest eligible total. Require buyer approval and recheck before issuing one order.

## Example finding

> **Advance exceeds policy.** You requested 100% upfront. This buyer allows up to 30%. You can revise your offer before bidding closes.

For a ₹52 lakh bid, 100% requires ₹52 lakh upfront. At 30%, upfront exposure is ₹15.6 lakh. The ₹36.4 lakh difference is deferred payment, not a discount. The supplier must accept the revised term. No model may edit the bid.

Only the supplier sees its findings before close. The buyer sees original and revised terms after close. An unresolved quotation never qualifies by default.
