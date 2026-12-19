# Demo boundaries

Use fictional bids and sandbox orders. No real supplier outreach, funds, bank details or personal documents.

- Keep the buyer view in an owner-only session. Separate it from invitation sessions. Never project live buyer credentials.
- Give each supplier a distinct, expiring invitation. Redeem it once, store only its digest, and keep the resulting session scoped to that supplier and RFQ. A link is a demo access mechanism, not identity proof.
- Keep the supplier session available for reading its own receipt after close. Stop writes at the common server deadline.
- Before close, omit prices, findings, bid history and rankings from buyer responses. Never expose competitor data in a supplier response. Keep tokens and bid contents out of logs.
- Keep provider keys server-side. Treat all pasted text as data. Only confirmed buyer input sets policy. A model cannot approve an order.
- Label the prototype’s sealed bidding as application-level access control. A database administrator could inspect stored prices. Do not claim independently verifiable secrecy.
- Use a new fictional case for each rehearsal. Do not publish invitation links or embed real credentials in recordings.

If any private price appears early, stop the round, invalidate the invitations, fix the access check and rerun the isolation tests with fresh data.
