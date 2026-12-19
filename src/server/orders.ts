import type { NextRequest } from "next/server";
import { buyerRead } from "./buyer";
import { fail } from "./http";
import type { Approval, ApprovalStatus, PurchaseOrderDocument, PurchaseOrderV2 } from "@/lib/contract";
import { db, money, type Sql } from "./db";

const joins = `
 JOIN procurement_requests r ON r.id=a.request_id
 JOIN quotation_revisions v ON v.id=a.revision_id
 JOIN quotations q ON q.id=v.quotation_id
 JOIN supplier_invitations winner ON winner.id=q.invitation_id
 JOIN suppliers s ON s.id=winner.supplier_id`;

const orderColumns = `o.po_number AS "poNumber",o.request_id AS "rfqId",
    o.revision_id AS "bidVersionId", s.id AS "supplierId",s.name AS "supplierName",v.revision,
    o.total_paise AS "totalPaise",v.advance_percent AS "advancePercent",o.advance_paise AS "advancePaise",
    a.decided_at AS "approvedAt",true AS sandbox,o.status,o.acknowledged_at AS "acknowledgedAt",a.id AS "approvalId"`;
const orderFrom = `FROM purchase_orders o JOIN approvals a ON a.id=o.approval_id ${joins}`;
export const orderSelect = `SELECT ${orderColumns} ${orderFrom}`;

export const approvalSelect = `SELECT a.id,r.id AS "rfqId",r.title AS "rfqTitle",v.id AS "bidVersionId",
    s.name AS "supplierName",v.revision,v.total_paise AS "totalPaise",v.advance_percent AS "advancePercent",
    v.advance_paise AS "advancePaise",a.status,a.requested_at AS "requestedAt",a.note,a.decided_at AS "decidedAt",a.comment,
    jsonb_build_object('userId',p.id,'email',p.email) AS "requestedBy",
    CASE WHEN d.id IS NOT NULL THEN jsonb_build_object('userId',d.id,'email',d.email) END AS "decidedBy",
    o.po_number AS "orderPoNumber"
    FROM approvals a ${joins}
    JOIN profiles p ON p.id=a.requested_by LEFT JOIN profiles d ON d.id=a.decided_by
    LEFT JOIN purchase_orders o ON o.approval_id=a.id`;

export async function orders(orgId: string, requestId?: string, supplierId?: string, sql: Sql = db()): Promise<PurchaseOrderV2[]> {
  const rows = await sql.query<PurchaseOrderV2>(`${orderSelect}
    WHERE r.org_id=$1 AND ($2::uuid IS NULL OR r.id=$2) AND ($3::uuid IS NULL OR s.id=$3)
    ORDER BY a.decided_at DESC`, [orgId,requestId ?? null,supplierId ?? null]);
  return rows.map(orderFromJson);
}

export async function approvals(orgId: string, filter: { requestId?: string; id?:string; status?: ApprovalStatus } = {}, sql: Sql = db()): Promise<Approval[]> {
  const rows = await sql.query<Approval>(`${approvalSelect}
    WHERE r.org_id=$1 AND ($2::uuid IS NULL OR r.id=$2) AND ($3::text IS NULL OR a.id::text=$3)
    AND ($4::text IS NULL OR a.status=$4) ORDER BY a.requested_at DESC`,
    [orgId,filter.requestId ?? null,filter.id ?? null,filter.status ?? null]);
  return rows.map(approvalFromJson);
}

// Direct pg queries yield Date objects, while nested JSON uses offset strings.
// Both fresh decisions and retries must return the same ISO timestamps.
export function orderFromJson(row: PurchaseOrderV2): PurchaseOrderV2 {
  return { ...row, totalPaise:money(row.totalPaise), advancePaise:money(row.advancePaise),
    approvedAt:new Date(row.approvedAt).toISOString(),
    acknowledgedAt:row.acknowledgedAt && new Date(row.acknowledgedAt).toISOString() };
}

export function approvalFromJson(row: Approval): Approval {
  return { ...row, totalPaise:money(row.totalPaise), advancePaise:money(row.advancePaise),
    requestedAt:new Date(row.requestedAt).toISOString(),
    decidedAt:row.decidedAt && new Date(row.decidedAt).toISOString() };
}

// Both routes use the approved revision and frozen policy. Each supplies its own scope predicate.
export const documentSelect = `SELECT row_to_json(po) AS "order",r.policy_snapshot AS policy,
    json_build_object('orgName',org.name) AS buyer,
    json_build_object('name',s.name,'domain',s.domain) AS supplier,
    json_build_object('description',item.description,'quantity',item.quantity,'unitPricePaise',v.unit_price_paise) AS item,
    json_build_object('requestedBy',requester.email,'requestedAt',a.requested_at,
      'decidedBy',decider.email,'decidedAt',a.decided_at,'comment',a.comment) AS approval
  ${orderFrom}
  JOIN organizations org ON org.id=r.org_id
  JOIN procurement_items item ON item.request_id=r.id
  JOIN profiles requester ON requester.id=a.requested_by
  JOIN profiles decider ON decider.id=a.decided_by
  CROSS JOIN LATERAL (SELECT ${orderColumns}) po
  WHERE a.status='APPROVED' AND r.state='ORDERED'`;

export function orderDocument(row: PurchaseOrderDocument | null): PurchaseOrderDocument {
  if (!row) fail("NOT_FOUND","Purchase order not found.");
  const { approval,item } = row;
  return {
    ...row,order:orderFromJson(row.order),item:{ ...item,unitPricePaise:money(item.unitPricePaise) },
    approval:{ ...approval,requestedAt:new Date(approval.requestedAt).toISOString(),
      decidedAt:approval.decidedAt && new Date(approval.decidedAt).toISOString() },
  };
}

export async function buyerOrderDocument(request: NextRequest, poNumber: string) {
  const {value} = await buyerRead<PurchaseOrderDocument>(request,"rfq.read",
    `${documentSelect} AND r.org_id=m."orgId" AND o.po_number=$4 AND r.closes_at <= $5`,[poNumber,new Date()]);
  return orderDocument(value);
}
