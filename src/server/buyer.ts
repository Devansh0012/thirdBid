import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { ACTIVE_ORG_COOKIE, can, type Membership, type MeResponse, type Permission, type Policy } from "@/lib/contract";
import { createClient } from "@/lib/supabase/server";
import { db, type Sql } from "./db";
import { fail, sessionResponse } from "./http";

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
  await profile(db(), user);
  const memberships = await db().query<Membership>(`
    SELECT org_id AS "orgId", name AS "orgName", slug AS "orgSlug", role
    FROM organization_members JOIN organizations ON id=org_id WHERE user_id=$1 ORDER BY joined_at, org_id`, [user.id]);
  const current = request.cookies.get(ACTIVE_ORG_COOKIE)?.value;
  const selected = memberships.find(m => m.orgId === current) ?? memberships[0];
  return { user, memberships, activeOrgId: selected?.orgId ?? null };
}

export async function requireBuyer(request: NextRequest, permission: Permission = "rfq.read"): Promise<Buyer> {
  const user = await identity(request);
  const selected = request.cookies.get(ACTIVE_ORG_COOKIE)?.value;
  const [buyer] = await db().query<Buyer>(`SELECT org_id AS "orgId", user_id AS "userId", role
    FROM organization_members WHERE user_id=$1 AND ($2::text IS NULL OR org_id::text=$2)
    ORDER BY joined_at, org_id LIMIT 1`, [user.id, selected ?? null]);
  if (!buyer) fail("NO_ACTIVE_ORG", "Select an organization you belong to.");
  if (!can(buyer.role, permission)) fail("FORBIDDEN", "Your role cannot perform this action.");
  return buyer;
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
