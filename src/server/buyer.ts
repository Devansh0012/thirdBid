import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { ACTIVE_ORG_COOKIE, EXPECTED_ORG_HEADER, EXPECTED_USER_HEADER, PERMISSIONS, can, type Membership, type MeResponse, type Permission, type Policy } from "@/lib/contract";
import { createClient } from "@/lib/supabase/server";
import { db, type Sql } from "./db";
import { checkOrigin, fail, sessionResponse } from "./http";

type Identity = MeResponse["user"];
export type Buyer = Pick<Membership, "orgId" | "role"> & { userId: string };
type Resolver = (request: NextRequest) => Promise<Identity | null>;
let resolver: Resolver | undefined;
export function setTestAuth(fn: Resolver) {
  if (process.env.NODE_ENV !== "test") throw new Error("Test only");
  resolver = fn;
}

/**
 * Verify the session JWT locally against the project's ES256 JWKS (cached) via getClaims(), refreshing an
 * expired session first. Avoids a ~600 ms Auth round trip per request. A session can only exist for a
 * confirmed email while email confirmation is enabled; anonymous sessions are rejected.
 */
async function verified(): Promise<Identity | null> {
  const { data, error } = await (await createClient()).auth.getClaims();
  const claims = data?.claims as { sub?: unknown; email?: unknown; is_anonymous?: unknown; user_metadata?: { full_name?: unknown } } | undefined;
  if (error || !claims || typeof claims.sub !== "string" || typeof claims.email !== "string" || !claims.email || claims.is_anonymous === true) return null;
  const name = claims.user_metadata?.full_name;
  return { id: claims.sub, email: claims.email, fullName: typeof name === "string" ? name.slice(0, 120) : null };
}

export async function identity(request: NextRequest) {
  checkOrigin(request);
  const user = await (resolver ? resolver(request) : verified());
  if (!user) fail("UNAUTHENTICATED", "Sign in with a verified email address.");
  return user;
}

export async function profile(sql: Sql, user: Identity) {
  await sql.query(`INSERT INTO profiles(id,email,full_name) VALUES ($1,$2,$3)
    ON CONFLICT(id) DO UPDATE SET email=excluded.email,full_name=excluded.full_name
    WHERE (profiles.email,profiles.full_name) IS DISTINCT FROM (excluded.email,excluded.full_name)`,
    [user.id, user.email, user.fullName]);
}

export async function me(request: NextRequest): Promise<MeResponse> {
  const user = await identity(request);
  const [account] = await db().query<{ current: boolean; memberships: Membership[] }>(`
    SELECT EXISTS (SELECT FROM profiles WHERE id=$1 AND email=$2 AND full_name IS NOT DISTINCT FROM $3) AS current,
      ARRAY(SELECT json_build_object('orgId',org_id,'orgName',name,'orgSlug',slug,'role',role)
        FROM organization_members JOIN organizations ON id=org_id
        WHERE user_id=$1 ORDER BY joined_at,org_id) AS memberships`, [user.id,user.email,user.fullName]);
  if (!account!.current) await profile(db(), user);
  const memberships = account!.memberships;
  const current = request.cookies.get(ACTIVE_ORG_COOKIE)?.value;
  const selected = memberships.find(m => m.orgId === current) ?? memberships[0];
  return { user, memberships, activeOrgId: selected?.orgId ?? null };
}

const membership = `SELECT org_id AS "orgId", user_id AS "userId", role
  FROM organization_members WHERE user_id=$1 AND ($2::text IS NULL OR org_id::text=$2)
  ORDER BY joined_at, org_id LIMIT 1`;

function orgChanged(): never {
  fail("ORG_CHANGED", "Your organisation changed in another tab. Reload to continue.");
}

async function memberParams(request: NextRequest) {
  const user = await identity(request);
  const active = request.cookies.get(ACTIVE_ORG_COOKIE)?.value ?? null;
  const expectedOrg = request.headers.get(EXPECTED_ORG_HEADER);
  if (!expectedOrg || (active !== null && active !== expectedOrg)) orgChanged();
  if (request.headers.get(EXPECTED_USER_HEADER) !== user.id)
    fail("SESSION_CHANGED", "You signed in as someone else in another tab. Reload to continue.");
  return { params: [user.id, active], expectedOrg };
}

function checkBuyer(buyer: Buyer | undefined, permission: Permission, expectedOrg: string) {
  if (!buyer) fail("NO_ACTIVE_ORG", "Select an organization you belong to.");
  if (buyer.orgId !== expectedOrg) orgChanged();
  if (!can(buyer.role, permission)) fail("FORBIDDEN", "Your role cannot perform this action.");
  return buyer;
}

export async function requireBuyer(request: NextRequest, permission: Permission = "rfq.read"): Promise<Buyer> {
  const {params,expectedOrg} = await memberParams(request);
  const [buyer] = await db().query<Buyer>(membership, params);
  return checkBuyer(buyer,permission,expectedOrg);
}

// The lateral query returns at most one row, scoped by m."orgId" and m."userId".
// Keep membership even for missing resources so 409/403 precede 404. Data parameters start at $4.
export async function buyerRead<T>(request: NextRequest, permission: Permission, statement: string, params: unknown[]) {
  const context = await memberParams(request);
  // Without a cookie the first membership is selected. Guard the lateral read
  // against a different displayed org without letting the header choose it.
  const args = [...context.params, PERMISSIONS[permission], ...params, context.expectedOrg];
  const [row] = await db().query<{ buyer: Buyer; value: T | null }>(`
    SELECT row_to_json(m) AS buyer, row_to_json(data) AS value FROM (${membership}) m
    LEFT JOIN LATERAL (
      SELECT result.* FROM (${statement}) result
      WHERE m.role::text=ANY($3::text[]) AND m."orgId"::text=$${args.length}
    ) data ON true`, args);
  const buyer = checkBuyer(row?.buyer,permission,context.expectedOrg);
  return { buyer, value: row!.value };
}

export async function getBuyerRfqPolicy(id: string, buyer: Buyer): Promise<Policy> {
  const [row] = await db().query<{ policy: Policy }>(
    "SELECT policy_snapshot AS policy FROM procurement_requests WHERE id::text=$1 AND org_id=$2", [id, buyer.orgId]);
  if (!row) fail("NOT_FOUND", "Request not found.");
  return row.policy;
}

export function activate(request: NextRequest, membership: Membership) {
  return sessionResponse(request, ACTIVE_ORG_COOKIE, membership.orgId, membership, 60 * 86400);
}

export async function createOrg(request: NextRequest, name: string) {
  const user = await identity(request);
  const orgId = randomUUID();
  const orgSlug = (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48) || "org") + "-" + orgId.slice(0, 8);
  await db().tx(async sql => {
    await profile(sql, user);
    await sql.query("INSERT INTO organizations(id,name,slug) VALUES ($1,$2,$3)", [orgId, name, orgSlug]);
    await sql.query("INSERT INTO organization_members(org_id,user_id,role) VALUES ($1,$2,'ORGANIZATION_ADMIN')", [orgId, user.id]);
    await sql.query("INSERT INTO procurement_policies(org_id) VALUES ($1)", [orgId]);
    await sql.query("INSERT INTO audit_logs(org_id,actor_id,action,entity,entity_id) VALUES ($1,$2,'ORG_CREATED','organization',$1)", [orgId,user.id]);
  });
  return activate(request, { orgId, orgName: name, orgSlug, role: "ORGANIZATION_ADMIN" });
}
