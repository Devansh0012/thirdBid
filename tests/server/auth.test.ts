import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { database } from "./pglite";
import { setTestDb } from "@/server/db";
import { setTestAuth } from "@/server/buyer";
import { GET as me } from "@/app/api/me/route";
import { POST as create } from "@/app/api/orgs/route";
import { POST as switchOrg } from "@/app/api/me/active-org/route";

let store: Awaited<ReturnType<typeof database>>;
const id = randomUUID();
beforeAll(async () => {
  store = await database();
  setTestDb(store.db);
  await store.db.query("INSERT INTO auth.users VALUES ($1)", [id]);
  setTestAuth(async request => request.headers.has("test") ? { id, email: "test@example.org", fullName: null } : null);
}, 120000);
afterAll(async () => { await store?.pg.close(); });

it("requires authentication and verifies the active organization", async () => {
  const url = "http://localhost/api";
  expect((await me(new NextRequest(url))).status).toBe(401);
  const request = (value: object) => new NextRequest(url, { method: "POST", headers: { test: "1" }, body: JSON.stringify(value) });
  const org = await create(request({ name: "Alpha" }));
  expect(org.status).toBe(200);
  expect(org.headers.get("set-cookie")).toContain("HttpOnly");
  const membership = await org.json();
  expect(membership.role).toBe("ORGANIZATION_ADMIN");
  expect(await (await me(request({}))).json()).toMatchObject({ memberships: [membership], activeOrgId: membership.orgId });
  expect((await switchOrg(request({ orgId: randomUUID() }))).status).toBe(403);
});

it("repairs a previous account's stale active-org cookie on sign-in", async () => {
  const url = "http://localhost/api";
  const org = await create(new NextRequest(url,{method:"POST",headers:{test:"1"},body:JSON.stringify({name:"Valid"})}));
  expect(org.status).toBe(200);
  const response = await me(new NextRequest(url,{headers:{test:"1",cookie:"tb_org="+randomUUID()}}));
  const {activeOrgId} = await response.json();
  expect(response.headers.get("set-cookie")).toContain("tb_org="+activeOrgId);
});
