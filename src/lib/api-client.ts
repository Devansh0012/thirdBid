/** Typed browser client for the ThirdBid API (contract v1.1). */
import type {
  ApiError, BidReceipt, BidSubmission, BuyerRfqView, CandidatesResponse, CreateRfqInput,
  Invitation, OpenRfqInput, ParseResponse, PurchaseOrder, RfqSummary, SupplierRfqView,
} from "@/lib/contract";

export class ApiRequestError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    credentials: "same-origin",
    cache: "no-store",
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) {
    const err = (body as ApiError | null)?.error;
    throw new ApiRequestError(res.status, err?.code ?? "UNKNOWN", err?.message ?? `Request failed (${res.status})`);
  }
  return body as T;
}

const post = <T>(path: string, data?: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) });

export const api = {
  buyerSession: () => post<{ ok: true }>("/buyer/session"),
  listRfqs: () => call<RfqSummary[]>("/rfqs"),
  parse: (text: string) => post<ParseResponse>("/requests/parse", { text }),
  createRfq: (input: CreateRfqInput) => post<{ id: string }>("/rfqs", input),
  getRfq: (id: string) => call<BuyerRfqView>(`/rfqs/${id}`),
  candidates: (id: string) => call<CandidatesResponse>(`/rfqs/${id}/candidates`),
  openRfq: (id: string, input: OpenRfqInput) => post<{ closesAt: string; invitations: Invitation[] }>(`/rfqs/${id}/open`, input),
  approve: (id: string, bidVersionId: string) => post<PurchaseOrder>(`/rfqs/${id}/approve`, { bidVersionId }),
  redeem: (token: string) => post<{ rfqId: string }>("/invites/redeem", { token }),
  supplierRfq: () => call<SupplierRfqView>("/supplier/rfq"),
  submitBid: (bid: BidSubmission) => post<BidReceipt>("/supplier/bids", bid),
};
