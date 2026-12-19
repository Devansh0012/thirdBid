import type { NotificationKind, OrgRole } from "@/lib/contract";
import type { Sql } from "./db";

export async function audit(sql: Sql, orgId: string, actorId: string, action: string, entityId: string, entity = "request", actorType = "MEMBER") {
  await sql.query(`INSERT INTO audit_logs(org_id,actor_id,action,entity,entity_id,actor_type)
    VALUES ($1,$2,$3,$4,$5,$6)`, [orgId, actorId, action, entity, entityId, actorType]);
}

export async function notify(sql: Sql, orgId: string, recipient: string | OrgRole[], kind: NotificationKind,
  title: string, body: string, href: string) {
  const filter = typeof recipient === "string" ? "user_id=$2" : "role::text=ANY($2::text[])";
  await sql.query(`INSERT INTO notifications(org_id,user_id,kind,title,body,href)
    SELECT org_id,user_id,$3,$4,$5,$6 FROM organization_members WHERE org_id=$1 AND ${filter}`,
    [orgId,recipient,kind,title,body,href]);
}

export const rfqLink = (id: string) => "/app/rfqs/" + id;
