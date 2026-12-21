/// <reference types="vite/client" />
import { GET as buyerDocument } from "@/app/api/orders/[poNumber]/route";
import { GET as supplierDocument } from "@/app/api/supplier/order/route";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as me } from "@/app/api/me/route";
import { randomUUID } from "node:crypto";
import { database } from "./pglite";
import { setTestAuth } from "@/server/buyer";
import { GET as list, POST as create } from "@/app/api/rfqs/route";
import { GET as view } from "@/app/api/rfqs/[id]/route";
import { POST as open } from "@/app/api/rfqs/[id]/open/route";
import { POST as recommend } from "@/app/api/rfqs/[id]/recommend/route";
import { POST as decide } from "@/app/api/approvals/[id]/decision/route";
import { POST as redeem } from "@/app/api/invites/redeem/route";
import { GET as own } from "@/app/api/supplier/rfq/route";
import { POST as submit } from "@/app/api/supplier/bids/route";
import type { BidReceipt, Invitation } from "@/lib/contract";
import { db, setTestDb } from "@/server/db";
import { bid, policy } from "./fixture";

const directory = mkdtempSync(join(tmpdir(),"thirdbid-test-"));
let store: Awaited<ReturnType<typeof database>>;
const org = randomUUID(), orbit = randomUUID();
const users = {manager:randomUUID(),admin:randomUUID(),finance:randomUUID(),other:randomUUID()};
const manager = "test=manager";
const finance = "test=finance";
const admin = "test=admin";
const other = "test=other";
beforeAll(async () => {
  store = await database(directory);
  setTestDb(store.db);
  setTestAuth(async request => {
    const name = request.cookies.get("test")?.value as keyof typeof users;
    return users[name] ? {id:users[name],email:name+"@example.org",fullName:null} : null;
  });
  await db().query("INSERT INTO organizations VALUES ($1,'Acme','acme'),($2,'Orbit','orbit')",[org,orbit]);
  for (const [name,id] of Object.entries(users)) {
    await db().query("INSERT INTO auth.users VALUES ($1)",[id]);
    await db().query("INSERT INTO profiles(id,email) VALUES ($1,$2)",[id,name+"@example.org"]);
    const role = name==="admin" ? "ORGANIZATION_ADMIN" : name==="finance" ? "FINANCE_APPROVER" : "PROCUREMENT_MANAGER";
    await db().query("INSERT INTO organization_members(org_id,user_id,role) VALUES ($1,$2,$3)",[name==="other" ? orbit : org,id,role]);
  }
},120000);
afterAll(async () => {
  await store?.pg.close();
  rmSync(directory,{recursive:true,force:true});
},30000);
beforeEach(async () => {
  vi.stubEnv("QUOTIENT_DEMO_MODE", "1");
  await db().query("TRUNCATE procurement_requests,suppliers,notifications,audit_logs CASCADE");
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-12-19T08:00:00Z"));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

function decision(id:string, who=finance, choice="APPROVE") {
  return decide(request(who,{decision:choice}),{params:Promise.resolve({id})});
}

function buyerHeaders(cookie: string): Record<string,string> {
  const actor = cookie.match(/^test=([^;]+)/)?.[1] as keyof typeof users;
  if (!users[actor]) return { cookie };
  const displayedOrg = cookie.match(/tb_org=([^;]+)/)?.[1] ?? (actor === "other" ? orbit : org);
  return {cookie, "x-quotient-org":displayedOrg, "x-quotient-user":users[actor]};
}

function request(cookie = "", data?: unknown, query = "") {
  return new NextRequest("http://localhost/api/test" + query, {
    method: data === undefined ? "GET" : "POST",
    headers: { ...buyerHeaders(cookie), "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

function cookie(response: Response) {
  expect(response.status).toBe(200);
  const header = response.headers.get("set-cookie");
  expect(header).toContain("HttpOnly");
  return header!.split(";")[0]!;
}

async function error(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}

const suppliers = ["Alpha", "Beta", "Gamma"].map(name => ({ name, source: "fictional", domain: name + ".example" }));
async function draft() {
  const buyer = manager;
  const created = await create(request(buyer, { title: "Laptops", policy }));
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const context = { params: Promise.resolve({ id }) };
  return { buyer, context, id, read: () => view(request(buyer), context),
    start: (entries = suppliers) => {
      const deadline = entries.every(s => s.source === "fictional")
        ? { durationSeconds: 45 } : { closesAt: new Date(Date.now()+120_000).toISOString() };
      return open(request(buyer, { ...deadline, suppliers: entries }), context);
    },
    order: (bidVersionId: string) => recommend(request(buyer, { bidVersionId }), context) };
}

async function setup() {
  const round = await draft();
  const opened = await round.start();
  expect(opened.status).toBe(200);
  const { invitations, closesAt }: { invitations: Invitation[]; closesAt: string } = await opened.json();
  const login = async (index: number) => cookie(await redeem(request("", { token: invitations[index]!.token })));
  return { ...round, invitations, closesAt, login, close: () => vi.setSystemTime(new Date(closesAt)) };
}

async function offer(session: string, advancePercent: number, unitPricePaise = bid.unitPricePaise, expectedRevision = 0): Promise<BidReceipt> {
  const result = await submit(request(session, { ...bid, advancePercent, unitPricePaise, expectedRevision }));
  expect(result.status).toBe(201);
  return result.json();
}

async function three(tie = false) {
  const round = await setup();
  const a = await round.login(0);
  const b = await round.login(1);
  const c = await round.login(2);
  const first = await offer(a, 100);
  await offer(b, 20, tie ? bid.unitPricePaise : 10_800_000);
  await offer(c, 0, 11_200_000);
  return { ...round, a, b, first };
}

it("reuses the verified profile across calls", async () => {
  const response = await me(request(manager));
  expect(await response.json()).toMatchObject({user:{id:users.manager},activeOrgId:org});
  expect(await (await me(request(manager))).json()).toMatchObject({user:{id:users.manager},activeOrgId:org});
  expect(await db().query("SELECT count(*)::int AS n FROM profiles WHERE id=$1",[users.manager])).toEqual([{n:1}]);
});

it("02 rolls back duplicate identities and allows corrected opening only once", async () => {
  const round = await draft();
  await error(await round.start([...suppliers, { name: "Other", source: "manual", domain: "https://www.alpha.example/" }]), 409, "DUPLICATE_SUPPLIER");
  await error(await round.start([...suppliers, { name: " BETA ", source: "manual", domain: "" }]), 409, "DUPLICATE_SUPPLIER");
  expect((await db().query("SELECT count(*)::int AS n FROM supplier_invitations"))[0]).toEqual({ n: 0 });
  expect((await round.start()).status).toBe(200);
  await error(await round.start(), 409, "RFQ_NOT_DRAFT");
});

it("03 exposes only aggregate activity to the owner before close", async () => {
  const round = await setup();
  const a = await round.login(0);
  await round.login(1); // Beta opens the link without bidding.
  await offer(a, 100);
  await offer(a, 30, bid.unitPricePaise, 1);
  const response = await round.read();
  expect(response.headers.get("cache-control")).toContain("no-store");
  const data = await response.json();
  expect(data).toEqual({
    id: round.id, title: "Laptops", state: "OPEN", policy, serverNow: expect.any(String),
    opensAt: expect.any(String), closesAt: round.closesAt, invitedCount: 3, respondedCount: 1,
    approval:null,order:null,createdBy:{userId:users.manager,email:"manager@example.org"},
    suppliers: suppliers.map(s => ({ ...s, domain: s.domain.toLowerCase(), supplierId: expect.any(String), linkOpened:s.name!=="Gamma", responded: null })),
  });
  const stranger = other;
  await error(await view(request(stranger), round.context), 404, "NOT_FOUND");
  expect(await (await list(request(stranger))).json()).toEqual([]);
  expect(await (await list(request(round.buyer))).json()).toEqual([{
    id: round.id, title: "Laptops", state: "OPEN", opensAt: data.opensAt, closesAt: data.closesAt, createdAt: expect.any(String),
  }]);
  round.close();
  expect((await (await round.read()).json()).suppliers).toEqual(data.suppliers.map(
    (s:{name:string}) => ({...s,responded:s.name==="Alpha"})));
});

it("04 prevents cross-supplier reads and writes and separates buyer access", async () => {
  const round = await setup();
  const a = await round.login(0);
  const b = await round.login(1);
  await offer(b, 20);
  const supplierId = round.invitations[1]!.supplierId;
  await error(await own(request(a, undefined, "?supplierId=" + supplierId)), 403, "FORBIDDEN");
  await error(await submit(request(a, { ...bid, expectedRevision: 0, supplierId })), 403, "FORBIDDEN");
  expect((await (await own(request(a))).json()).versions).toEqual([]);
  await error(await own(request(round.buyer)), 401, "UNAUTHENTICATED");
  await error(await view(request(a), round.context), 401, "UNAUTHENTICATED");
});

it("invitation is redeemed once, stored as a digest, and expires at close", async () => {
  const round = await setup();
  const invitation = round.invitations[0]!;
  expect(invitation.url === "/invite#token=" + invitation.token).toBe(true);
  const a = await round.login(0);
  const stored = JSON.stringify(await db().query("SELECT * FROM supplier_invitations"));
  expect(stored.includes(invitation.token) || stored.includes(a.split("=")[1]!)).toBe(false);
  await error(await redeem(request("", { token: invitation.token })), 409, "INVITE_USED");
  round.close();
  await error(await redeem(request("", { token: round.invitations[1]!.token })), 409, "INVITE_EXPIRED");
});

it("07 holds when only two suppliers qualify", async () => {
  const round = await three();
  round.close();
  const data = await (await round.read()).json();
  expect(data.decision).toMatchObject({ status: "HOLD", eligibleCount: 2, reasons: ["INSUFFICIENT_ELIGIBLE"] });
  await error(await round.order(data.results[1].latest.id), 409, "APPROVAL_BLOCKED");
  expect((await db().query("SELECT count(*)::int AS n FROM purchase_orders"))[0]).toEqual({ n: 0 });
});

it("11 rejects stale revisions and writes exactly at close without changing receipts", async () => {
  const round = await setup();
  const a = await round.login(0);
  const first = await offer(a, 100);
  await error(await submit(request(a, { ...bid, expectedRevision: 0 })), 409, "STALE_REVISION");
  round.close();
  await error(await submit(request(a, { ...bid, expectedRevision: 1 })), 409, "BIDDING_CLOSED");
  expect((await (await own(request(a))).json()).versions).toEqual([first]);
});

it("12 holds on equal lowest eligible totals", async () => {
  const round = await three(true);
  const revised = await offer(round.a, 30, bid.unitPricePaise, 1);
  round.close();
  expect((await (await round.read()).json()).decision).toMatchObject({ status: "HOLD", reasons: ["TIE_FOR_LOWEST"], eligibleCount: 3 });
  await error(await round.order(revised.id), 409, "APPROVAL_BLOCKED");
});

it("05–06,13 keeps both versions, recommends only the latest and persists one PO across retries", async () => {
  const round = await three();
  const revised = await offer(round.a, 30, bid.unitPricePaise, 1);
  await error(await round.order(revised.id), 409, "RFQ_NOT_CLOSED");
  round.close();
  const closed = await (await round.read()).json();
  expect(closed.results[0].versions).toEqual([round.first, revised]);
  expect(closed.decision).toMatchObject({ status: "RECOMMENDED", eligibleCount: 3, bidVersionId: revised.id });
  await error(await round.order(round.first.id), 409, "APPROVAL_BLOCKED");
  const pending = await (await round.order(revised.id)).json();
  expect(pending.status).toBe("PENDING");
  expect((await (await dashboard(request(manager))).json()).pendingApprovals).toEqual([pending]);
  expect(await (await round.order(revised.id)).json()).toEqual(pending);
  const responses = await Promise.all([decision(pending.id), decision(pending.id)]);
  const [one, two] = await Promise.all(responses.map(async r => (await r.json()).order));
  expect(one).toMatchObject({ sandbox: true, revision: 2, bidVersionId: revised.id, totalPaise: 520_000_000, advancePaise: 156_000_000 });
  expect(two).toEqual(one);
  const summary = await (await dashboard(request(manager))).json();
  expect(summary.recentOrders).toEqual([one]);
  expect(summary).toMatchObject({approvedValuePaise:520_000_000,statusBreakdown:{ORDERED:1},
    responseRate:{invited:3,responded:3},policyViolations:0});
  expect(one.poNumber).toMatch(/^SANDBOX-PO-[A-F0-9]{8}$/);
  expect((await db().query("SELECT count(*)::int AS n FROM purchase_orders"))[0]).toEqual({ n: 1 });
  expect(await (await round.read()).json()).toMatchObject({ state: "ORDERED", order: one });
  expect((await (await own(request(round.a))).json()).order).toEqual(one);
  expect((await (await own(request(round.b))).json()).order).toBeNull();
});

it("rejects malformed or client-computed values before storing anything", async () => {
  const round = await setup();
  const a = await round.login(0);
  for (const invalid of [{ arrivalDate: "2026-02-30" }, { advancePercent: -1 }, { totalPaise: 42 }, { unitPricePaise: Number.MAX_SAFE_INTEGER }]) {
    await error(await submit(request(a, { ...bid, expectedRevision: 0, ...invalid })), 422, "VALIDATION_FAILED");
  }
  round.close();
  expect((await (await round.read()).json()).decision.reasons).toEqual(["NO_BIDS"]);
});

it("reopens a file-backed database with sessions, revisions and the same approved PO", async () => {

    const round = await three();
    const revised = await offer(round.a, 30, bid.unitPricePaise, 1);
    round.close();
    const pending = await (await round.order(revised.id)).json();
    const response = await decision(pending.id);
    expect(response.status).toBe(200);
    const {order} = await response.json();
    await store.pg.close();
    store = await database(directory,true);
    setTestDb(store.db);
    const receipt = await (await own(request(round.a))).json();
    expect(receipt.versions).toEqual([round.first, revised]);
    expect(receipt.order).toEqual(order);
    expect((await (await decision(pending.id)).json()).order).toEqual(order);
    vi.setSystemTime(new Date(Date.parse(round.closesAt) + 8 * 86400000));
    await error(await own(request(round.a)), 403, "FORBIDDEN");
},120000);

it("02 rejects two different names with the exact same domain", async () => {
  const round = await draft();
  const response = await round.start([
    { name: "First", domain: "same.example", source: "manual" },
    { name: "Second", domain: "same.example", source: "recorded" },
  ]);
  await error(response, 409, "DUPLICATE_SUPPLIER");
  expect(await (await round.read()).json()).toMatchObject({ state: "DRAFT", invitedCount: 0 });
});

import { GET as dashboard } from "@/app/api/dashboard/route";
import { GET as audit } from "@/app/api/audit/route";
import { GET as approvals } from "@/app/api/approvals/route";
import { GET as orders } from "@/app/api/orders/route";
import { GET as notices } from "@/app/api/notifications/route";
import { POST as markRead } from "@/app/api/notifications/read/route";
import { POST as acknowledge } from "@/app/api/supplier/orders/acknowledge/route";
import { POST as invite } from "@/app/api/orgs/members/invites/route";
import { POST as accept } from "@/app/api/orgs/members/accept/route";
import { PATCH as role } from "@/app/api/orgs/members/[userId]/route";
import { PUT as policyUpdate } from "@/app/api/orgs/policy/route";

it("isolates sealed activity, recommendations, decisions, orders and notifications by tenant", async () => {
  const round = await three();
  const revised = await offer(round.a,30,bid.unitPricePaise,1);
  expect((await (await dashboard(request(manager))).json()).policy).toEqual({quotesTotal:0,ineligibleQuotes:0,revisionsAfterFinding:0});
  const early = await (await notices(request(manager))).json();
  expect(early.items.filter((n:{kind:string})=>n.kind==="QUOTE_RECEIVED")).toHaveLength(3);
  expect(JSON.stringify(early)).not.toMatch(/Alpha|520000000|INELIGIBLE/);
  expect(JSON.stringify(await (await audit(request(admin))).json())).not.toContain("QUOTE_RECEIVED");
  await error(await create(request(finance,{title:"Blocked",policy})),403,"FORBIDDEN");
  await error(await create(request(round.a,{title:"Blocked",policy})),401,"UNAUTHENTICATED");
  await error(await create(request(manager+"; tb_org="+orbit,{title:"Blocked",policy})),409,"NO_ACTIVE_ORG");
  await error(await audit(request(manager)),403,"FORBIDDEN");
  round.close();
  const pending = await (await round.order(revised.id)).json();
  const notice = await (await notices(request(finance))).json();
  expect(notice).toMatchObject({unreadCount:1,items:[{kind:"APPROVAL_REQUESTED"}]});
  expect(await (await markRead(request(finance,{ids:[notice.items[0].id]}))).json()).toEqual({unreadCount:0});
  expect(await (await approvals(request(other))).json()).toEqual([]);
  await error(await decision(pending.id,manager),403,"FORBIDDEN");
  await db().query("UPDATE organization_members SET role='FINANCE_APPROVER' WHERE user_id=$1",[users.other]);
  try {
    await error(await decision(pending.id,other),404,"NOT_FOUND");
    await error(await decide(request(other,{decision:"CLARIFY",comment:"Check terms"}),
      {params:Promise.resolve({id:pending.id})}),404,"NOT_FOUND");
    expect((await (await decision(pending.id)).json()).order.status).toBe("ISSUED");
    expect(await (await orders(request(other))).json()).toEqual([]);
    expect(await (await audit(request(other))).json()).toEqual([]);
    expect((await (await dashboard(request(other))).json()).spend.orderedTotalPaise).toBe(0);
    expect(await (await dashboard(request(manager))).json()).toMatchObject({
      counts:{ordered:1,pendingApprovals:0,unacknowledgedOrders:1}, spend:{orderedTotalPaise:520000000},
      policy:{quotesTotal:3,revisionsAfterFinding:1,ineligibleQuotes:0},
    });
    await error(await acknowledge(request(round.b,{})),404,"NOT_FOUND");
    const ack = await (await acknowledge(request(round.a,{}))).json();
    expect(ack.status).toBe("ACKNOWLEDGED");
    expect(await (await acknowledge(request(round.a,{}))).json()).toEqual(ack);
    expect((await (await dashboard(request(manager))).json()).counts.unacknowledgedOrders).toBe(0);
  } finally {
    await db().query("UPDATE organization_members SET role='PROCUREMENT_MANAGER' WHERE user_id=$1",[users.other]);
  }
});

it("enforces self-approval in the route and database, permits rejection and fresh recommendation", async () => {
  const round = await three();
  const revised = await offer(round.a,30,bid.unitPricePaise,1);
  round.close();
  const pending = await (await recommend(request(admin,{bidVersionId:revised.id}),round.context)).json();
  await error(await decision(pending.id,admin),403,"SELF_APPROVAL");
  await expect(db().query("UPDATE approvals SET status='APPROVED',decided_at=now(),decided_by=requested_by WHERE id=$1",[pending.id]))
    .rejects.toMatchObject({code:"23514"});
  expect(await (await decision(pending.id,finance,"REJECT")).json()).toMatchObject({approval:{status:"REJECTED"},order:null});
  await error(await decision(pending.id),409,"APPROVAL_NOT_PENDING");
  const next = await (await round.order(revised.id)).json();
  expect(next.id).not.toBe(pending.id);
  expect(next.status).toBe("PENDING");
});

it("blocks anon and authenticated access to sealed tables via grants and RLS", async () => {
  await three();
  for (const principal of ["anon","authenticated"]) {
    for (const table of ["supplier_invitations","quotations","quotation_revisions","approvals","purchase_orders","audit_logs"]) {
      await expect(db().tx(async sql => {
        await sql.query("SET LOCAL ROLE "+principal);
        await sql.query("SELECT * FROM "+table);
      })).rejects.toMatchObject({code:"42501"});
    }
    await db().tx(async sql => {
      await sql.query("GRANT SELECT ON quotation_revisions TO "+principal);
      await sql.query("SET LOCAL ROLE "+principal);
      expect(await sql.query("SELECT * FROM quotation_revisions")).toEqual([]);
      await sql.query("RESET ROLE");
      await sql.query("REVOKE SELECT ON quotation_revisions FROM "+principal);
    });
  }
});

it("restricts membership, policy and invite acceptance, including last-admin removal", async () => {
  const input = {email:"other@example.org",role:"FINANCE_APPROVER"};
  await error(await invite(request(manager,input)),403,"FORBIDDEN");
  await error(await policyUpdate(request(manager,{financeApprovalRequired:true})),403,"FORBIDDEN");
  expect(await (await policyUpdate(request(admin,{financeApprovalRequired:true,maxAdvancePercent:20}))).json())
    .toEqual({financeApprovalRequired:true,maxAdvancePercent:20});
  await error(await role(request(admin,{role:"PROCUREMENT_MANAGER"}),{params:Promise.resolve({userId:users.admin})}),409,"LAST_ADMIN");
  const invitation = await (await invite(request(admin,input))).json();
  const token = invitation.url.split("#token=")[1];
  await error(await accept(request(manager,{token})),403,"INVITE_EMAIL_MISMATCH");
  const accepted = await accept(request(other,{token}));
  expect(await accepted.json()).toMatchObject({orgId:org,role:input.role});
  await error(await accept(request(other,{token})),409,"INVITE_USED");
  await db().query("DELETE FROM organization_members WHERE org_id=$1 AND user_id=$2",[org,users.other]);
});

it("uses one SQL statement per polling read including authorization, independent of supplier count", async () => {
  const round = await three();
  const query = vi.spyOn(store.db, "query");
  const tx = vi.spyOn(store.db, "tx");
  try {
    const read = async (fetch: () => Promise<Response>) => {
      query.mockClear();
      tx.mockClear();
      const response = await fetch();
      expect(response.status).toBe(200);
      expect.soft(tx).not.toHaveBeenCalled();
      expect.soft(query).toHaveBeenCalledTimes(1);
      return response.json();
    };
    await read(() => me(request(manager)));
    await read(() => notices(request(manager)));
    await read(() => own(request(round.a)));
    expect((await read(round.read)).results).toBeUndefined();
    round.close();
    expect((await read(round.read)).results).toHaveLength(3);
    const summary = await read(() => dashboard(request(manager)));
    expect(summary.recentRfqs).toEqual(await (await list(request(manager))).json());
  } finally {
    query.mockRestore();
    tx.mockRestore();
  }
});

it("counts all unread notices beyond the page and denies a stale active organization", async () => {
  await db().query(`INSERT INTO notifications(org_id,user_id,kind,title,body)
    SELECT $1,$2,'RFQ_OPENED','Laptops','Open' FROM generate_series(1,101)`,[org,users.manager]);
  const page = await (await notices(request(manager,undefined,"?unread=1"))).json();
  expect(page.unreadCount).toBe(101);
  expect(page.items).toHaveLength(100);
  await markRead(request(manager,{}));
  expect(await (await notices(request(manager,undefined,"?unread=1"))).json()).toEqual({items:[],unreadCount:0});
  const stale = manager+"; tb_org="+orbit;
  await error(await notices(request(stale)),409,"NO_ACTIVE_ORG");
  await error(await dashboard(request(stale)),409,"NO_ACTIVE_ORG");
  await error(await view(request(stale),(await draft()).context),409,"NO_ACTIVE_ORG");
});

it("syncs changed profile fields on the next identity read", async () => {
  await db().query("UPDATE profiles SET email='old@example.org',full_name='Previous' WHERE id=$1",[users.manager]);
  expect((await me(request(manager))).status).toBe(200);
  expect(await db().query("SELECT email,full_name FROM profiles WHERE id=$1",[users.manager]))
    .toEqual([{email:"manager@example.org",full_name:null}]);
});

it("requires a finance clarification comment, notifies once, and allows a fresh recommendation", async () => {
  const round = await three();
  const revised = await offer(round.a,30,bid.unitPricePaise,1);
  round.close();
  const pending = await (await recommend(request(admin,{bidVersionId:revised.id}),round.context)).json();
  const clarify = (who:string,comment?:string) => decide(request(who,{decision:"CLARIFY",comment}),
    {params:Promise.resolve({id:pending.id})});
  const question = "Confirm the delivery date.";
  await error(await clarify(manager,question),403,"FORBIDDEN");
  await error(await clarify(admin,question),403,"SELF_APPROVAL");
  await error(await clarify(finance),422,"VALIDATION_FAILED");
  await error(await clarify(finance,"   "),422,"VALIDATION_FAILED");
  await expect(db().query(`UPDATE approvals SET status='CLARIFICATION_REQUESTED',comment=$2,
    decided_by=requested_by,decided_at=now() WHERE id=$1`,[pending.id,question])).rejects.toMatchObject({code:"23514"});
  await expect(db().query(`UPDATE approvals SET status='CLARIFICATION_REQUESTED',comment=' ',
    decided_by=$2,decided_at=now() WHERE id=$1`,[pending.id,users.finance])).rejects.toMatchObject({code:"23514"});
  const result = await (await clarify(finance,question)).json();
  expect(result).toMatchObject({approval:{id:pending.id,status:"CLARIFICATION_REQUESTED",comment:question,
    decidedBy:{userId:users.finance}},order:null});
  expect(await (await clarify(finance,question)).json()).toEqual(result);
  expect(await (await approvals(request(admin,undefined,"?status=CLARIFICATION_REQUESTED"))).json()).toEqual([result.approval]);
  const messages = (await (await notices(request(admin))).json()).items;
  expect(messages.filter((n:{kind:string})=>n.kind==="APPROVAL_DECIDED")).toEqual([
    expect.objectContaining({href:"/app/rfqs/"+round.id})]);
  expect(await db().query("SELECT actor_id FROM audit_logs WHERE action='CLARIFICATION_REQUESTED' AND entity_id=$1",
    [round.id])).toEqual([{actor_id:users.finance}]);
  expect(await (await orders(request(manager))).json()).toEqual([]);
  const next = await (await round.order(revised.id)).json();
  expect(next.status).toBe("PENDING");
  expect(next.id).not.toBe(pending.id);
  await error(await decision(pending.id),409,"APPROVAL_NOT_PENDING");
  expect((await (await decision(next.id)).json()).order.approvalId).toBe(next.id);
});

it("limits dashboard activity and counts latest noneligible bids only after close", async () => {
  const round = await setup();
  const a = await round.login(0);
  const b = await round.login(1);
  await offer(a,100);
  await offer(a,80,bid.unitPricePaise,1);
  expect((await submit(request(b,{ ...bid,expectedRevision:0,gstInvoice:null }))).status).toBe(201);
  const read = async (who=manager) => (await dashboard(request(who))).json();
  const early = await read();
  expect(early).toMatchObject({approvedValuePaise:0,responseRate:{invited:0,responded:0},policyViolations:0,
    statusBreakdown:{DRAFT:0,OPEN:1,CLOSED:0,ORDERED:0}});
  expect(JSON.stringify(early)).not.toMatch(/Alpha|Beta|QUOTE_RECEIVED|520000000|INELIGIBLE/);
  expect(early.recentActivity).toContainEqual(expect.objectContaining({
    actor:"manager@example.org",entity:"request",entityId:round.id,action:"RFQ_OPENED",href:"/app/rfqs/"+round.id}));
  round.close();
  const closed = await read();
  expect(closed).toMatchObject({responseRate:{invited:3,responded:2},policyViolations:2,
    policy:{ineligibleQuotes:1,quotesTotal:2},statusBreakdown:{DRAFT:0,OPEN:0,CLOSED:1,ORDERED:0}});
  expect(closed.recentActivity).toContainEqual(expect.objectContaining({actor:"Supplier",action:"QUOTE_RECEIVED"}));
  expect(await read(other)).toMatchObject({responseRate:{invited:0,responded:0},policyViolations:0,recentActivity:[]});
  await db().query(`INSERT INTO audit_logs(org_id,actor_id,action,entity,entity_id,created_at)
    SELECT $1,$2,'TEST_'||n,'organization',$1,now()+n*interval '1 minute' FROM generate_series(1,13) n`,
    [org,users.manager]);
  const latest = (await read()).recentActivity;
  expect(latest).toHaveLength(12);
  expect(latest[0].action).toBe("TEST_13");
  expect(latest[11].action).toBe("TEST_2");
});

it("serves the same PO document only to buyer members and the winning invitation", async () => {
  const round = await three();
  const revised = await offer(round.a,30,bid.unitPricePaise,1);
  await error(await supplierDocument(request(round.a)),404,"NOT_FOUND");
  round.close();
  const pending = await (await round.order(revised.id)).json();
  const comment = "Terms reviewed";
  const {order} = await (await decide(request(finance,{decision:"APPROVE",comment}),
    {params:Promise.resolve({id:pending.id})})).json();
  const read = (who:string,poNumber=order.poNumber) => buyerDocument(request(who),{params:Promise.resolve({poNumber})});
  const expected = {order,buyer:{orgName:"Acme"},supplier:{name:"Alpha",domain:"alpha.example"},
    item:{description:policy.itemDescription,quantity:policy.quantity,unitPricePaise:bid.unitPricePaise},policy,
    approval:{requestedBy:"manager@example.org",requestedAt:pending.requestedAt,decidedBy:"finance@example.org",
      decidedAt:order.approvedAt,comment}};
  expect(await (await read(manager)).json()).toEqual(expected);
  expect(await (await read(finance)).json()).toEqual(expected);
  expect(await (await supplierDocument(request(round.a))).json()).toEqual(expected);
  await error(await read(other),404,"NOT_FOUND");
  await error(await read(manager,"unknown"),404,"NOT_FOUND");
  await error(await read(round.a),401,"UNAUTHENTICATED");
  await error(await supplierDocument(request(manager)),401,"UNAUTHENTICATED");
  await error(await supplierDocument(request(round.b)),404,"NOT_FOUND");
  await error(await supplierDocument(request(round.b,undefined,"?supplierId="+order.supplierId)),403,"FORBIDDEN");
  const second = await setup();
  await error(await supplierDocument(request(await second.login(0))),404,"NOT_FOUND");
  const acknowledged = await (await acknowledge(request(round.a,{}))).json();
  expect((await (await supplierDocument(request(round.a))).json()).order).toEqual(acknowledged);
  vi.setSystemTime(new Date(+new Date(round.closesAt)+7*86400000));
  await error(await supplierDocument(request(round.a)),403,"FORBIDDEN");
});

it("Q2 rejects expired delivery dates at India midnight and blank policy text", async () => {
  vi.setSystemTime(new Date("2026-12-29T18:29:59Z"));
  const round = await draft();
  for (const patch of [{ itemDescription: "   " }, { deliveryCity: "  " }]) {
    await error(await create(request(manager, { title: "Test", policy: { ...policy, ...patch } })), 422, "VALIDATION_FAILED");
  }
  vi.setSystemTime(new Date("2026-12-29T18:30:00Z"));
  await error(await create(request(manager, { title: "Test", policy })), 422, "VALIDATION_FAILED");
  await error(await round.start(), 422, "VALIDATION_FAILED");
});

it("Q2 cannot open with fewer invitations than required eligible suppliers", async () => {
  const round = await draft();
  await error(await round.start(suppliers.slice(0, 2)), 422, "VALIDATION_FAILED");
  expect(await (await round.read()).json()).toMatchObject({ state: "DRAFT", invitedCount: 0 });
  expect((await round.start()).status).toBe(200);
});

const manualSuppliers = suppliers.map(s => ({...s, source:"manual"}));

it("C5.2 stores the exact offset deadline on the RFQ and all invitations despite time spent in transit", async () => {
  const round = await draft();
  const req = request(manager, {suppliers:manualSuppliers, closesAt:"2026-12-24T18:00:00+05:30"});
  vi.setSystemTime(Date.now()+13_000);
  const response = await open(req, round.context);
  expect(response.status).toBe(200);
  const closesAt = "2026-12-24T12:30:00.000Z";
  expect(await response.json()).toMatchObject({closesAt});
  expect(await (await round.read()).json()).toMatchObject({state:"OPEN",closesAt});
  const rows = await db().query<{expires_at:Date}>("SELECT expires_at FROM supplier_invitations WHERE request_id=$1",[round.id]);
  expect(rows.map(r => r.expires_at.toISOString())).toEqual([closesAt,closesAt,closesAt]);
});

it.each([60_000, 604_800_000])("C5.2 accepts the inclusive server deadline boundary +%i ms", async delta => {
  const {context} = await draft();
  const closesAt = new Date(Date.now()+delta).toISOString();
  const response = await open(request(manager,{suppliers:manualSuppliers,closesAt}),context);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({closesAt});
});

it("C5.2 rejects missing, ambiguous, unzoned, invalid and out-of-window deadlines before issuing links", async () => {
  const round = await draft();
  for (const deadline of [
    {}, {durationSeconds:120, closesAt:"2026-12-24T18:00:00+05:30"},
    ...["2026-12-24T18:00:00", "2026-12-24T18:00:00+99:00", "2026-12-32T10:00:00Z",
      "2026-12-19T07:59:59Z","2026-12-19T08:00:59.999Z","2026-12-26T08:00:00.001Z",
      "2026-12-26T08:00:00.0001Z"].map(closesAt => ({closesAt})),
  ]) await error(await open(request(manager,{suppliers,...deadline}),round.context),422,"VALIDATION_FAILED");
  expect(await (await round.read()).json()).toMatchObject({state:"DRAFT",invitedCount:0});
});

it("C5.2 limits relative deadlines to all-fictional rehearsals in demo mode", async () => {
  const round = await draft();
  const run = (entries = suppliers) => open(request(manager,{suppliers:entries,durationSeconds:120}),round.context);
  await error(await run(manualSuppliers),422,"VALIDATION_FAILED");
  await error(await run([manualSuppliers[0]!,...suppliers.slice(1)]),422,"VALIDATION_FAILED");
  vi.stubEnv("QUOTIENT_DEMO_MODE","");
  await error(await run(),422,"VALIDATION_FAILED");
  vi.stubEnv("QUOTIENT_DEMO_MODE","1");
  expect(await (await run()).json()).toMatchObject({closesAt:"2026-12-19T08:02:00.000Z"});
});

it("C5.2 compares the absolute close instant to inclusive delivery in India", async () => {
  vi.setSystemTime(new Date("2026-12-29T18:10:00Z"));
  const round = await draft();
  const run = (closesAt:string) => open(request(manager,{suppliers:manualSuppliers,closesAt}),round.context);
  const late = await run("2026-12-29T18:30:00Z");
  expect(late.status).toBe(422);
  expect(await late.json()).toEqual({error:{code:"VALIDATION_FAILED",
    message:"Bidding would close after the delivery date. Shorten the bidding window or move the delivery date."}});
  expect((await run("2026-12-29T23:59+05:30")).status).toBe(200);
});

it("F2.1 rejects bidding that closes on the next India date after delivery", async () => {
  const round = await draft();
  vi.setSystemTime(new Date("2026-12-29T18:29:15Z"));
  const response = await round.start();
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ error: {
    code: "VALIDATION_FAILED",
    message: "Bidding would close after the delivery date. Shorten the bidding window or move the delivery date.",
  } });
  expect(await (await round.read()).json()).toMatchObject({ state: "DRAFT", invitedCount: 0 });
});

it("Q3 rejects fictional or mixed rounds outside an isolated demo", async () => {
  const round = await draft();
  vi.stubEnv("QUOTIENT_DEMO_MODE", "");
  await error(await round.start(), 422, "VALIDATION_FAILED");
  vi.stubEnv("QUOTIENT_DEMO_MODE", "1");
  await error(await round.start(suppliers.map((s,i) => i ? s : { ...s, source: "manual" })), 422, "VALIDATION_FAILED");
  expect((await round.read()).status).toBe(200);
  const manual = await round.start(suppliers.map(s => ({ ...s, source: "manual" })));
  expect(manual.status).toBe(200);
  const { invitations } = await manual.json();
  const session = cookie(await redeem(request("", { token: invitations[0].token })));
  expect((await (await own(request(session))).json()).demo).toBe(false);
});

it("Q3 exposes demo controls only on explicitly enabled all-fictional rounds", async () => {
  vi.stubEnv("QUOTIENT_DEMO_MODE", "1");
  const round = await setup();
  const session = await round.login(0);
  expect((await (await own(request(session))).json()).demo).toBe(true);
  vi.stubEnv("QUOTIENT_DEMO_MODE", "");
  expect((await (await own(request(session))).json()).demo).toBe(false);
});

const actions = async (who: string) => (await (await dashboard(request(who))).json()).actions;

it("C3.1 shows only role-appropriate decisions and no action data for open rounds", async () => {
  const round = await three();
  expect(await actions(manager)).toEqual([]);
  const revised = await offer(round.a, 30, bid.unitPricePaise, 1);
  round.close();
  expect(await actions(other)).toEqual([]);
  expect(await actions(finance)).toEqual([]);
  expect(await actions(manager)).toMatchObject([{ rfqId: round.id, kind: "REVIEW_CLOSED", eligibleCount: 3 }]);
  const pending = await (await round.order(revised.id)).json();
  expect(await actions(manager)).toMatchObject([{ kind: "AWAITING_APPROVAL", approvalId: pending.id }]);
  for (const who of [admin, finance]) {
    expect(await actions(who)).toMatchObject([{ kind: "DECIDE_APPROVAL", approvalId: pending.id }]);
  }
  const { order } = await (await decision(pending.id)).json();
  expect(await actions(manager)).toMatchObject([{ kind: "AWAIT_ACK", poNumber: order.poNumber }]);
  expect(await actions(finance)).toEqual([]);
  await acknowledge(request(round.a, {}));
  expect(await actions(admin)).toEqual([]);
});

it("C3.1 matches evaluator hold reasons and caps the queue oldest first", async () => {
  const round = await three();
  round.close();
  const { decision: held } = await (await round.read()).json();
  expect(await actions(manager)).toMatchObject([{ kind: "ON_HOLD", eligibleCount: 2, minEligible: 3, holdReasons: held.reasons }]);
  await db().query(`INSERT INTO procurement_requests(org_id,created_by,title,policy_snapshot,created_at)
    SELECT $1,$2,'Draft '||n,$3,$4::timestamptz + n * interval '1 minute' FROM generate_series(1,21) n`,
    [org, users.manager, policy, round.closesAt]);
  const queue = await actions(admin);
  expect(queue).toHaveLength(20);
  expect(queue[1]).toMatchObject({ kind: "OPEN_DRAFT", rfqTitle: "Draft 1" });
  expect(queue.at(-1)).toMatchObject({ kind: "OPEN_DRAFT", rfqTitle: "Draft 19" });
  expect(JSON.stringify(queue)).not.toMatch(/Paise|advance|versions|fields|supplierId/);
});

import { DELETE as deleteMember } from "@/app/api/orgs/members/[userId]/route";

it("C5.1 rejects a different tab's active organisation before creating, reading or removing a member", async () => {
  await db().query("INSERT INTO organization_members(org_id,user_id,role) VALUES ($1,$2,'ORGANIZATION_ADMIN')", [orbit,users.admin]);
  try {
    const switched = admin + "; tb_org=" + orbit;
    const stale = (data?: unknown) => {
      const req = request(switched, data);
      req.headers.set("x-quotient-org", org);
      return req;
    };
    const changed = async (r: Response) => {
      expect(r.status).toBe(409);
      expect(await r.json()).toEqual({error:{code:"ORG_CHANGED",message:"Your organisation changed in another tab. Reload to continue."}});
    };
    await changed(await create(stale({ title:"Acme draft",policy })));
    await changed(await dashboard(stale()));
    await changed(await deleteMember(new NextRequest("http://localhost/api/orgs/members/"+users.other,
      { method:"DELETE", headers:stale().headers }), { params:Promise.resolve({userId:users.other}) }));
    expect(await db().query("SELECT id FROM procurement_requests")).toHaveLength(0);
    expect((await dashboard(request(other))).status).toBe(200);
    expect((await dashboard(request(switched))).status).toBe(200);
    expect((await create(request(switched, {title:"Orbit draft", policy}))).status).toBe(201);
    expect(await db().query("SELECT org_id FROM procurement_requests")).toEqual([{org_id:orbit}]);
  } finally {
    await db().query("DELETE FROM organization_members WHERE org_id=$1 AND user_id=$2", [orbit,users.admin]);
  }
});

it("C5.1 checks the resolved membership even without an active-org cookie", async () => {
  const req = request(manager);
  req.headers.set("x-quotient-org", orbit);
  await error(await dashboard(req),409,"ORG_CHANGED");
  await error(await list(req),409,"ORG_CHANGED");
});

it("C5.1 blocks a different account in the same organisation before saving a draft", async () => {
  const req = request(admin, {title:"Manager draft",policy});
  req.headers.set("x-quotient-user", users.manager);
  const response = await create(req);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({error:{code:"SESSION_CHANGED",message:"You signed in as someone else in another tab. Reload to continue."}});
  expect(await db().query("SELECT id FROM procurement_requests")).toHaveLength(0);
});

it("Q4 removal retains history, clears only the removed inbox and immediately denies a still-authenticated session", async () => {
  const remove = (who: string, userId: string) => deleteMember(new NextRequest("http://localhost/api/orgs/members/"+userId,
    { method: "DELETE", headers: buyerHeaders(who) }), { params: Promise.resolve({ userId }) });
  const round = await setup();
  await error(await remove(manager, users.admin), 403, "FORBIDDEN");
  await error(await remove(admin, users.other), 404, "NOT_FOUND");
  await error(await remove(admin, users.admin), 409, "LAST_ADMIN");
  const stale = manager + "; tb_org=" + org;
  expect((await notices(request(stale))).status).toBe(200);
  try {
    expect(await (await remove(admin, users.manager)).json()).toEqual({ userId: users.manager, removed: true });
    await error(await view(request(stale), round.context), 409, "NO_ACTIVE_ORG");
    await error(await dashboard(request(stale)), 409, "NO_ACTIVE_ORG");
    expect(await db().query("SELECT id FROM notifications WHERE user_id=$1", [users.manager])).toHaveLength(0);
    expect((await view(request(admin), round.context)).status).toBe(200);
    expect(await db().query("SELECT id FROM audit_logs WHERE entity_id=$1 AND action='MEMBER_REMOVED'", [users.manager])).toHaveLength(1);
    expect(await db().query("SELECT id FROM audit_logs WHERE entity_id=$1 AND action='RFQ_CREATED'", [round.id])).toHaveLength(1);
  } finally {
    await db().query("INSERT INTO organization_members(org_id,user_id,role) VALUES ($1,$2,'PROCUREMENT_MANAGER') ON CONFLICT DO NOTHING", [org,users.manager]);
  }
});

it("Q4 allows self-removal with a second administrator", async () => {
  await db().query("INSERT INTO organization_members(org_id,user_id,role) VALUES ($1,$2,'ORGANIZATION_ADMIN')", [org,users.other]);
  try {
    const r = await deleteMember(new NextRequest("http://localhost/api/orgs/members/"+users.other,
      { method: "DELETE", headers: buyerHeaders(other+"; tb_org="+org) }), { params: Promise.resolve({ userId: users.other }) });
    expect(r.status).toBe(200);
    expect((await dashboard(request(other))).status).toBe(200);
  } finally { await db().query("DELETE FROM organization_members WHERE org_id=$1 AND user_id=$2", [org,users.other]); }
});

it("Q4 freezes policy and item rows on open and prevents a return to draft", async () => {
  const round = await draft();
  const sql = (q: string) => db().query(q, [round.id]);
  await sql("UPDATE procurement_items SET spec='{}' WHERE request_id=$1");
  expect((await round.start()).status).toBe(200);
  for (const q of [
    "UPDATE procurement_requests SET policy_snapshot='{}' WHERE id=$1",
    "UPDATE procurement_requests SET state='DRAFT' WHERE id=$1",
    "UPDATE procurement_items SET quantity=1 WHERE request_id=$1",
    "DELETE FROM procurement_items WHERE request_id=$1",
  ]) await expect(sql(q)).rejects.toMatchObject({ code: "23514" });
  expect(await (await round.read()).json()).toMatchObject({ state: "OPEN", policy });
});

it("Q4 accepts one concurrent revision and treats the other as stale", async () => {
  const round = await setup();
  const session = await round.login(0);
  await offer(session,100);
  const responses = await Promise.all([25,30].map(advancePercent =>
    submit(request(session, { ...bid, advancePercent, expectedRevision: 1 }))));
  expect(responses.map(r => r.status).sort()).toEqual([201,409]);
  await error(responses.find(r => r.status === 409)!,409,"STALE_REVISION");
  expect((await (await own(request(session))).json()).versions.map((v: BidReceipt) => v.revision)).toEqual([1,2]);
});

import { POST as parse } from "@/app/api/requests/parse/route";
import { GET as candidates } from "@/app/api/rfqs/[id]/candidates/route";
import { setAiParserForTests } from "@/server/ai/client";

it("Q4 blocks cross-origin browser requests before buyer, redemption and supplier writes", async () => {
  const round = await setup();
  const session = await round.login(0);
  const cases: Record<string,string>[] = [{ origin: "https://different.example" }, { "sec-fetch-site": "same-site" }, { origin: "null" }];
  for (const headers of cases) {
    const unsafe = (cookie: string, data: object) => new NextRequest("http://localhost/api/test", {
      method: "POST", headers: { ...headers, cookie }, body: JSON.stringify(data),
    });
    await error(await create(unsafe(manager, { title: "Blocked", policy })),403,"FORBIDDEN");
    await error(await submit(unsafe(session, { ...bid, expectedRevision: 0 })),403,"FORBIDDEN");
    await error(await redeem(unsafe("", { token: round.invitations[1]!.token })),403,"FORBIDDEN");
  }
  expect((await (await own(request(session))).json()).versions).toEqual([]);
  const safe = new NextRequest("http://localhost/api/test", { method: "POST",
    headers: { ...buyerHeaders(manager), origin: "http://localhost", "sec-fetch-site": "same-origin" },
    body: JSON.stringify({ title: "Allowed", policy }) });
  expect((await create(safe)).status).toBe(201);
});

it("Q4 bounds parse and candidate use per buyer with recovery", async () => {
  const round = await draft();
  setAiParserForTests(null);
  try {
    const run = (actor = manager) => parse(request(actor, { text: "12 chairs" }));
    for (let i=0; i<12; i++) expect((await run()).status).toBe(200);
    await error(await run(),429,"RATE_LIMITED");
    expect((await run(admin)).status).toBe(200);
    const find = () => candidates(request(manager), round.context);
    for (let i=0; i<20; i++) expect((await find()).status).toBe(200);
    await error(await find(),429,"RATE_LIMITED");
    vi.setSystemTime(Date.now()+60000);
    expect((await run()).status).toBe(200);
  } finally { setAiParserForTests(undefined); }
});

it("Q4 bounds repeated redemption and stale writes per invitation without blocking peers", async () => {
  const round = await setup();
  const expired = randomUUID();
  for (let i=0; i<10; i++) expect((await redeem(request("", { token: expired }))).status).toBe(403);
  await error(await redeem(request("", { token: expired })),429,"RATE_LIMITED");
  const a = await round.login(0), b = await round.login(1);
  const stale = () => submit(request(a, { ...bid, expectedRevision: 1 }));
  for (let i=0; i<20; i++) expect((await stale()).status).toBe(409);
  await error(await stale(),429,"RATE_LIMITED");
  expect((await offer(b,0)).revision).toBe(1);
});

// Discover every App Router endpoint. New methods must also reject callers
// without their credential, and org-scoped routes must reject a stale org.
type Handler = (request: NextRequest, context: { params: Promise<Record<string,string>> }) => Promise<Response>;
const endpoints = import.meta.glob<Record<string,Handler>>("../../src/app/api/**/route.ts", { eager: true });

it("Q4 covers every API handler with signed-out, wrong-role and stale-org requests", async () => {
  const context = { params: Promise.resolve({ id: randomUUID(), userId: users.manager, poNumber: "SANDBOX-PO-TEST" }) };
  const identityRoutes = ["me","me/active-org","orgs","orgs/members/accept"];
  let count = 0;
  for (const [file, handlers] of Object.entries(endpoints)) {
    const path = file.split("/api/")[1]!.replace("/route.ts", "");
    for (const [method, handler] of Object.entries(handlers)) {
      if (!["GET","POST","PUT","PATCH","DELETE"].includes(method)) continue;
      const label = method + " " + path;
      const postBody = path === "supplier/bids" ? { ...bid, expectedRevision: 0 }
        : { orgId: org, name: "Sample", token: randomUUID() };
      const run = (cookie: string, headers = buyerHeaders(cookie)) => handler(new NextRequest("http://localhost/api/"+path, {
        headers, method, body: method === "GET" ? undefined : JSON.stringify(postBody),
      }), context);
      const publicToken = path === "invites/redeem";
      const supplier = path.startsWith("supplier/");
      const response = await run(supplier ? manager : "");
      expect(response.status, label).toBe(publicToken ? 403 : 401);
      expect(response.headers.get("Cache-Control"), label).toContain("no-store");
      if (!publicToken && !supplier && !identityRoutes.includes(path)) {
        await error(await run(manager,{cookie:manager,"x-quotient-user":users.manager}),409,"ORG_CHANGED");
        await error(await run(manager,{cookie:manager,"x-quotient-org":org}),409,"SESSION_CHANGED");
        await error(await run(manager,{...buyerHeaders(manager),"x-quotient-user":users.finance}),409,"SESSION_CHANGED");
        await error(await run(manager,{...buyerHeaders(manager+"; tb_org="+org),"x-quotient-org":orbit}),409,"ORG_CHANGED");
        await error(await run(manager+"; tb_org="+orbit),409,"NO_ACTIVE_ORG");
        if (path.startsWith("orgs/members") || path === "audit" || label === "PUT orgs/policy"
          || path.startsWith("approvals/")) {
          expect((await run(manager)).status, label).toBe(403);
        } else if (path.includes("/candidates") || path === "requests/parse" ||
          (method === "POST" && path.startsWith("rfqs"))) {
          expect((await run(finance)).status, label).toBe(403);
        }
      }
      count++;
    }
  }
  expect(count).toBeGreaterThanOrEqual(36);
});

it("C6.1 traces a proposed request through explicit default acceptance, buyer edits and persisted policy", async () => {
  const defaults = {financeApprovalRequired:true, requireWarranty:false, maxAdvancePercent:30};
  setAiParserForTests(null);
  try {
    expect((await policyUpdate(request(admin,defaults))).status).toBe(200);
    const text = "20 laptops for Pune by 29 Jan 2027, ₹65k each. No advance. GST invoice required. 3 eligible quotes.";
    const result = await parse(request(manager,{text}));
    expect(result.status).toBe(200);
    const draft = await result.json();
    expect(draft.fields).toEqual({itemDescription:"laptops",quantity:20,deliveryCity:"Pune",deliverByDate:"2027-01-29",
      maxTotalPaise:130_000_000,maxAdvancePercent:0,requireGstInvoice:true,minEligibleSuppliers:3});
    expect(draft.review.requireWarranty.status).toBe("unknown");
    expect(await db().query("SELECT id FROM procurement_requests")).toEqual([]);
    await error(await create(request(manager,{title:"Incomplete",policy:draft.fields})),422,"VALIDATION_FAILED");
    const accepted = {...draft.fields,requireWarranty:defaults.requireWarranty,quantity:12,maxTotalPaise:12*draft.calculation.unitPaise};
    const created = await create(request(manager,{title:"Confirmed",policy:accepted}));
    expect(created.status).toBe(201);
    const {id} = await created.json();
    expect(await db().query("SELECT policy_snapshot FROM procurement_requests WHERE id=$1",[id]))
      .toEqual([{policy_snapshot:{...accepted,maxTotalPaise:78_000_000,maxAdvancePercent:0,requireWarranty:false}}]);
  } finally {
    setAiParserForTests(undefined);
    await db().query("DELETE FROM procurement_policies WHERE org_id=$1",[org]);
  }
});
