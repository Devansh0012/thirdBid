import type { NextRequest } from "next/server";
import type { MemberInvite, Membership, OrgMember, OrgPolicyDefaults, OrgRole } from "@/lib/contract";
import { activate, identity, profile, type Buyer } from "./buyer";
import { db, digest, token, type Sql } from "./db";
import { audit, notify } from "./events";
import { fail } from "./http";

export function members(buyer: Buyer, sql: Sql = db()) {
  return sql.query<OrgMember>(`SELECT m.user_id AS "userId",p.email,p.full_name AS "fullName",m.role,m.joined_at AS "joinedAt"
    FROM organization_members m JOIN profiles p ON p.id=m.user_id WHERE m.org_id=$1 ORDER BY m.joined_at`,[buyer.orgId]);
}

async function lockAdmin(sql: Sql, buyer: Buyer) {
  await sql.query("SELECT id FROM organizations WHERE id=$1 FOR UPDATE",[buyer.orgId]);
  const [row] = await sql.query("SELECT user_id FROM organization_members WHERE org_id=$1 AND user_id=$2 AND role='ORGANIZATION_ADMIN'",
    [buyer.orgId,buyer.userId]);
  if (!row) fail("FORBIDDEN","Administrator access required.");
}

export function inviteMember(buyer: Buyer, input: {email:string;role:OrgRole}): Promise<MemberInvite> {
  return db().tx(async sql => {
    await lockAdmin(sql,buyer);
    const email = input.email.toLowerCase();
    const secret = token();
    const expiresAt = new Date(Date.now()+7*86400000).toISOString();
    if ((await members(buyer,sql)).some(m => m.email.toLowerCase() === email)) fail("INVITE_USED","Already a member.");
    const [row] = await sql.query<{id:string}>(`INSERT INTO member_invites(org_id,email,role,token_digest,expires_at)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT(org_id,lower(email)) WHERE accepted_at IS NULL
      DO UPDATE SET token_digest=excluded.token_digest,expires_at=excluded.expires_at,role=excluded.role RETURNING id`,
      [buyer.orgId,email,input.role,digest(secret),expiresAt]);
    await audit(sql,buyer.orgId,buyer.userId,"MEMBER_INVITED",row!.id,"member_invite");
    return {id:row!.id,email,role:input.role,url:"/join#token="+secret,expiresAt};
  });
}

export async function acceptMember(request: NextRequest, secret: string) {
  const user = await identity(request);
  const membership = await db().tx(async sql => {
    const [invite] = await sql.query<Membership & {id:string;email:string;accepted_at:Date|null;expires_at:Date}>(`
      SELECT i.id,i.email,i.role,i.accepted_at,i.expires_at,i.org_id AS "orgId",o.name AS "orgName",o.slug AS "orgSlug"
      FROM member_invites i JOIN organizations o ON o.id=i.org_id WHERE token_digest=$1 FOR UPDATE OF i`,[digest(secret)]);
    if (!invite) fail("INVITE_INVALID","Check the invitation link.");
    if (invite.accepted_at) fail("INVITE_USED","Invitation already accepted.");
    if (invite.expires_at <= new Date()) fail("INVITE_EXPIRED","Request a new invitation.");
    if (invite.email !== user.email.toLowerCase()) fail("INVITE_EMAIL_MISMATCH","Sign in with your invited email.");
    const {orgId,orgName,orgSlug,role} = invite;
    await profile(sql,user);
    const joined = await sql.query(`INSERT INTO organization_members(org_id,user_id,role) VALUES ($1,$2,$3)
      ON CONFLICT DO NOTHING RETURNING user_id`,[orgId,user.id,role]);
    if (!joined.length) fail("INVITE_USED","Already a member.");
    await sql.query("UPDATE member_invites SET accepted_at=now() WHERE id=$1",[invite.id]);
    await audit(sql,orgId,user.id,"MEMBER_JOINED",user.id,"member");
    await notify(sql,orgId,["ORGANIZATION_ADMIN"],"MEMBER_JOINED","Member joined",user.email,"/app/settings/members");
    return {orgId,orgName,orgSlug,role};
  });
  return activate(request,membership);
}

export function updateRole(buyer: Buyer, userId: string, role: OrgRole) {
  return db().tx(async sql => {
    await lockAdmin(sql,buyer);
    const all = await members(buyer,sql);
    const target = all.find(m => m.userId===userId);
    if (!target) fail("NOT_FOUND","Member not found.");
    if (role !== "ORGANIZATION_ADMIN" && target.role==="ORGANIZATION_ADMIN" && all.filter(m => m.role===target.role).length===1) {
      fail("LAST_ADMIN","Assign another administrator first.");
    }
    await sql.query("UPDATE organization_members SET role=$1 WHERE org_id=$2 AND user_id=$3",[role,buyer.orgId,userId]);
    await audit(sql,buyer.orgId,buyer.userId,"ROLE_CHANGED",userId,"member");
    return {...target,role};
  });
}

export function policyDefaults(buyer: Buyer, input?: OrgPolicyDefaults) {
  return db().tx(async sql => {
    if (input) {
      await lockAdmin(sql,buyer);
      const {financeApprovalRequired,...defaults} = input;
      if (!financeApprovalRequired) fail("VALIDATION_FAILED","A separate finance decision is required.");
      await sql.query(`INSERT INTO procurement_policies(org_id,defaults) VALUES ($1,$2)
        ON CONFLICT(org_id) DO UPDATE SET defaults=excluded.defaults,finance_approval_required=true`,[buyer.orgId,defaults]);
      await audit(sql,buyer.orgId,buyer.userId,"POLICY_UPDATED",buyer.orgId,"organization");
    }
    const [row] = await sql.query<{defaults:Partial<OrgPolicyDefaults>;finance_approval_required:boolean}>(
      "SELECT defaults,finance_approval_required FROM procurement_policies WHERE org_id=$1",[buyer.orgId]);
    return {...row?.defaults,financeApprovalRequired:row?.finance_approval_required ?? true};
  });
}

export function removeMember(buyer: Buyer, userId: string) {
  return db().tx(async sql => {
    await lockAdmin(sql, buyer);
    const all = await members(buyer, sql);
    const target = all.find(m => m.userId === userId);
    if (!target) fail("NOT_FOUND", "Member not found.");
    if (target.role === "ORGANIZATION_ADMIN" && !all.some(m => m.role === target.role && m.userId !== userId))
      fail("LAST_ADMIN", "Assign another administrator first.");
    // Serialize against new notifications (FK to this membership). Keep the
    // profile, other memberships, procurement history and audit entries intact.
    const ids = [buyer.orgId, userId];
    await sql.query("SELECT user_id FROM organization_members WHERE org_id=$1 AND user_id=$2 FOR UPDATE", ids);
    await sql.query("DELETE FROM notifications WHERE org_id=$1 AND user_id=$2", ids);
    await sql.query("DELETE FROM organization_members WHERE org_id=$1 AND user_id=$2", ids);
    await audit(sql, buyer.orgId, buyer.userId, "MEMBER_REMOVED", userId, "member");
    return { removed: true, userId };
  });
}
