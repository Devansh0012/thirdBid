/** Typed browser client for the ThirdBid API (contract v2). */
import type {
  ApiError, Approval, BidReceipt, BidSubmission, BuyerRfqViewV2, CreateRfqInput,
  DashboardResponse, IdentifyResponse, Invitation, MeResponse, Membership, MemberInvite, Notification,
  OpenRfqInput, OrgMember, OrgPolicyDefaults, OrgRole, ParseResponse, PurchaseOrder, PurchaseOrderV2,
  RfqSummary, SupplierRfqViewV2, AuditEntry, CandidatesResponseV3, EnrichResponse, RfqDocument, RfqInsights, SupplierAssist, PurchaseOrderDocument,
} from "@/lib/contract";

export class ApiRequestError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

/** The user and organisation this tab is showing. Sent on every call so the server can refuse a request made
 * by a tab whose session or organisation changed in another tab (contract C5.1). */
let shown: { userId: string; orgId: string } | null = null;
export function setShownSession(value: { userId: string; orgId: string } | null) { shown = value; }
const SESSION_CHANGED = new Set(["ORG_CHANGED", "SESSION_CHANGED"]);

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(shown ? { "x-quotient-org": shown.orgId, "x-quotient-user": shown.userId } : {}), ...(init?.headers ?? {}) },
    credentials: "same-origin",
    cache: "no-store",
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = (body as ApiError | null)?.error;
    // Reload at most once per tab visit, so a missing header can never become a reload loop.
    if (err && SESSION_CHANGED.has(String(err.code)) && typeof window !== "undefined" && !window.location.search.includes("changed=")) {
      // Never show one tenant's data under another's heading: start this tab again from the dashboard.
      window.location.assign(`/app?changed=${String(err.code) === "ORG_CHANGED" ? "org" : "session"}`);
    }
    throw new ApiRequestError(res.status, err?.code ?? "UNKNOWN", err?.message ?? `Request failed (${res.status})`);
  }
  return body as T;
}

const post = <T>(path: string, data?: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) });
const put = <T>(path: string, data?: unknown) => call<T>(path, { method: "PUT", body: JSON.stringify(data ?? {}) });
const patch = <T>(path: string, data?: unknown) => call<T>(path, { method: "PATCH", body: JSON.stringify(data ?? {}) });

export const api = {
  // identity + orgs
  me: () => call<MeResponse>("/me"),
  setActiveOrg: (orgId: string) => post<Membership>("/me/active-org", { orgId }),
  createOrg: (name: string) => post<Membership>("/orgs", { name }),
  members: () => call<OrgMember[]>("/orgs/members"),
  inviteMember: (email: string, role: OrgRole) => post<MemberInvite>("/orgs/members/invites", { email, role }),
  acceptInvite: (token: string) => post<Membership>("/orgs/members/accept", { token }),
  updateMemberRole: (userId: string, role: OrgRole) => patch<OrgMember>(`/orgs/members/${userId}`, { role }),
  removeMember: (userId: string) => call<{ removed: true; userId: string }>(`/orgs/members/${encodeURIComponent(userId)}`, { method: "DELETE" }),
  orgPolicy: () => call<OrgPolicyDefaults>("/orgs/policy"),
  saveOrgPolicy: (p: OrgPolicyDefaults) => put<OrgPolicyDefaults>("/orgs/policy", p),
  // dashboard + notifications
  dashboard: () => call<DashboardResponse>("/dashboard"),
  notifications: (unread = false) => call<{ items: Notification[]; unreadCount: number }>(`/notifications${unread ? "?unread=1" : ""}`),
  markRead: (ids?: string[]) => post<{ unreadCount: number }>("/notifications/read", ids ? { ids } : {}),
  audit: (rfqId?: string) => call<AuditEntry[]>(`/audit${rfqId ? `?rfqId=${encodeURIComponent(rfqId)}` : ""}`),
  // procurement
  listRfqs: () => call<RfqSummary[]>("/rfqs"),
  parse: (text: string) => post<ParseResponse>("/requests/parse", { text }),
  createRfq: (input: CreateRfqInput) => post<{ id: string }>("/rfqs", input),
  getRfq: (id: string) => call<BuyerRfqViewV2>(`/rfqs/${id}`),
  candidates: (id: string, refresh = false) => call<CandidatesResponseV3>(`/rfqs/${id}/candidates${refresh ? "?refresh=1" : ""}`),
  enrich: (id: string, crustdataId: string) => post<EnrichResponse>(`/rfqs/${id}/candidates/enrich`, { crustdataId, includeContacts: true }),
  rfqDocument: (id: string) => call<{ document: RfqDocument | null }>(`/rfqs/${id}/rfq-document`),
  generateRfqDocument: (id: string) => post<{ document: RfqDocument }>(`/rfqs/${id}/rfq-document`),
  insights: (id: string) => call<RfqInsights>(`/rfqs/${id}/insights`),
  supplierAssist: () => call<SupplierAssist>("/supplier/assist"),
  identify: (id: string, input: { domain?: string; name?: string }) => post<IdentifyResponse>(`/rfqs/${id}/candidates/identify`, input),
  openRfq: (id: string, input: OpenRfqInput) => post<{ closesAt: string; invitations: Invitation[] }>(`/rfqs/${id}/open`, input),
  recommend: (id: string, bidVersionId: string, note?: string) => post<Approval>(`/rfqs/${id}/recommend`, { bidVersionId, note }),
  approvals: (status?: "PENDING" | "APPROVED" | "REJECTED" | "CLARIFICATION_REQUESTED") => call<Approval[]>(`/approvals${status ? `?status=${status}` : ""}`),
  decide: (id: string, decision: "APPROVE" | "REJECT" | "CLARIFY", comment?: string) => post<{ approval: Approval; order: PurchaseOrder | null }>(`/approvals/${id}/decision`, { decision, comment }),
  orders: () => call<PurchaseOrderV2[]>("/orders"),
  orderDocument: (po: string) => call<PurchaseOrderDocument>(`/orders/${encodeURIComponent(po)}`),
  supplierOrderDocument: () => call<PurchaseOrderDocument>("/supplier/order"),
  // supplier (registration-free invitation session)
  redeem: (token: string) => post<{ rfqId: string }>("/invites/redeem", { token }),
  supplierRfq: () => call<SupplierRfqViewV2>("/supplier/rfq"),
  submitBid: (bid: BidSubmission) => post<BidReceipt>("/supplier/bids", bid),
  acknowledgeOrder: () => post<PurchaseOrderV2>("/supplier/orders/acknowledge"),
};

/** Route the browser for auth/onboarding errors. Returns true if it navigated. */
export function handleAuthError(e: unknown): boolean {
  if (!(e instanceof ApiRequestError) || typeof window === "undefined") return false;
  if (e.status === 401) { window.location.assign(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`); return true; }
  if (e.code === "NO_ACTIVE_ORG") { window.location.assign("/onboarding"); return true; }
  return false;
}
