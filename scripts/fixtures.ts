import { randomBytes } from "node:crypto";
import type { BidFields, Policy } from "@/lib/contract";
import { digest, token, type Sql } from "@/server/db";
import { audit, notify, rfqLink } from "@/server/events";
import { evaluateBid } from "@/server/evaluator";

export const accounts = [
  { key:"admin", name:"Asha Mehta", role:"ORGANIZATION_ADMIN", email:"admin.acme@thirdbid.example" },
  { key:"manager", name:"Ravi Rao", role:"PROCUREMENT_MANAGER", email:"manager.acme@thirdbid.example" },
  { key:"finance", name:"Leela Shah", role:"FINANCE_APPROVER", email:"finance.acme@thirdbid.example" },
  { key:"orbit", name:"Nikhil Sen", role:"PROCUREMENT_MANAGER", email:"manager.orbit@thirdbid.example" },
] as const;
type Ids = Record<typeof accounts[number]["key"],string>;

const acme = "6174aa52-5256-4192-9244-45d8bea67330";
const orbit = "6174aa52-5256-4192-9244-45d8bea67331";
const policy: Policy = {
  itemDescription:"15-inch MacBook Air M5, 24 GB RAM, 512 GB SSD",
  quantity:50, deliveryCity:"Bengaluru",deliverByDate:"2026-12-29",
  maxTotalPaise:600000000,maxAdvancePercent:30,requireWarranty:true,requireGstInvoice:true,minEligibleSuppliers:3,
};
const rounds = [
  ["acknowledged","Engineering laptop refresh",20],
  ["issued","Design team laptops",8],
  ["pending","New Bengaluru hires",3],
  ["hold","Training lab — insufficient eligible bids",2],
  ["open","Bengaluru office expansion",0],
] as const;
const suppliers = ["Aster Demo Systems","Birch Demo Hardware","Cobalt Demo Supply"];
const day = 86400000;

/** The CLI and direct fixture path must both opt in, before any write. */
export function checkSeedTargets(env: Record<string,string | undefined>) {
  const denied = new Error("Demo seed requires ALLOW_DEV_SEED=1 outside production and loopback targets or matching explicit demo project.");
  if (env.ALLOW_DEV_SEED !== "1" || env.NODE_ENV === "production" || env.VERCEL_ENV === "production") throw denied;
  let database: URL, auth: URL;
  try {
    database = new URL(env.DATABASE_URL ?? "");
    auth = new URL(env.NEXT_PUBLIC_SUPABASE_URL ?? "");
  } catch { throw denied; }
  if (!["postgres:", "postgresql:"].includes(database.protocol) || database.search || database.hash ||
      !["http:", "https:"].includes(auth.protocol) || auth.username || auth.password) throw denied;
  const local = ["localhost","127.0.0.1","[::1]"];
  if (local.includes(database.hostname) && local.includes(auth.hostname)) return;
  const ref = env.ALLOW_REMOTE_DEMO_SEED;
  if (!ref || !/^[a-z0-9]+$/.test(ref) || auth.protocol !== "https:" ||
      auth.hostname !== ref + ".supabase.co" || database.hostname !== "db." + ref + ".supabase.co") throw denied;
}

export async function seedFixtures(sql: Sql, ids: Ids, origin: string) {
  checkSeedTargets(process.env);
  await sql.query("SELECT pg_advisory_xact_lock(39832022)");
  for (const [id,name,slug] of [[acme,"Acme Technologies","acme-demo"],[orbit,"Orbit Technologies","orbit-demo"]]) {
    await sql.query("INSERT INTO organizations(id,name,slug) VALUES ($1,$2,$3) ON CONFLICT(id) DO NOTHING",[id,name,slug]);
    await sql.query("INSERT INTO procurement_policies(org_id,defaults) VALUES ($1,$2) ON CONFLICT DO NOTHING",[id,policy]);
  }
  for (const user of accounts) {
    const id = ids[user.key];
    await sql.query("INSERT INTO profiles(id,email,full_name) VALUES ($1,$2,$3) ON CONFLICT(id) DO NOTHING",[id,user.email,user.name]);
    await sql.query(`INSERT INTO organization_members(org_id,user_id,role) VALUES ($1,$2,$3)
      ON CONFLICT(org_id,user_id) DO UPDATE SET role=excluded.role`,[user.key==="orbit"?orbit:acme,id,user.role]);
  }
  const links: {name:string;url:string}[] = [];
  for (const [index,[stage,title,days]] of rounds.entries()) {
    const id = "6174aa52-5256-4192-9244-45d8bea6734"+index;
    const live = stage==="open";
    const completed = stage==="issued" || stage==="acknowledged";
    const opens = new Date(Date.now()-days*day);
    const closes = new Date(+opens+(live?day:3600000));
    const inserted = await sql.query(`INSERT INTO procurement_requests
      (id,org_id,created_by,title,policy_snapshot,state,opens_at,closes_at,created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$7) ON CONFLICT(id) DO NOTHING RETURNING id`,
      [id,acme,ids.manager,title,policy,"DRAFT",opens,closes]);
    if (!inserted.length && !live) continue;
    if (!inserted.length) {
      const refreshed = await sql.query(`UPDATE procurement_requests SET opens_at=$1,closes_at=$2
        WHERE id=$3 AND org_id=$4 AND state='OPEN' AND NOT EXISTS (SELECT FROM approvals WHERE request_id=$3)
        RETURNING id`,[opens,closes,id,acme]);
      if (!refreshed.length) throw new Error("The seeded open round has already been awarded.");
    }
    if (inserted.length) {
      await sql.query("INSERT INTO procurement_items(request_id,description,quantity) VALUES ($1,$2,$3)",
        [id,policy.itemDescription,policy.quantity]);
      await sql.query("UPDATE procurement_requests SET state=$1 WHERE id=$2",
        [live ? "OPEN" : completed ? "ORDERED" : "CLOSED", id]);
    }
    let winner = "";
    for (const [i,name] of suppliers.entries()) {
      const domain = "supplier-"+i+".example";
      const [supplier] = await sql.query<{id:string}>(`INSERT INTO suppliers(org_id,name,domain,norm_key,source)
        VALUES ($1,$2,$3,$4,'fictional') ON CONFLICT(org_id,norm_key) DO UPDATE SET name=excluded.name RETURNING id`,
        [acme,name,domain,"domain:"+domain]);
      const secret = token();
      const [invite] = await sql.query<{id:string}>(`INSERT INTO supplier_invitations
        (org_id,request_id,supplier_id,token_digest,expires_at,redeemed_at) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT(request_id,supplier_id) DO UPDATE SET token_digest=excluded.token_digest,
        expires_at=excluded.expires_at,redeemed_at=NULL,session_digest=NULL,session_expires_at=NULL RETURNING id`,
        [acme,id,supplier!.id,digest(secret),closes,live?null:opens]);
      if (live) {
        links.push({name,url:new URL("/invite#token="+secret,origin).href});
        continue;
      }
      const advances = i===0 ? (stage==="hold"?[100]:[100,30]) : [i===1?20:0];
      const [q] = await sql.query<{id:string}>(`INSERT INTO quotations(request_id,invitation_id,latest_revision)
        VALUES ($1,$2,$3) RETURNING id`,[id,invite!.id,advances.length]);
      for (const [n,advancePercent] of advances.entries()) {
        const fields: BidFields = { unitPricePaise:10400000+i*400000,arrivalDate:"2026-12-"+(26+i),
          advancePercent,matchesSpecAndQuantity:true,manufacturerWarranty:true,gstInvoice:true };
        const result = evaluateBid(policy,fields);
        const [version] = await sql.query<{id:string}>(`INSERT INTO quotation_revisions
          (request_id,quotation_id,revision,fields,unit_price_paise,total_paise,advance_percent,advance_paise,eligibility,findings,submitted_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [id,q!.id,n+1,fields,fields.unitPricePaise,result.totalPaise,advancePercent,result.advancePaise,
            result.eligibility,JSON.stringify(result.findings),new Date(+opens+600000*(n+1))]);
        if (i===0) winner = version!.id;
      }
    }
    if (!inserted.length) continue;
    await audit(sql,acme,ids.manager,"RFQ_OPENED",id);
    if (live || stage==="hold") {
      await notify(sql,acme,ids.manager,live?"RFQ_OPENED":"RFQ_CLOSED",live?"Bidding opened":"Review policy findings",title,rfqLink(id));
      continue;
    }
    const [approval] = await sql.query<{id:string}>(`INSERT INTO approvals
      (request_id,revision_id,requested_by,requested_at,note,status,decided_by,decided_at)
      VALUES ($1,$2,$3,$4,'Lowest eligible delivered total',$5,$6,$7) RETURNING id`,
      [id,winner,ids.manager,new Date(+closes+300000),completed?"APPROVED":"PENDING",
        completed?ids.finance:null,completed?new Date(+closes+600000):null]);
    if (!completed) {
      await notify(sql,acme,["FINANCE_APPROVER","ORGANIZATION_ADMIN"],"APPROVAL_REQUESTED","Review recommendation",title,"/app/approvals");
      continue;
    }
    const acknowledged = stage==="acknowledged";
    await sql.query(`INSERT INTO purchase_orders(po_number,request_id,approval_id,revision_id,total_paise,advance_paise,status,acknowledged_at)
      SELECT $1,$2,$3,id,total_paise,advance_paise,$4,$5 FROM quotation_revisions WHERE id=$6`,
      ["SANDBOX-PO-"+randomBytes(4).toString("hex").toUpperCase(),id,approval!.id,
        acknowledged?"ACKNOWLEDGED":"ISSUED",acknowledged?new Date(+closes+3600000):null,winner]);
    await audit(sql,acme,ids.finance,"PO_ISSUED",id);
    await notify(sql,acme,ids.manager,"PO_ISSUED","Purchase order issued",title,"/app/orders");
  }
  return links;
}
