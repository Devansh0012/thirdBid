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

export const OpenRfqSchema = z.object({
  suppliers: z.array(SupplierInputSchema).min(1).max(20),
  durationSeconds: z.number().int().min(15).max(7 * 24 * 3600),
});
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
};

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
  suppliers: { supplierId: string; name: string; domain: string | null; source: SupplierSource; responded: boolean | null }[]; // responded is null before close (aggregate counts only)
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
export type ApiError = { error: { code: ErrorCode; message: string; details?: unknown } };

// ---------- Session cookies (httpOnly, set by server) ----------
export const BUYER_COOKIE = "tb_buyer"; // created by POST /api/buyer/session
export const SUPPLIER_COOKIE = "tb_supplier"; // created by POST /api/invites/redeem; one supplier per browser profile
