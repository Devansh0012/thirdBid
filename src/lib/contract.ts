/**
 * ThirdBid shared contract v1 — owned by the lead (nora).
 * Request a change via hcom before editing. All money is integer INR paise.
 * Dates are YYYY-MM-DD (calendar date at delivery location). Timestamps are ISO UTC.
 */
import { z } from "zod";

export const CONTRACT_VERSION = "v1";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(
  (s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s),
  "Invalid calendar date",
);
const paise = z.number().int().positive();
const percent = z.number().int().min(0).max(100);

// ---------- Buyer policy (frozen at open) ----------
export const PolicySchema = z.object({
  itemDescription: z.string().min(3).max(300), // e.g. "15-inch MacBook Air M5, 24 GB RAM, 512 GB SSD"
  quantity: z.number().int().positive().max(1_000_000),
  deliveryCity: z.string().min(2).max(80),
  deliverByDate: isoDate, // inclusive
  maxTotalPaise: paise, // all-inclusive cap for the whole order
  maxAdvancePercent: percent,
  requireWarranty: z.boolean(),
  requireGstInvoice: z.boolean(),
  minEligibleSuppliers: z.number().int().min(1).max(20),
});
export type Policy = z.infer<typeof PolicySchema>;

export const CreateRfqSchema = z.object({
  title: z.string().min(3).max(120),
  policy: PolicySchema,
});
export type CreateRfqInput = z.infer<typeof CreateRfqSchema>;

// ---------- Suppliers / discovery ----------
export const SupplierSource = z.enum(["crustdata", "recorded", "fictional", "manual"]);
export type SupplierSource = z.infer<typeof SupplierSource>;

export const SupplierInputSchema = z.object({
  name: z.string().min(2).max(120),
  domain: z.string().max(120).optional(),
  crustdataId: z.string().max(64).optional(),
  source: SupplierSource,
});
export type SupplierInput = z.infer<typeof SupplierInputSchema>;

// Calendar deadlines preserve the selected instant. Reject fractional seconds
// that JS Date would silently truncate. Relative windows are for rehearsals only.
const closingInstant = z.union([
  z.iso.datetime({ offset: true, precision: -1 }),
  z.iso.datetime({ offset: true }).refine(s => !/\.\d{3}\d*[1-9]/.test(s)),
]);
const suppliers = z.array(SupplierInputSchema).min(1).max(20);
export const OpenRfqSchema = z.union([
  z.object({ suppliers, closesAt: closingInstant, durationSeconds: z.never().optional() }),
  z.object({ suppliers, durationSeconds: z.number().int().min(15).max(7 * 24 * 3600), closesAt: z.never().optional() }),
]);
export type OpenRfqInput = z.infer<typeof OpenRfqSchema>;

export type Candidate = SupplierInput & { reasons: string[] };
export type CandidatesResponse = {
  provider: "crustdata" | "recorded" | "fictional";
  label: string; // human label, e.g. "Live Crustdata results" or "Fictional fallback — provider unavailable"
  candidates: Candidate[];
};

// ---------- Request parsing (buyer text -> candidate fields; buyer must confirm) ----------
export const ParseRequestSchema = z.object({ text: z.string().min(1).max(5000) });
export type ParseResponse = {
  title?: string;
  fields: Partial<Policy>;
  evidence: Partial<Record<keyof Policy, string>>; // supporting phrase from the text
  missing: (keyof Policy)[];
  questions: string[]; // clarification prompts for the buyer, e.g. "What screen size do you need?"
  method: "rules" | "model";
} & ParseExtras;

// ---------- Supplier bid ----------
export const BidSubmissionSchema = z.object({
  expectedRevision: z.number().int().min(0),
  matchesSpecAndQuantity: z.boolean().nullable(),
  unitPricePaise: paise,
  arrivalDate: isoDate,
  advancePercent: percent,
  manufacturerWarranty: z.boolean().nullable(), // null = not declared -> UNKNOWN
  gstInvoice: z.boolean().nullable(),
});
export type BidSubmission = z.infer<typeof BidSubmissionSchema>;
export type BidFields = Omit<BidSubmission, "expectedRevision">;

export type RuleCode = "SPEC" | "TOTAL" | "DELIVERY" | "ADVANCE" | "WARRANTY" | "INVOICE";
export type RuleStatus = "PASS" | "FAIL" | "UNKNOWN";
export type Eligibility = "ELIGIBLE" | "INELIGIBLE" | "NEEDS_CLARIFICATION";

export type Finding = {
  rule: RuleCode;
  status: RuleStatus;
  field: keyof BidFields;
  actual: string | number | boolean | null;
  expected: string; // plain condition, e.g. "<= 30%"
  message: string; // actionable, e.g. "Advance exceeds the 30% limit. Revise to 30% or lower before close."
};

export type Evaluation = {
  totalPaise: number; // unitPricePaise * quantity (server computed)
  advancePaise: number; // totalPaise * advancePercent / 100, rounded down
  eligibility: Eligibility;
  findings: Finding[]; // all six rules, always
};

export type BidVersion = {
  id: string;
  revision: number; // 1-based
  submittedAt: string;
  fields: BidFields;
} & Evaluation;

export type BidReceipt = BidVersion; // POST /supplier/bids response

// ---------- RFQ views ----------
export type RfqState = "DRAFT" | "OPEN" | "CLOSED" | "ORDERED";

export type RfqSummary = {
  id: string;
  title: string;
  state: RfqState;
  createdAt: string;
  opensAt: string | null;
  closesAt: string | null;
};

export type Invitation = { supplierId: string; name: string; token: string; url: string }; // returned ONCE on open

export type SupplierResult = {
  supplierId: string;
  name: string;
  domain: string | null;
  source: SupplierSource;
  versions: BidVersion[]; // all revisions, oldest first (after close only)
  latest: BidVersion | null;
};

export type HoldReason =
  | "INSUFFICIENT_ELIGIBLE"
  | "TIE_FOR_LOWEST"
  | "NO_BIDS";

export type Decision =
  | { status: "RECOMMENDED"; bidVersionId: string; supplierId: string; totalPaise: number; eligibleCount: number }
  | { status: "HOLD"; reasons: HoldReason[]; message: string; eligibleCount: number };

export type PurchaseOrder = {
  poNumber: string; // e.g. "SANDBOX-PO-000001"
  rfqId: string;
  bidVersionId: string;
  supplierId: string;
  supplierName: string;
  revision: number;
  totalPaise: number;
  advancePercent: number;
  advancePaise: number;
  approvedAt: string;
  sandbox: true;
};

/** GET /api/rfqs/:id (buyer). Before close: NO prices/findings/versions — counts only. */
export type BuyerRfqView = {
  id: string;
  title: string;
  state: RfqState;
  policy: Policy;
  serverNow: string;
  opensAt: string | null;
  closesAt: string | null;
  invitedCount: number;
  respondedCount: number; // distinct suppliers with >= 1 version
  suppliers: { supplierId: string; name: string; domain: string | null; source: SupplierSource; responded: boolean | null; linkOpened?: boolean }[]; // responded is null before close (aggregate counts only)
  // Present only when state is CLOSED or ORDERED:
  results?: SupplierResult[];
  decision?: Decision;
  order?: PurchaseOrder | null;
};

/** GET /api/supplier/rfq (supplier session). Own data only. */
export type SupplierRfqView = {
  rfq: { id: string; title: string; state: RfqState; policy: Policy; closesAt: string; serverNow: string; buyerName: string };
  supplier: { id: string; name: string };
  versions: BidVersion[]; // own, oldest first
  order: PurchaseOrder | null; // only if this supplier won and buyer approved
};

export const ApproveSchema = z.object({ bidVersionId: z.string().min(1) });

// ---------- Errors ----------
export const ERROR_STATUS = {
  VALIDATION_FAILED: 422,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  BIDDING_CLOSED: 409,
  BIDDING_NOT_OPEN: 409,
  STALE_REVISION: 409,
  INVITE_INVALID: 403,
  INVITE_USED: 409,
  INVITE_EXPIRED: 409,
  DUPLICATE_SUPPLIER: 409,
  RFQ_NOT_DRAFT: 409,
  RFQ_NOT_CLOSED: 409,
  APPROVAL_BLOCKED: 409,
  PROVIDER_UNAVAILABLE: 502,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;
export type ApiError = { error: { code: ErrorCodeV2; message: string; details?: unknown } };

// ---------- Session cookies (httpOnly, set by server) ----------
export const BUYER_COOKIE = "tb_buyer"; // created by POST /api/buyer/session
export const SUPPLIER_COOKIE = "tb_supplier"; // created by POST /api/invites/redeem; one supplier per browser profile

// =====================================================================
// Contract v2 — multi-tenant SaaS (Supabase Auth + Postgres). Frozen 14:05 IST.
// All v1 shapes above remain valid. Additions only; ask nora to change.
// bigint paise columns MUST be converted to JS number at the DB boundary.
// =====================================================================

export const CONTRACT_VERSION_V2 = "v2";

export const OrgRole = z.enum(["ORGANIZATION_ADMIN", "PROCUREMENT_MANAGER", "FINANCE_APPROVER"]);
export type OrgRole = z.infer<typeof OrgRole>;
/** SUPPLIER is not an org membership: it is the principal of a registration-free invitation session. */
export type PrincipalRole = OrgRole | "SUPPLIER";

/** Permission matrix (server is the source of truth; UI uses it only to hide controls). */
export const PERMISSIONS = {
  "org.manage": ["ORGANIZATION_ADMIN"],
  "members.manage": ["ORGANIZATION_ADMIN"],
  "policy.manage": ["ORGANIZATION_ADMIN"],
  "rfq.read": ["ORGANIZATION_ADMIN", "PROCUREMENT_MANAGER", "FINANCE_APPROVER"],
  "rfq.write": ["ORGANIZATION_ADMIN", "PROCUREMENT_MANAGER"], // create, open, choose suppliers
  "rfq.recommend": ["ORGANIZATION_ADMIN", "PROCUREMENT_MANAGER"],
  "approval.decide": ["ORGANIZATION_ADMIN", "FINANCE_APPROVER"], // never the recommender (separation of duties)
  "dashboard.read": ["ORGANIZATION_ADMIN", "PROCUREMENT_MANAGER", "FINANCE_APPROVER"],
} as const satisfies Record<string, readonly OrgRole[]>;
export type Permission = keyof typeof PERMISSIONS;
export const can = (role: OrgRole | null | undefined, p: Permission) => !!role && (PERMISSIONS[p] as readonly OrgRole[]).includes(role);

// ---------- Identity ----------
export type Membership = { orgId: string; orgName: string; orgSlug: string; role: OrgRole };
/** GET /api/me — 401 when signed out. */
export type MeResponse = {
  user: { id: string; email: string; fullName: string | null };
  memberships: Membership[];
  activeOrgId: string | null; // from httpOnly cookie tb_org, validated against memberships
};
export const ACTIVE_ORG_COOKIE = "tb_org";
// Scoped buyer requests must identify the context displayed in the current tab.
// The server still derives authority exclusively from the session and membership.
export const EXPECTED_ORG_HEADER = "x-quotient-org";
export const EXPECTED_USER_HEADER = "x-quotient-user";
export const SetActiveOrgSchema = z.object({ orgId: z.string().uuid() }); // POST /api/me/active-org

// ---------- Organizations ----------
export const CreateOrgSchema = z.object({ name: z.string().min(2).max(80) }); // POST /api/orgs → Membership (caller = ORGANIZATION_ADMIN), sets active org
export type OrgMember = { userId: string; email: string; fullName: string | null; role: OrgRole; joinedAt: string };
export const InviteMemberSchema = z.object({ email: z.string().email(), role: OrgRole }); // POST /api/orgs/members/invites (admin)
export type MemberInvite = { id: string; email: string; role: OrgRole; url: string; expiresAt: string }; // url "/join#token=…" returned once
export const AcceptMemberInviteSchema = z.object({ token: z.string().min(20) }); // POST /api/orgs/members/accept (signed-in user whose email matches)
export const UpdateMemberRoleSchema = z.object({ role: OrgRole }); // PATCH /api/orgs/members/:userId (admin; cannot remove last admin)

export const OrgPolicyDefaultsSchema = PolicySchema.partial().extend({
  financeApprovalRequired: z.boolean(), // true: every award needs FINANCE_APPROVER/ADMIN decision
});
export type OrgPolicyDefaults = z.infer<typeof OrgPolicyDefaultsSchema>; // GET/PUT /api/orgs/policy

// ---------- Award + finance approval ----------
export const RecommendSchema = z.object({ bidVersionId: z.string().min(1), note: z.string().max(500).optional() });
// POST /api/rfqs/:id/recommend (rfq.recommend) → Approval (PENDING). Re-evaluates; must equal decide() recommendation. 409 APPROVAL_BLOCKED otherwise; idempotent while PENDING.
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "CLARIFICATION_REQUESTED";
export type Approval = {
  id: string; rfqId: string; rfqTitle: string; bidVersionId: string; supplierName: string; revision: number;
  totalPaise: number; advancePercent: number; advancePaise: number;
  status: ApprovalStatus; requestedBy: { userId: string; email: string }; requestedAt: string; note: string | null;
  decidedBy: { userId: string; email: string } | null; decidedAt: string | null; comment: string | null;
  orderPoNumber: string | null;
};
export const DecisionSchema = z.object({ decision: z.enum(["APPROVE", "REJECT"]), comment: z.string().max(500).optional() });
// GET /api/approvals?status=PENDING (rfq.read) → Approval[]
// POST /api/approvals/:id/decision (approval.decide) → { approval: Approval; order: PurchaseOrder | null }
//   403 SELF_APPROVAL when decider == requester. APPROVE creates the PO in the same transaction; retry returns the same PO.
// POST /api/rfqs/:id/approve is REMOVED in v2 (finance path only).

export type PurchaseOrderStatus = "ISSUED" | "ACKNOWLEDGED";
export type PurchaseOrderV2 = PurchaseOrder & { status: PurchaseOrderStatus; acknowledgedAt: string | null; approvalId: string };
// POST /api/supplier/orders/acknowledge (supplier session) → PurchaseOrderV2. Idempotent.
// GET /api/orders (rfq.read) → PurchaseOrderV2[]

/** BuyerRfqView in v2 additionally carries approval + v2 order. */
export type BuyerRfqViewV2 = Omit<BuyerRfqView, "order"> & { approval: Approval | null; order: PurchaseOrderV2 | null; createdBy: { userId: string; email: string } };
export type SupplierRfqViewV2 = Omit<SupplierRfqView, "order"> & { demo?: boolean; order: PurchaseOrderV2 | null };

// ---------- Notifications + audit ----------
export type NotificationKind =
  | "APPROVAL_REQUESTED" | "APPROVAL_DECIDED" | "PO_ISSUED" | "PO_ACKNOWLEDGED"
  | "RFQ_OPENED" | "RFQ_CLOSED" | "QUOTE_RECEIVED" | "MEMBER_JOINED";
export type Notification = { id: string; kind: NotificationKind; title: string; body: string; href: string | null; createdAt: string; readAt: string | null };
// GET /api/notifications?unread=1 → { items: Notification[]; unreadCount: number }
// POST /api/notifications/read { ids?: string[] } (omit ids = all) → { unreadCount: number }
// QUOTE_RECEIVED before close carries NO supplier name, price or findings (count only).

export type AuditEntry = { id: string; actor: string; action: string; entity: string; entityId: string; createdAt: string };
// GET /api/audit?rfqId= (ORGANIZATION_ADMIN, FINANCE_APPROVER) → AuditEntry[]

// ---------- Dashboard (all figures from DB rows) ----------
export type DashboardAction = {
  rfqId: string;
  rfqTitle: string;
  kind: "OPEN_DRAFT" | "REVIEW_CLOSED" | "ON_HOLD" | "AWAITING_APPROVAL" | "DECIDE_APPROVAL" | "AWAIT_ACK";
  holdReasons?: HoldReason[];
  eligibleCount?: number;
  minEligible?: number;
  closesAt?: string | null;
  approvalId?: string;
  poNumber?: string;
  since: string;
};
export type DashboardResponse = DashboardExtras & {
  actions?: DashboardAction[];
  role: OrgRole;
  counts: { draft: number; open: number; closed: number; ordered: number; pendingApprovals: number; unacknowledgedOrders: number };
  spend: { orderedTotalPaise: number; orderedCount: number; last30DaysPaise: number };
  policy: { revisionsAfterFinding: number; ineligibleQuotes: number; quotesTotal: number }; // closed RFQs only
  recentRfqs: RfqSummary[];
  pendingApprovals: Approval[];
  recentOrders: PurchaseOrderV2[];
};
// GET /api/dashboard (dashboard.read)

// ---------- v2 error codes (status) ----------
export const ERROR_STATUS_V2 = {
  ...ERROR_STATUS,
  NO_ACTIVE_ORG: 409, // signed in but no org selected / onboarding required
  ORG_CHANGED: 409,
  SESSION_CHANGED: 409,
  SELF_APPROVAL: 403,
  APPROVAL_NOT_PENDING: 409,
  LAST_ADMIN: 409,
  INVITE_EMAIL_MISMATCH: 403,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
} as const;
export type ErrorCodeV2 = keyof typeof ERROR_STATUS_V2;

// POST /api/rfqs/:id/candidates/identify (rfq.write) → IdentifyResponse. Crustdata Company Identify for a manually added supplier.
export const IdentifySchema = z.object({ domain: z.string().max(200).optional(), name: z.string().max(120).optional() })
  .refine((v) => !!(v.domain?.trim() || v.name?.trim()), "Provide a domain or name");
export type IdentifyResponse = { match: { candidate: Candidate; confidence: number } | null }; // null = not found / provider off → add manually

// =====================================================================
// Contract v3 — AI + data integrations (owner nora). Additive only.
// AI output is always advisory. Eligibility, money and winner selection stay in code.
// =====================================================================

export type DataStatus = "LIVE" | "CACHED" | "DEMO" | "UNAVAILABLE" | "EMPTY" | "NOT_CONFIGURED";
export type PolicyKey = keyof Policy;
/** UTF-16 offsets into the original input. text.slice(start, end) === quote. */
export type SourceSpan = { quote: string; start: number; end: number };
export type FieldReview = {
  status: "stated" | "derived" | "unknown" | "conflict";
  sources: SourceSpan[];
  question?: string;
};
export type BudgetCalculation = { unitPaise: number; quantity: number; totalPaise: number };
export type CommercialTermKind = "tax_basis" | "invoice_optional" | "invite_count" | "quote_deadline"
  | "delivery_anchor" | "payment_terms" | "multi_item" | "instruction_ignored" | "other";
export type CommercialTerm = {
  term: string;
  evidence: string;
  kind?: CommercialTermKind;
  sources?: SourceSpan[];
  enforced: false;
};
export type AiMeta = { model: string; generatedAt: string; promptVersion?: string } | null; // null = deterministic fallback text (no model)

/** ParseResponse is extended (all optional for backward compatibility). */
export type ParseExtras = {
  category?: string;                                     // e.g. "IT hardware", "Office furniture", "Industrial packaging"
  specifications?: { name: string; value: string; evidence: string }[];
  commercialTerms?: CommercialTerm[];
  review?: Record<PolicyKey, FieldReview>;
  calculation?: BudgetCalculation;
  fallbackReason?: "not_configured" | "timeout" | "http_error" | "rate_limit" | "invalid_output" | "refused" | "error";
  missingReasons?: Partial<Record<keyof Policy, string>>; // why a field is needed
  ai?: AiMeta;
};

export type CompanyContact = { name: string; title: string | null; profileUrl: string | null; location: string | null };
export type CandidateV3 = Candidate & {
  website?: string | null;
  description?: string | null;
  location?: string | null;          // "City, State, Country"
  industry?: string | null;
  specialities?: string[];
  employeeRange?: string | null;
  companyEmail?: string | null;      // only if returned by Crustdata
  companyPhone?: string | null;      // only if returned by Crustdata
  linkedinUrl?: string | null;
  relevance?: "high" | "medium" | "low" | null;  // AI, presentation only
  evidence?: { claim: string; field: string; quote: string }[]; // each quote verified verbatim against the company record
};

/** GET /api/rfqs/:id/candidates[?refresh=1] (rfq.write). Persisted per request. */
export type CandidatesResponseV3 = {
  retryable?: boolean;
  cacheAgeSeconds?: number;
  status: DataStatus;
  label: string;
  fetchedAt: string;
  searchId: string | null;
  query: { searchQuery: string; keywords: string[]; industries: string[]; location: string; generatedBy: "model" | "rules" };
  candidates: CandidateV3[];
  ai: AiMeta;
  errors: string[];   // sanitized provider errors (no secrets)
};

/** POST /api/rfqs/:id/candidates/enrich { crustdataId } → enrichment + contacts. On demand; costs provider credits. */
export const EnrichSchema = z.object({ crustdataId: z.string().regex(/^\d{1,18}$/), includeContacts: z.boolean().default(true) });
export type EnrichResponse = { status: DataStatus; fetchedAt: string; company: CandidateV3 | null; contacts: CompanyContact[]; contactNote: string };

/** RFQ document (POST generates and stores; GET returns latest). Facts tables are rendered from policy by code. */
export type RfqDocument = {
  title: string;
  introduction: string;
  scopeOfSupply: string[];
  technicalRequirements: { name: string; value: string }[];
  commercialTerms: { name: string; value: string }[];       // from frozen policy, rendered by code
  evaluationMethod: string[];
  submissionInstructions: string[];
  notes: string[];
  ai: AiMeta;
};

/** GET /api/rfqs/:id/insights (rfq.read, closed only). Every figure in text is validated against computed facts. */
export type RfqInsights = {
  comparisonSummary: string;
  decisionSummary: string;
  pointsToReview: string[];
  facts: { supplier: string; totalPaise: number | null; advancePercent: number | null; eligibility: Eligibility | "NO_BID"; failedRules: RuleCode[]; revisions: number }[];
  ai: AiMeta;
};

/** GET /api/supplier/assist (supplier session). Counteroffer values are computed by code; supplier must apply and submit. */
export type SupplierAssist = {
  revision: number | null;
  overall: string;
  explanations: { rule: RuleCode; explanation: string }[];
  counteroffer: { changes: { field: keyof BidFields; from: string | number | boolean | null; to: string | number | boolean; reason: string }[]; resultingTotalPaise: number | null; resultingAdvancePaise: number | null } | null;
  ai: AiMeta;
};

// =====================================================================
// Contract v4 — enterprise UX additions (owner nora). Backend: lilo (B5).
// =====================================================================
export type ApprovalStatusV4 = ApprovalStatus;
export const DecisionSchemaV4 = z.object({ decision: z.enum(["APPROVE", "REJECT", "CLARIFY"]), comment: z.string().max(500).optional() })
  .refine((d) => d.decision !== "CLARIFY" || !!d.comment?.trim(), "A comment is required to request clarification");
export type ActivityEntry = { id: string; action: string; entity: string; entityId: string; actor: string; createdAt: string; href: string | null };
export type DashboardExtras = {
  approvedValuePaise?: number;
  responseRate?: { invited: number; responded: number };
  policyViolations?: number;
  statusBreakdown?: Record<RfqState, number>;
  recentActivity?: ActivityEntry[];
};
export type PurchaseOrderDocument = {
  order: PurchaseOrderV2;
  buyer: { orgName: string };
  supplier: { name: string; domain: string | null };
  item: { description: string; quantity: number; unitPricePaise: number };
  policy: Policy;
  approval: { requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; comment: string | null };
};
