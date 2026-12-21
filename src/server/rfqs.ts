import { demoMode } from "./crustdata";
import type { CreateRfqInput, Invitation, OpenRfqInput, Policy, RfqSummary } from "@/lib/contract";
import { db, digest, token, type Sql } from "./db";
import type { Buyer } from "./buyer";
import { audit, notify, rfqLink } from "./events";
import { fail, validate } from "./http";
import { PolicySchema } from "@/lib/contract";
import { todayIST } from "./india-date";

export type Round = RfqSummary & { policy: Policy; createdBy: {userId:string; email:string}; orgName:string };
export const roundColumns = (now: "$2" | "$4") => `r.id,r.title,r.created_at AS "createdAt",r.opens_at AS "opensAt",r.closes_at AS "closesAt",
  CASE WHEN r.state='OPEN' AND r.closes_at <= ${now} THEN 'CLOSED' ELSE r.state END AS state`;

export async function round(sql: Sql, id: string, orgId: string, now: Date): Promise<Round> {
  const [row] = await sql.query<Round>(`SELECT ${roundColumns("$2")}, r.policy_snapshot AS policy, o.name AS "orgName",
    jsonb_build_object('userId',p.id,'email',p.email) AS "createdBy"
    FROM procurement_requests r JOIN profiles p ON p.id=r.created_by JOIN organizations o ON o.id=r.org_id
    WHERE r.org_id=$1 AND r.id::text=$3`, [orgId,now,id]);
  if (!row) fail("NOT_FOUND","Request not found.");
  return row;
}

export async function lockRound(sql: Sql, id: string, orgId: string) {
  const [row] = await sql.query("SELECT id FROM procurement_requests WHERE org_id=$1 AND id::text=$2 FOR UPDATE", [orgId,id]);
  if (!row) fail("NOT_FOUND","Request not found.");
}

export function listRfqs(buyer: Buyer, sql: Sql = db(), now = new Date()) {
  return sql.query<RfqSummary>(`SELECT ${roundColumns("$2")} FROM procurement_requests r WHERE r.org_id=$1 ORDER BY r.created_at DESC,r.id`,
    [buyer.orgId,now]);
}

function checkPolicy(policy: Policy, now: Date) {
  validate(PolicySchema, policy);
  if (policy.itemDescription.trim().length < 3 || policy.deliveryCity.trim().length < 2)
    fail("VALIDATION_FAILED", "Enter the item description and delivery city.");
  if (policy.deliverByDate < todayIST(now))
    fail("VALIDATION_FAILED", "Delivery cannot be in the past (India time).");
}

export async function createRfq(buyer: Buyer, input: CreateRfqInput) {
  checkPolicy(input.policy, new Date());
  return db().tx(async sql => {
    const [row] = await sql.query<{ id:string }>(`INSERT INTO procurement_requests(org_id,created_by,title,policy_snapshot)
      VALUES ($1,$2,$3,$4) RETURNING id`, [buyer.orgId,buyer.userId,input.title,input.policy]);
    const id = row!.id;
    await sql.query("INSERT INTO procurement_items(request_id,description,quantity) VALUES ($1,$2,$3)",
      [id,input.policy.itemDescription,input.policy.quantity]);
    await audit(sql,buyer.orgId,buyer.userId,"RFQ_CREATED",id);
    return { id };
  });
}

function normalizeDomain(raw?: string) {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : "https://" + raw.trim());
    const host = url.hostname.replace(/^www\./, "").replace(/\.+$/, "");
    if (host && !url.username && !url.password) return host;
  } catch { /* Invalid domain, handled below. */ }
  fail("VALIDATION_FAILED", "Check the supplier domain.");
}

export function openRfq(id: string, buyer: Buyer, input: OpenRfqInput) {
  return db().tx(async sql => {
    const { orgId,userId } = buyer;
    await lockRound(sql,id,orgId);
    const now = new Date();
    const rfq = await round(sql,id,orgId,now);
    if (rfq.state !== "DRAFT") fail("RFQ_NOT_DRAFT","This RFQ has already opened.");
    checkPolicy(rfq.policy, now);
    const fictional = input.suppliers.every(s => s.source === "fictional");
    let deadline: Date;
    if (input.closesAt !== undefined) {
      deadline = new Date(input.closesAt);
      const remaining = deadline.getTime() - now.getTime();
      if (!Number.isFinite(remaining) || remaining < 60_000 || remaining > 7 * 86_400_000)
        fail("VALIDATION_FAILED", "Choose a bidding deadline between one minute and seven days from now.");
    } else {
      if (!fictional || !demoMode())
        fail("VALIDATION_FAILED", "Choose a closing date and time. Relative deadlines are for fictional rehearsals only.");
      deadline = new Date(now.getTime() + input.durationSeconds * 1000);
    }
    if (rfq.policy.deliverByDate < todayIST(deadline))
      fail("VALIDATION_FAILED", "Bidding would close after the delivery date. Shorten the bidding window or move the delivery date.");
    const closesAt = deadline.toISOString();
    const seen = new Set<string>();
    const invitations: Invitation[] = [];
    for (const supplier of input.suppliers) {
      const name = supplier.name.trim().replace(/\s+/g, " ");
      if (name.length < 2) fail("VALIDATION_FAILED", "Enter a supplier name.");
      const domain = normalizeDomain(supplier.domain);
      const companyId = supplier.crustdataId?.trim() || null;
      const key = "name:" + name.normalize("NFKC").toLowerCase();
      for (const identity of [key, domain && "domain:" + domain, companyId && "id:" + companyId]) {
        if (!identity) continue;
        if (seen.has(identity)) fail("DUPLICATE_SUPPLIER", "Resolve duplicate supplier identities before opening.");
        seen.add(identity);
      }
      const [row] = await sql.query<{id:string;source:string}>(`INSERT INTO suppliers(org_id,name,domain,norm_key,crustdata_id,source)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(org_id,norm_key) DO UPDATE SET norm_key=excluded.norm_key
        RETURNING id,source`, [orgId,name,domain,domain ? "domain:" + domain : key,companyId,supplier.source]);
      if (row!.source === "recorded" || (row!.source === "fictional") !== (supplier.source === "fictional"))
        fail("VALIDATION_FAILED", "Select suppliers from the current mode.");
      const supplierId = row!.id;
      const value = token();
      await sql.query(`INSERT INTO supplier_invitations(org_id,request_id,supplier_id,token_digest,expires_at)
        VALUES ($1,$2,$3,$4,$5)`,[orgId,id,supplierId,digest(value),closesAt]);
      invitations.push({ supplierId, name, token:value, url:"/invite#token=" + value });
    }
    // Reject duplicates first. A short list rolls back the entire transaction.
    if (input.suppliers.some(s => s.source === "recorded" || (s.source === "fictional" && (!fictional || !demoMode()))))
      fail("VALIDATION_FAILED", "Fictional suppliers require a separate demo round.");
    if (invitations.length < rfq.policy.minEligibleSuppliers)
      fail("VALIDATION_FAILED", "Invite at least as many suppliers as the required eligible count.");
    await sql.query("UPDATE procurement_requests SET opens_at=$1,closes_at=$2,state='OPEN' WHERE id=$3 AND org_id=$4",
      [now,closesAt,id,orgId]);
    await audit(sql,orgId,userId,"RFQ_OPENED",id);
    await notify(sql,orgId,rfq.createdBy.userId,"RFQ_OPENED","Bidding opened",rfq.title,rfqLink(id));
    return { closesAt,invitations };
  });
}
