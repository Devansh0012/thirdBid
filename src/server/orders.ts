import type { Approval, ApprovalStatus, PurchaseOrderV2 } from "@/lib/contract";
import { db, money, type Sql } from "./db";

const joins = `
 JOIN procurement_requests r ON r.id=a.request_id
 JOIN quotation_revisions v ON v.id=a.revision_id
 JOIN quotations q ON q.id=v.quotation_id
 JOIN supplier_invitations winner ON winner.id=q.invitation_id
 JOIN suppliers s ON s.id=winner.supplier_id`;

export const orderSelect = `SELECT o.po_number AS "poNumber",o.request_id AS "rfqId",
    o.revision_id AS "bidVersionId", s.id AS "supplierId",s.name AS "supplierName",v.revision,
    o.total_paise AS "totalPaise",v.advance_percent AS "advancePercent",o.advance_paise AS "advancePaise",
    a.decided_at AS "approvedAt",true AS sandbox,o.status,o.acknowledged_at AS "acknowledgedAt",a.id AS "approvalId"
    FROM purchase_orders o JOIN approvals a ON a.id=o.approval_id ${joins}`;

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
  return rows.map(row => ({ ...row, totalPaise: money(row.totalPaise), advancePaise: money(row.advancePaise) }));
}

export async function approvals(orgId: string, filter: { requestId?: string; id?:string; status?: ApprovalStatus } = {}, sql: Sql = db()): Promise<Approval[]> {
  const rows = await sql.query<Approval>(`${approvalSelect}
    WHERE r.org_id=$1 AND ($2::uuid IS NULL OR r.id=$2) AND ($3::text IS NULL OR a.id::text=$3)
    AND ($4::text IS NULL OR a.status=$4) ORDER BY a.requested_at DESC`,
    [orgId,filter.requestId ?? null,filter.id ?? null,filter.status ?? null]);
  return rows.map(row => ({ ...row, totalPaise:money(row.totalPaise), advancePaise:money(row.advancePaise) }));
}

// PostgreSQL JSON embeds timestamps with offsets. Keep the same ISO format as pg Date serialization.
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
