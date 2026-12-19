import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as session } from "@/app/api/buyer/session/route";
import { GET as list, POST as create } from "@/app/api/rfqs/route";
import { GET as view } from "@/app/api/rfqs/[id]/route";
import { POST as open } from "@/app/api/rfqs/[id]/open/route";
import { POST as approve } from "@/app/api/rfqs/[id]/approve/route";
import { POST as redeem } from "@/app/api/invites/redeem/route";
import { GET as own } from "@/app/api/supplier/rfq/route";
import { POST as submit } from "@/app/api/supplier/bids/route";
import type { BidReceipt, Invitation } from "@/lib/contract";
import { db } from "@/server/db";
import { bid, policy } from "./fixture";

beforeEach(() => {
  vi.stubEnv("THIRDBID_DB", ":memory:");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-19T08:00:00Z"));
});
afterEach(() => {
  db().close();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function request(cookie = "", data?: unknown, query = "") {
  return new NextRequest("http://localhost/api/test" + query, {
    method: data === undefined ? "GET" : "POST",
    headers: { cookie, "Content-Type": "application/json" },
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
  const buyer = cookie(await session(request("", {})));
  const created = await create(request(buyer, { title: "Laptops", policy }));
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const context = { params: Promise.resolve({ id }) };
  return { buyer, context, id, read: () => view(request(buyer), context),
    start: (entries = suppliers) => open(request(buyer, { durationSeconds: 45, suppliers: entries }), context),
    order: (bidVersionId: string) => approve(request(buyer, { bidVersionId }), context) };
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

it("returns the typed buyer success response and reuses the owner session", async () => {
  const response = await session(request("", {}));
  expect(await response.json()).toEqual({ ok: true });
  const repeated = await session(request(cookie(response), {}));
  expect(await repeated.json()).toEqual({ ok: true });
  expect(db().prepare("SELECT count(*) AS n FROM buyers").get()).toEqual({ n: 1 });
});

it("02 rolls back duplicate identities and allows corrected opening only once", async () => {
  const round = await draft();
  await error(await round.start([...suppliers, { name: "Other", source: "manual", domain: "https://www.alpha.example/" }]), 409, "DUPLICATE_SUPPLIER");
  await error(await round.start([...suppliers, { name: " BETA ", source: "manual", domain: "" }]), 409, "DUPLICATE_SUPPLIER");
  expect(db().prepare("SELECT count(*) AS n FROM invitations").get()).toEqual({ n: 0 });
  expect((await round.start()).status).toBe(200);
  await error(await round.start(), 409, "RFQ_NOT_DRAFT");
});

it("03 exposes only aggregate activity to the owner before close", async () => {
  const round = await setup();
  const a = await round.login(0);
  await offer(a, 100);
  await offer(a, 30, bid.unitPricePaise, 1);
  const response = await round.read();
  expect(response.headers.get("cache-control")).toContain("no-store");
  const data = await response.json();
  expect(data).toEqual({
    id: round.id, title: "Laptops", state: "OPEN", policy, serverNow: expect.any(String),
    opensAt: expect.any(String), closesAt: round.closesAt, invitedCount: 3, respondedCount: 1,
    suppliers: suppliers.map(s => ({ ...s, domain: s.domain.toLowerCase(), supplierId: expect.any(String), responded: null })),
  });
  const stranger = cookie(await session(request("", {})));
  await error(await view(request(stranger), round.context), 403, "FORBIDDEN");
  expect(await (await list(request(stranger))).json()).toEqual([]);
  expect(await (await list(request(round.buyer))).json()).toEqual([{
    id: round.id, title: "Laptops", state: "OPEN", opensAt: data.opensAt, closesAt: data.closesAt, createdAt: expect.any(String),
  }]);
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
  const stored = JSON.stringify(db().prepare("SELECT * FROM invitations").all());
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
  expect(db().prepare("SELECT count(*) AS n FROM orders").get()).toEqual({ n: 0 });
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
  const responses = await Promise.all([round.order(revised.id), round.order(revised.id)]);
  const [one, two] = await Promise.all(responses.map(r => r.json()));
  expect(one).toMatchObject({ sandbox: true, revision: 2, bidVersionId: revised.id, totalPaise: 520_000_000, advancePaise: 156_000_000 });
  expect(two).toEqual(one);
  expect(one.poNumber).toMatch(/^SANDBOX-PO-[A-F0-9]{8}$/);
  expect(db().prepare("SELECT count(*) AS n FROM orders").get()).toEqual({ n: 1 });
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
  const directory = mkdtempSync(join(tmpdir(), "thirdbid-test-"));
  vi.stubEnv("THIRDBID_DB", join(directory, "thirdbid.db"));
  try {
    const round = await three();
    const revised = await offer(round.a, 30, bid.unitPricePaise, 1);
    round.close();
    const response = await round.order(revised.id);
    expect(response.status).toBe(200);
    const order = await response.json();
    db().close();
    const receipt = await (await own(request(round.a))).json();
    expect(receipt.versions).toEqual([round.first, revised]);
    expect(receipt.order).toEqual(order);
    expect(await (await round.order(revised.id)).json()).toEqual(order);
    vi.setSystemTime(new Date(Date.parse(round.closesAt) + 8 * 86400000));
    await error(await own(request(round.a)), 403, "FORBIDDEN");
  } finally {
    db().close();
    vi.stubEnv("THIRDBID_DB", ":memory:");
    rmSync(directory, { recursive: true, force: true });
  }
});

it("02 rejects two different names with the exact same domain", async () => {
  const round = await draft();
  const response = await round.start([
    { name: "First", domain: "same.example", source: "manual" },
    { name: "Second", domain: "same.example", source: "recorded" },
  ]);
  await error(response, 409, "DUPLICATE_SUPPLIER");
  expect(await (await round.read()).json()).toMatchObject({ state: "DRAFT", invitedCount: 0 });
});
