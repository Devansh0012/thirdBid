import type { BidFields, Policy } from "@/lib/contract";

export const policy: Policy = {
  itemDescription: "15-inch M5 MacBook Air, 24 GB RAM, 512 GB SSD",
  quantity: 50, deliveryCity: "Bengaluru", deliverByDate: "2026-12-29",
  maxTotalPaise: 600_000_000, maxAdvancePercent: 30,
  requireWarranty: true, requireGstInvoice: true, minEligibleSuppliers: 3,
};
export const bid: BidFields = {
  unitPricePaise: 10_400_000, advancePercent: 30, arrivalDate: "2026-12-26",
  matchesSpecAndQuantity: true, manufacturerWarranty: true, gstInvoice: true,
};
