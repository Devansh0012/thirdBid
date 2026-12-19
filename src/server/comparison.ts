import { randomBytes } from "node:crypto";
import type { BuyerRfqView, PurchaseOrder, SupplierResult, SupplierSource } from "@/lib/contract";
import { db } from "./db";
import { decide } from "./evaluator";
import { fail } from "./http";
import { readOrder, round } from "./rfqs";
import { versions } from "./supplier";

type Participant = {
  supplierId: string; name: string; domain: string | null; source: SupplierSource;
  invitationId: string; submitted: number;
};

function comparison(id: string, owner: string): BuyerRfqView {
  const rfq = round(id, new Date().toISOString(), owner);
  const closed = rfq.state === "CLOSED" || rfq.state === "ORDERED";
  const participants = db().prepare<[string], Participant>(`
    SELECT s.id AS supplierId, s.name, s.domain, s.source, i.id AS invitationId,
      EXISTS(SELECT 1 FROM bid_versions WHERE invitation_id = i.id) AS submitted
    FROM suppliers s JOIN invitations i ON i.supplier_id = s.id
    WHERE s.rfq_id = ? ORDER BY s.rowid
  `).all(id);
  const view: BuyerRfqView = {
    ...rfq, invitedCount: participants.length,
    respondedCount: participants.filter(p => p.submitted).length,
    suppliers: participants.map(({ supplierId, name, domain, source, submitted }) =>
      ({ supplierId, name, domain, source, responded: closed ? Boolean(submitted) : null })),
  };
  if (!closed) return view;

  const results: SupplierResult[] = participants.map(({ supplierId, name, domain, source, invitationId }) => {
    const history = versions(invitationId, rfq.policy);
    return { supplierId, name, domain, source, versions: history, latest: history.at(-1) ?? null };
  });
  const latest = results.flatMap(r => r.latest ? [{ ...r.latest, supplierId: r.supplierId }] : []);
  return { ...view, results, decision: decide(rfq.policy, latest), order: readOrder(id) };
}

export function buyerView(id: string, owner: string) {
  return db().transaction(() => comparison(id, owner))();
}

export function approve(id: string, owner: string, bidVersionId: string): PurchaseOrder {
  return db().transaction(() => {
    const view = comparison(id, owner);
    if (view.order?.bidVersionId === bidVersionId) return view.order;
    if (view.state !== "CLOSED") fail("RFQ_NOT_CLOSED", "Approval requires a closed, unordered RFQ.");
    const winner = view.results?.find(r => r.latest?.id === bidVersionId);
    if (view.decision?.status !== "RECOMMENDED" || view.decision.bidVersionId !== bidVersionId || !winner?.latest) {
      fail("APPROVAL_BLOCKED", "Only the current recommended version can be approved.");
    }
    // The immediate transaction holds the write lock through the insert.
    const taken = db().prepare("SELECT 1 FROM orders WHERE po_number = ?");
    let poNumber: string;
    do {
      poNumber = "SANDBOX-PO-" + randomBytes(4).toString("hex").toUpperCase();
    } while (taken.get(poNumber));
    const order: PurchaseOrder = {
      poNumber, rfqId: id, bidVersionId,
      supplierId: winner.supplierId, supplierName: winner.name, revision: winner.latest.revision,
      totalPaise: view.decision.totalPaise, advancePercent: winner.latest.fields.advancePercent,
      advancePaise: winner.latest.advancePaise, approvedAt: view.serverNow, sandbox: true,
    };
    db().prepare(`INSERT INTO orders(po_number,rfq_id,bid_version_id,total_paise,policy_json,approved_at,receipt_json)
      VALUES (?,?,?,?,?,?,?)`).run(order.poNumber, id, bidVersionId, order.totalPaise,
        JSON.stringify(view.policy), order.approvedAt, JSON.stringify(order));
    return order;
  }).immediate();
}
